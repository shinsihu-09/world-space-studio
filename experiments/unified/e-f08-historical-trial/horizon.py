"""Replay the F08 approved paired-temperature/oxygen eligibility screen."""
import csv
from datetime import datetime
import importlib.util
import json
from pathlib import Path
import sys

def main():
    screen_file,windows,raw,out = map(Path,sys.argv[1:])
    module = importlib.util.spec_from_file_location('previous_screen',screen_file)
    screen = importlib.util.module_from_spec(module)
    module.loader.exec_module(screen)
    series = {
        '404028073384601': ('e2f2c0c2d10d4113b2a0bb33a28ed5aa','bae0196080044a6fab0eb89a65530360'),
        '07053600': ('b63b44499509452b99a08c324c858a9e','3bc9c03f4a324c9eafc998938f1e3e5a'),
    }
    out.mkdir(parents=True,exist_ok=True)
    records = []
    for name,site,year in json.loads(windows.read_bytes()):
        dates = [f'{year}-{x}' for x in ['04-01','05-23','07-14','09-04','10-26','11-15']]
        try:
            record,rows = screen.report_case(raw,(name,site,*series[site],dates))
        except (OSError,ValueError) as error:
            record = {'name':name,'site':site,'status':'incomplete','error':str(error)}
        else:
            end = record['endUtc']
            record['nextSlotFailures'] = []
            if end:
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
                writer.writerow(['utc','waterTemperatureC','dissolvedOxygenMgL'])
                writer.writerows(rows)
        records.append(record)
    (out/'screen.json').write_text(json.dumps(records,indent=2)+'\n')
    for record in records:
        print({k:v for k,v in record.items() if k not in ('rawSha256','water','oxygen','queryDates')})

if __name__ == '__main__':
    main()
