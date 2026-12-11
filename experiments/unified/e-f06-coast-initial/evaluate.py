"""Compare the initialized and control runs against the same NDBC daily reference."""

from hashlib import sha256
import json
from math import isfinite, sqrt
from pathlib import Path
from statistics import mean
import sys


def score(rows, name):
    errors = [row[name] - row['observedC'] for row in rows]
    return {'days': len(errors), 'biasC': mean(errors), 'rmseC': sqrt(mean(e**2 for e in errors))}


def main(reference, control_path, candidate_path, target):
    reference_doc = json.loads(reference.read_text())
    control = json.loads(control_path.read_text())
    candidate = json.loads(candidate_path.read_text())
    for key in ('source', 'sourceHashes', 'oceanHeat', 'checkedMinutes', 'replayedMinutes',
                'deliveredKg', 'sedimentKg', 'landWaterResidualM3'):
        if control[key] != candidate[key]:
            raise ValueError(f'Control and candidate differ in fixed parameter or land result: {key}')
    if ('initialMarine' in control or candidate['schema'] != 'F09-ENTRY-061-coastal-initial-state-evidence-v1'
            or reference_doc['modelCell'] != candidate['daily'][0]['sea']['id']):
        raise ValueError('Incorrect initial-state comparison inputs')

    daily = []
    for row, original, initialized in zip(
            reference_doc['daily'], control['dailyMeanCoastTempC'],
            candidate['dailyMeanCoastTempC'], strict=True):
        if not isfinite(initialized) or original != row['noaaSurfaceHeatC']:
            raise ValueError('Inconsistent daily temperatures')
        daily.append({
            'utcDate': row['utcDate'], 'observedC': row['observedC'],
            'controlC': original, 'initializedC': initialized,
        })
    observed = [row for row in daily if row['observedC'] is not None]
    later = [row for row in observed if row['utcDate'] != daily[0]['utcDate']]
    channels = ('controlC', 'initializedC')
    results = {
        'referenceSha256': sha256(reference.read_bytes()).hexdigest(),
        'allCoveredDays': {key: score(observed, key) for key in channels},
        'afterInitializationDay': {key: score(later, key) for key in channels},
        'daily': daily,
    }
    target.write_text(json.dumps(results, indent=2) + '\n')
    print(json.dumps({key: value for key, value in results.items() if key != 'daily'}))


if __name__ == '__main__':
    main(*map(Path, sys.argv[1:]))
