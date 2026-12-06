"""Audit existing Innsbruck recovery runs without running the solver again."""
from datetime import date, timedelta
from itertools import combinations, product
import json
from math import isclose, isfinite
from pathlib import Path
from sys import argv

start = date(2021, 8, 4)
dates = [(start + timedelta(days=offset)).isoformat() for offset in range(50)]
after_rewet = 3
conditions = ('control', 'drought')
factors = ('gpp', 'grazing', 'senescence')


def read(path):
    return json.loads(path.read_text())


def compare_run(run, expected_condition, area, nitrogen_per_carbon):
    rows = run['rows']
    assert run['scenario'] == expected_condition, 'Unexpected treatment'
    assert [row['date'] for row in rows] == dates, 'Missing or unordered recovery day'
    area_scale = 1000 / (2 * area)
    states = []

    for row in rows:
        patch_fluxes = row['gppLimitsByPatch']
        patch_budgets = row['plantCarbonByPatch']
        assert set(patch_fluxes) == set(patch_budgets) == {'A', 'B'}, 'Unexpected patch set'
        assert isclose(row['plantKgC'], row['herbAbovegroundKgC'] + row['rootsKgC'])
        f07 = 500 * sum(patch['actualKgCM2'] for patch in patch_fluxes.values())
        production = area_scale * sum(patch['productionKgC'] for patch in patch_budgets.values())
        assert all(isfinite(value) and value >= 0 for value in (f07, production))
        states.append({
            'date': row['date'],
            'f07GrossPhotosynthesisGCm2': f07,
            'sharedLedgerProductionGCm2': production,
            'impliedGrossUptakeGNm2': production * nitrogen_per_carbon,
            'shootGCm2': row['herbAbovegroundKgC'] * area_scale,
            'rootGCm2': row['rootsKgC'] * area_scale,
        })

    windows = {}
    pre = states[after_rewet - 1]
    for length in (7, 10, 12):
        window = states[after_rewet:after_rewet + length]
        end = window[-1]
        windows[length] = {
            'period': [window[0]['date'], end['date']],
            'f07GrossPhotosynthesisGCm2': sum(row['f07GrossPhotosynthesisGCm2'] for row in window),
            'sharedLedgerProductionGCm2': sum(row['sharedLedgerProductionGCm2'] for row in window),
            'impliedGrossUptakeGNm2': sum(row['impliedGrossUptakeGNm2'] for row in window),
            'shootNetChangeGCm2': end['shootGCm2'] - pre['shootGCm2'],
            'rootNetChangeGCm2': end['rootGCm2'] - pre['rootGCm2'],
        }
    return states, windows


def audit(factorial, leaf_area):
    config_path = Path(__file__).with_name('trial-config.json')
    nitrogen_per_carbon = read(config_path)['organicMassRatios']['plant']['kgNPerKgC']
    held_out = read(leaf_area / 'input/reference/recovery-score.json')
    result = {'base': ['006T', '006U'], 'newSolverRuns': 0, 'uniqueSavedCases': 0,
              'sharedLedgerPlantNPerC': nitrogen_per_carbon,
              'nitrogenMeaning': 'Implied gross uptake; fixed proportion of shared-ledger production, not measured net plant N change.',
              'groups': {}}
    subsets = [combo for n in range(4) for combo in combinations(factors, n)]
    for group in ('fast', 'slow'):
        cases = {f'006T/{"+".join(key) or "baseline"}':
                 factorial / f'{group}-{"+".join(key) or "baseline"}.json' for key in subsets}
        for residual, setting in product((0.5, 1, 2), ('common', 'differentiated')):
            if (residual, setting) != (1, 'common'):
                cases[f'006U/{residual:g}-{setting}'] = leaf_area / f'{group}-{residual:g}-{setting}.json'

        baseline = cases['006T/baseline']
        assert baseline.read_bytes() == (leaf_area / f'{group}-1-common.json').read_bytes(), 'Baseline mismatch'
        observed = held_out[group]['droughtOverControl']['observed']
        metrics = {}
        for key, path in cases.items():
            run = read(path)
            assert run['peakInput']['community'] == group, 'Unexpected plant community'
            area = run['mesocosm']['areaM2']
            assert isfinite(area) and area > 0, 'Invalid area'
            control, drought = (compare_run(run[k], k, area, nitrogen_per_carbon) for k in conditions)
            paired = {}
            for length in control[1]:
                c, d = (x[1][length] for x in (control, drought))
                f07 = d['f07GrossPhotosynthesisGCm2'] / c['f07GrossPhotosynthesisGCm2']
                ledger = d['sharedLedgerProductionGCm2'] / c['sharedLedgerProductionGCm2']
                implied_n = d['impliedGrossUptakeGNm2'] / c['impliedGrossUptakeGNm2']
                assert isclose(ledger, implied_n), 'Implied N must follow production'
                paired[length] = {'control': c, 'drought': d, 'f07GppRatio': f07,
                                  'ledgerProductionRatio': ledger, 'impliedGrossNRatio': implied_n}
            c, d = (x[0][-1] for x in (control, drought))
            crossing = next((d['date'] for c, d in zip(control[0][after_rewet:], drought[0][after_rewet:], strict=True)
                             if d['f07GrossPhotosynthesisGCm2'] > c['f07GrossPhotosynthesisGCm2']), None)
            shoot_ratio = d['shootGCm2'] / c['shootGCm2']
            assert isclose(shoot_ratio, run['comparison'][-1]['herbAbovegroundRatio'])
            metrics[key] = {'firstDateDroughtGppExceedsControl': crossing, 'windows': paired,
                            'finalShootRatio': shoot_ratio, 'finalRootRatio': d['rootGCm2'] / c['rootGCm2']}
            result['uniqueSavedCases'] += 1
        result['groups'][group] = {
            'observedFinalShootRatio': observed['harvestedShootGPerM2'],
            'observedFinalRootRatio': observed['rootGPerM2'], 'cases': metrics,
        }
    assert result['uniqueSavedCases'] == 26
    return result


if __name__ == '__main__':
    print(json.dumps(audit(*map(Path, argv[1:])), indent=2, allow_nan=False))
