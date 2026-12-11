"""Compare the two modeled daily means with an independent NDBC record."""

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
from math import isfinite, sqrt
from pathlib import Path
from statistics import mean
import sys

from scipy.io import netcdf_file


START = datetime(2020, 7, 1, tzinfo=timezone.utc)
DAYS = 30
MINIMUM_HOURS = 18
SECONDS_PER_HOUR = 3600
NDBC_URL = 'https://www.ndbc.noaa.gov/station_history.php?station=41025'


def observations(path):
    first = int(START.timestamp())
    stop = first + DAYS * 24 * SECONDS_PER_HOUR
    hourly = defaultdict(list)
    with netcdf_file(path, mmap=False) as dataset:
        time = dataset.variables['time']
        temperature = dataset.variables['sea_surface_temperature']
        if time.units != b'seconds since 1970-01-01 00:00:00 UTC':
            raise ValueError('Unexpected station time units')
        if temperature.units != b'degree_Celsius':
            raise ValueError('Unexpected station temperature units')
        for timestamp, reading in zip(time[:], temperature[:, 0, 0], strict=True):
            value = float(reading)
            if first <= timestamp < stop and isfinite(value) and value != temperature._FillValue:
                hourly[int(timestamp - first) // SECONDS_PER_HOUR].append(value)
        location = {
            'lat': float(dataset.variables['latitude'][0]),
            'lon': float(dataset.variables['longitude'][0]),
        }

    daily = []
    for day in range(DAYS):
        hours = [hourly[hour] for hour in range(day * 24, (day + 1) * 24) if hour in hourly]
        daily.append({
            'utcDate': (START + timedelta(days=day)).date().isoformat(),
            'observedC': mean(mean(values) for values in hours) if len(hours) >= MINIMUM_HOURS else None,
            'observedHours': len(hours),
            'observedSamples': sum(map(len, hours)),
        })
    return daily, location


def model_series(path):
    summary = json.loads(path.read_text())
    values = summary['dailyMeanCoastTempC']
    if (summary['source']['startUtc'] != '2020-07-01T00:00:00Z'
            or summary['source']['endUtcExclusive'] != '2020-07-31T00:00:00Z'
            or summary['checkedMinutes'] != DAYS * 1440
            or len(values) != DAYS
            or not all(isfinite(value) for value in values)):
        raise ValueError('Model output does not cover the requested UTC dates')
    return values


def main(station, control, heat, target):
    daily, location = observations(station)
    observed = [row['observedC'] for row in daily if row['observedC'] is not None]
    if not observed:
        raise ValueError('No daily means meet the hourly coverage minimum')
    scores = {}
    for name, path in [('control', control), ('noaaSurfaceHeat', heat)]:
        modeled = model_series(path)
        errors = []
        for row, value in zip(daily, modeled, strict=True):
            row[name + 'C'] = value
            if row['observedC'] is not None:
                errors.append(value - row['observedC'])
        scores[name] = {
            'rangeC': [min(modeled), max(modeled)],
            'meanBiasC': mean(errors),
            'rmseC': sqrt(mean(error**2 for error in errors)),
        }
    result = {
        'station': '41025', 'source': NDBC_URL, 'coordinates': location,
        'stationSha256': sha256(station.read_bytes()).hexdigest(),
        'dateBasis': 'UTC', 'minimumObservedHoursPerDay': MINIMUM_HOURS,
        'modelCell': 'NZ/6/23/55', 'daysCompared': len(observed),
        'daysExcluded': [row['utcDate'] for row in daily if row['observedC'] is None],
        'observedRangeC': [min(observed), max(observed)],
        'observedHours': sum(row['observedHours'] for row in daily),
        'observedSamples': sum(row['observedSamples'] for row in daily),
        'scores': scores, 'daily': daily,
    }
    target.write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps({key: value for key, value in result.items() if key != 'daily'}))


if __name__ == '__main__':
    main(*map(Path, sys.argv[1:]))
