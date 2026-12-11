"""Replay the F08 approved paired-temperature/oxygen eligibility screen."""
import csv
from datetime import datetime
import importlib.util
import json
from pathlib import Path
import sys

from intake import DEFAULT_EDGES

def main():
    screen_file,windows,raw,out = map(Path,sys.argv[1:5])
    temperature_only = sys.argv[5:] == ['--temperature-only']
    if sys.argv[5:] and not temperature_only:
        raise ValueError('Unknown screen mode')
    module = importlib.util.spec_from_file_location('previous_screen',screen_file)
    screen = importlib.util.module_from_spec(module)
    module.loader.exec_module(screen)
    series = {
        '404028073384601': ('e2f2c0c2d10d4113b2a0bb33a28ed5aa','bae0196080044a6fab0eb89a65530360'),
        '07053600': ('b63b44499509452b99a08c324c858a9e','3bc9c03f4a324c9eafc998938f1e3e5a'),
    }
    out.mkdir(parents=True,exist_ok=True)
    records = []
    for name,site,year,*overrides in json.loads(windows.read_bytes()):
        dates = [f'{year}-{x}' for x in (overrides[0] if overrides else DEFAULT_EDGES)]
        try:
            if temperature_only:
                temperature, hashes, counts = screen.read_series(raw,site,'00010',series[site][0],dates)
                span = screen.assess(temperature,None,screen.timestamp(dates[0]),screen.timestamp(dates[-1]))
                rows = [(screen.iso(t),temperature[t])
                        for t in range(span[0],span[-1]+screen.SLOT+1,screen.HOUR)] if span else []
                record = {'name':name,'site':site,'queryDates':dates,'water':counts,'slots':len(span),
                          'hours':len(span)*3,'startUtc':rows[0][0] if rows else None,
                          'endUtc':rows[-1][0] if rows else None,'rawSha256':hashes,
                          'observationScope':'temperature-only','eligible90dTemperatureOnly':len(span)>=720}
            else:
                record,rows = screen.report_case(raw,(name,site,*series[site],dates))
        except (OSError,ValueError) as error:
            record = {'name':name,'site':site,'status':'incomplete','error':str(error)}
        else:
            end = record['endUtc']
            record['nextSlotFailures'] = []
            if end and not temperature_only:
                boundary = int(datetime.fromisoformat(end).timestamp())
                if boundary + screen.SLOT <= screen.timestamp(dates[-1]):
                    temperature, _, _ = screen.read_series(raw,site,'00010',series[site][0],dates)
                    oxygen, _, _ = screen.read_series(raw,site,'00300',series[site][1],dates)
                    for t in range(boundary,boundary+screen.SLOT+1,screen.HOUR):
                        if t not in temperature:
                            record['nextSlotFailures'].append([screen.iso(t),'approved temperature missing'])
                        elif not 10<=temperature[t]<=30:
                            record['nextSlotFailures'].append([screen.iso(t),'temperature outside model range'])
                        if t not in oxygen:
                            record['nextSlotFailures'].append([screen.iso(t),'approved oxygen missing'])
                    if not record['nextSlotFailures']:
                        raise ValueError('The next slot unexpectedly meets the screen')
            with (out/(name.replace(' ','-')+'.csv')).open('w',newline='') as f:
                writer = csv.writer(f)
                columns = ['utc','waterTemperatureC']
                if not temperature_only:
                    columns.append('dissolvedOxygenMgL')
                writer.writerow(columns)
                writer.writerows(rows)
        records.append(record)
    (out/'screen.json').write_text(json.dumps(records,indent=2)+'\n')
    for record in records:
        print({k:v for k,v in record.items() if k not in ('rawSha256','water','oxygen','queryDates')})

if __name__ == '__main__':
    main()
