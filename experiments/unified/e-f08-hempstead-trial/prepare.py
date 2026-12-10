"""Build a pinned temperature-only fixture from the F08-050 Hempstead export."""
import csv
from datetime import datetime, timedelta
from hashlib import sha256
from io import StringIO
import json
from pathlib import Path
import sys

ARCHIVE = '45973f0eb6853523ad815cb869f6e188917550a375a57cf4d9a1350152ec481e'
START = datetime.fromisoformat('2025-07-31T21:00:00+00:00')
END = datetime.fromisoformat('2025-10-01T12:00:00+00:00')
HOUR = timedelta(hours=1)
SLOTS = 493

def build(data):
    if sha256(data).hexdigest() != ARCHIVE:
        raise ValueError('Unexpected F08-050 Hempstead export')
    table = list(csv.DictReader(StringIO(data.decode())))
    if len(table) != SLOTS*3+1 or START+HOUR*(SLOTS*3) != END:
        raise ValueError('Unexpected coverage')
    for i,row in enumerate(table):
        if datetime.fromisoformat(row['utc']) != START+i*HOUR or not 10<=float(row['waterTemperatureC'])<=30:
            raise ValueError('Unexpected observation endpoint')
    rows = [{'startUtc':table[i]['utc'],'waterC':[float(r['waterTemperatureC']) for r in table[i:i+4]]}
            for i in range(0,SLOTS*3,3)]
    return {'schema':'usgs-hempstead-water-continuous-v1','archiveSha256':ARCHIVE,
            'startUtc':START.isoformat(),'endUtc':END.isoformat(),'rows':rows}

if __name__ == '__main__':
    source,out = map(Path,sys.argv[1:])
    out.parent.mkdir(parents=True,exist_ok=True)
    out.write_text(json.dumps(build(source.read_bytes()),indent=2)+'\n')
