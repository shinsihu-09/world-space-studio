"""Screen public EFI daily lake data without creating subdaily observations."""
import argparse
import csv
from datetime import date, timedelta
import gzip
from hashlib import sha256
from itertools import groupby
import json
from math import isfinite
from pathlib import Path

SITES = ('CRAM', 'LIRO')
START = date(2024, 5, 1)
END = date(2024, 11, 1)
VARIABLES = ('temperature', 'oxygen', 'chla')
DAY = timedelta(days=1)

def load(path):
    days = {site: {} for site in SITES}
    with gzip.open(path, 'rt', newline='') as f:
        for row in csv.DictReader(f):
            site, variable, stamp = row['site_id'], row['variable'], row['datetime']
            if site not in days or variable not in VARIABLES:
                continue
            day = date.fromisoformat(stamp[:10])
            if not START <= day < END:
                continue
            if stamp[10:] != 'T00:00:00Z' or row['duration'] != 'P1D' or row['project_id'] != 'neon4cast':
                raise ValueError(f'Unexpected daily source convention: {site}, {variable}, {stamp}')
            values = days[site].setdefault(day, {})
            if variable in values:
                raise ValueError(f'Duplicate daily value: {site}, {variable}, {stamp}')
            raw = row['observation']
            value = float(raw) if raw not in ('', 'NA') else None
            if value is not None and not isfinite(value):
                raise ValueError(f'Nonfinite daily value: {site}, {variable}, {stamp}')
            values[variable] = value
    return days

def summarize(days):
    def usable(day):
        t, o, c = (days.get(day, {}).get(x) for x in VARIABLES)
        return t is not None and 10 <= t <= 30 and o is not None and o >= 0 and c is not None and c >= 0
    all_days = [START+i*DAY for i in range((END-START).days)]
    selected = [day for day in all_days if usable(day)]
    longest = max((list(group) for _,group in groupby(enumerate(selected),lambda pair:pair[1]-pair[0]*DAY)),
                  key=len,default=[])
    span = [day for _,day in longest]
    info = {'numericDays': {v:sum(days.get(d,{}).get(v) is not None for d in all_days) for v in VARIABLES},
            'jointUsableDays':len(selected),'longestJointDays':len(span),
            'start':str(span[0]) if span else None,'endInclusive':str(span[-1]) if span else None,
            'ranges':{v:[min(days[d][v] for d in span),max(days[d][v] for d in span)] for v in VARIABLES} if span else {}}
    if span and span[-1]+DAY < END:
        next_values = days.get(span[-1]+DAY,{})
        info['nextDay'] = {v:next_values.get(v) for v in VARIABLES}
    return info, all_days

def main(path,out):
    out.mkdir(parents=True,exist_ok=True)
    data = load(path)
    report = {'schema':'F08-053-neon-daily-candidate-v1',
              'scope':'daily aggregated public EFI observations; exact-hour F08 eligibility unassessed',
              'sourceSha256':sha256(path.read_bytes()).hexdigest(),'start':str(START),'endExclusive':str(END),
              'units':{'temperature':'degC','oxygen':'mg/L','chla':'ug/L'},
              'sites':{}}
    for site,days in data.items():
        info,all_days = summarize(days)
        report['sites'][site] = info
        with (out/(site+'.csv')).open('w',newline='') as f:
            writer = csv.writer(f)
            writer.writerow(['date',*VARIABLES])
            writer.writerows([str(d),*(days.get(d,{}).get(v) for v in VARIABLES)] for d in all_days)
    (out/'report.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(report,indent=2))

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path)
    parser.add_argument('out',type=Path)
    args = parser.parse_args()
    main(args.source,args.out)
