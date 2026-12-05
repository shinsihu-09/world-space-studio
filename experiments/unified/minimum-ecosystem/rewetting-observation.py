"""Compare drought/control ratios across independent observations and the F07 trial."""
import argparse
from collections import Counter, defaultdict
from datetime import date, datetime
import hashlib
import json
import math
from pathlib import Path
from statistics import fmean

from openpyxl import load_workbook


def require(condition, message):
    if not condition:
        raise ValueError(message)


def checked_book(path, expected_md5):
    require(hashlib.md5(path.read_bytes()).hexdigest() == expected_md5, f'Checksum mismatch: {path}')
    return load_workbook(path, read_only=True, data_only=True)


def ratio(treated, control):
    require(control > 0, 'Expected a positive control denominator')
    return treated / control


def field_gpp(path):
    book = checked_book(path, '8a0878e950f063f18f02b676af8f2c50')
    rows = list(book.active.values)
    book.close()
    annual, excluded_dates = {}, []
    for header in (3, 42, 81, 120, 159):
        year = rows[header - 3][1]
        switch = date(year, 7, 1)
        values = {'last16TreatmentDays': [], 'first30DaysAfterTreatment': []}
        plots = [(row[2], row[3], row) for row in rows[header:header + 35] if row[3] in ('C', 'EP-')]
        require(Counter(treatment for _, treatment, _ in plots) == {'C': 5, 'EP-': 5}, f'Plot count: {year}')
        require(len({plot for plot, _, _ in plots}) == 10, f'Duplicate plot: {year}')
        dates = set()
        for column, sample in enumerate(rows[header - 1]):
            if not isinstance(sample, datetime):
                continue
            if sample.year != year:
                excluded_dates.append({'blockYear': year, 'headerRow': header,
                                       'column': column + 1, 'recordedDate': sample.date().isoformat()})
                continue
            require(sample not in dates, f'Duplicate date: {sample}')
            dates.add(sample)
            offset = (sample.date() - switch).days
            if not -16 <= offset < 30:
                continue
            group = defaultdict(list)
            for _, treatment, row in plots:
                value = row[column]
                require(isinstance(value, (int, float)) and math.isfinite(value), f'Missing GEP: {sample}')
                group[treatment].append(value)
            key = 'last16TreatmentDays' if offset < 0 else 'first30DaysAfterTreatment'
            values[key].append({'date': sample.date().isoformat(), 'droughtOverControl': ratio(
                fmean(group['EP-']), fmean(group['C']))})
        annual[year] = {
            key: {'dates': observations, 'meanOfDateRatios': fmean(
                obs['droughtOverControl'] for obs in observations) if observations else None}
            for key, observations in values.items()
        }
    complete_years = [year for year, windows in annual.items()
                      if all(window['dates'] for window in windows.values())]
    return {'annual': annual, 'yearConflictsExcluded': excluded_dates,
            'completeYears': complete_years,
            'equalYearMeanRatios': {
                key: fmean(annual[year][key]['meanOfDateRatios'] for year in complete_years)
                for key in annual[complete_years[0]]
            }}


def mesocosm_biomass(path):
    book = checked_book(path, '43b1e808b0cb11f7b8d34a5e634ab0c9')
    rows = iter(book['Aboveground biomass'].values)
    header = next(rows)
    indices = [header.index(key) for key in ('pot', 'plant_strategy', 'swd_2020', 'swd_2021',
                                            'species', 'timepoint', 'livebiomass_g_m2')]
    pots = defaultdict(dict)
    for row in rows:
        pot, strategy, legacy, treatment, species, phase, biomass = (row[i] for i in indices)
        if legacy != 20 or phase not in ('peak drought', 'recovery'):
            continue
        require(isinstance(biomass, (int, float)) and math.isfinite(biomass) and biomass >= 0,
                f'Invalid living biomass: {pot}, {species}, {phase}')
        samples = pots[strategy, treatment, pot, phase]
        require(species not in samples, f'Duplicate species in pot: {pot}, {species}, {phase}')
        samples[species] = biomass
    book.close()
    require(all(len(values) == 4 for values in pots.values()), 'Expected four species per pot')
    groups = defaultdict(list)
    for (strategy, treatment, pot, phase), values in sorted(pots.items()):
        if phase == 'recovery':
            earlier = pots[strategy, treatment, pot, 'peak drought']
            require(earlier.keys() == values.keys(), f'Incomplete repeat: {pot}')
            groups[strategy, treatment].append((sum(earlier.values()), sum(values.values())))
    result = {}
    for strategy in ('fast', 'slow'):
        drought = groups[strategy, 'drought']
        control = groups[strategy, 'control']
        require(len(drought) == len(control) == 5, f'Expected 5 repeated pots per arm: {strategy}')
        result[strategy] = {
            'potCounts': {'drought': len(drought), 'control': len(control)},
            'droughtOverControl': {
                phase: ratio(fmean(row[i] for row in drought), fmean(row[i] for row in control))
                for i, phase in enumerate(('peak', 'recovery'))
            }
        }
    return result


def model_trial(path):
    trial = json.loads(path.read_text())
    by_scenario = {item['summary']['scenario']: item for item in trial['results']}
    require(set(by_scenario) == {'control', 'drought'}, 'Expected the linked control and drought trial')
    control, drought = (by_scenario[scenario]['rows'] for scenario in ('control', 'drought'))
    require(all([row['day'] for row in run] == list(range(91)) for run in (control, drought)),
            'Expected daily observations from day 0–90')
    end = trial['drought']['throughDay']
    def daily_ratios(field, start, stop):
        return [ratio(drought[day][field], control[day][field]) for day in range(start, stop)]
    return {
        'gppMeanOfDailyRatios': {
            'last16TreatmentDays': fmean(daily_ratios('grossKgC', end - 15, end + 1)),
            'first30DaysAfterTreatment': fmean(daily_ratios('grossKgC', end + 1, end + 31)),
        },
        'plantCarbonDroughtOverControl': {
            'endOfDrought': daily_ratios('plantKgC', end, end + 1)[0],
            '30DaysAfterDrought': daily_ratios('plantKgC', end + 30, end + 31)[0],
        },
        'maxResidualByScenario': {key: value['summary']['maxResidual'] for key, value in by_scenario.items()},
    }


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('yang_xlsx', type=Path)
parser.add_argument('oram_xlsx', type=Path)
parser.add_argument('model_json', type=Path)
args = parser.parse_args()
report = {'fieldGPP': field_gpp(args.yang_xlsx), 'mesocosmBiomass': mesocosm_biomass(args.oram_xlsx),
          'syntheticModel': model_trial(args.model_json)}
print(json.dumps(report, indent=2, sort_keys=True, allow_nan=False))
