"""Create an initialization profile and retain independent source diagnostics."""

from ctypes import CDLL, byref, c_double, c_int, c_size_t, create_string_buffer
from ctypes.util import find_library
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
import json
from pathlib import Path
import sys

import numpy as np
from scipy.io import netcdf_file


START = datetime(2020, 7, 1, tzinfo=timezone.utc)
DEPTH_M = 20
CELLS = {
    'NZ/6/23/55': [35.36570430138219, -75.1243179983612],
    'NZ/6/23/54': [34.19845403350222, -75.1243179983612],
}


def metadata(path, record):
    data = path.read_bytes()
    if len(data) != record['bytes'] or sha256(data).hexdigest() != record['sha256']:
        raise ValueError(f'Source does not match recorded hash and size: {path}')
    return record


def read_hycom(path):
    with netcdf_file(path, mmap=False, maskandscale=True) as file:
        time = file.variables['time']
        epoch = datetime(2000, 1, 1, tzinfo=timezone.utc)
        if (time.units != b'hours since 2000-01-01 00:00:00' or time.shape != (1,)
                or epoch + timedelta(hours=float(time[0])) != START):
            raise ValueError('HYCOM slice time differs from simulation start')
        depth = file.variables['depth']
        if depth.units != b'm' or depth.positive != b'down':
            raise ValueError('Unexpected HYCOM vertical units')
        z = depth[:]
        keep = z <= DEPTH_M
        z = z[keep]
        if z[0] != 0 or z[-1] != DEPTH_M or not np.all(np.diff(z) > 0):
            raise ValueError('Missing HYCOM depth boundaries')
        lat, lon = (file.variables[name][:] for name in ('lat', 'lon'))
        temp, salt = (file.variables[name] for name in ('water_temp', 'salinity'))
        if temp.units != b'degC' or salt.units != b'psu':
            raise ValueError('Unexpected HYCOM temperature or salinity units')
        cells = {}
        for cell_id, (y, x) in CELLS.items():
            row = np.argmin(abs(lat - y))
            col = np.argmin(abs(lon - x % 360))
            if abs(lat[row] - y) > .021 or abs(lon[col] - x % 360) > .041:
                raise ValueError(f'Nearest HYCOM center missing for {cell_id}')
            t, s = (var[0, keep, row, col] for var in (temp, salt))
            if any(np.ma.is_masked(v) or not np.all(np.isfinite(v)) for v in (t, s)):
                raise ValueError(f'Incomplete upper-ocean profile for {cell_id}')
            if not np.all((t > 0) & (t <= 45) & (s >= 0) & (s < 75)):
                raise ValueError(f'Profile outside warm diagnostic range for {cell_id}')
            cells[cell_id] = {
                'modelCoordinates': [y, x],
                'hycomCoordinates': [float(lat[row]), float(lon[col]) - 360],
                'depthM': DEPTH_M,
                'temperatureC': float(np.trapezoid(np.asarray(t), z) / DEPTH_M),
                'salinityGKg': float(np.trapezoid(np.asarray(s), z) / DEPTH_M),
                'hycomDepthsM': z.tolist(),
                'hycomTemperatureC': t.tolist(),
                'hycomPracticalSalinity': s.tolist(),
                'icePercent': 0,
                'iceBasis': 'Ice-free warm-layer assumption, not an observed percentage',
            }
    return cells


def oisst_reference(path):
    # Read selected packed NetCDF-4 scalars without loading global fields.
    lib = CDLL(find_library('netcdf') or 'libnetcdf.so')
    dataset = c_int()

    def call(name, *args):
        if getattr(lib, name)(*args):
            raise ValueError(f'OISST read failed in {name}')

    call('nc_open', str(path).encode(), 0, byref(dataset))
    try:
        def variable(name):
            var = c_int()
            call('nc_inq_varid', dataset, name.encode(), byref(var))
            return var

        def scalar(var, *indices):
            value = c_double()
            call('nc_get_var1_double', dataset, var,
                 (c_size_t * len(indices))(*indices), byref(value))
            return value.value

        def number(var, key):
            value = c_double()
            call('nc_get_att_double', dataset, var, key, byref(value))
            return value.value

        def units(var):
            length = c_size_t()
            call('nc_inq_attlen', dataset, var, b'units', byref(length))
            result = create_string_buffer(length.value + 1)
            call('nc_get_att_text', dataset, var, b'units', result)
            return result.value

        time = variable('time')
        epoch = datetime(1978, 1, 1, 12, tzinfo=timezone.utc)
        if (units(time) != b'days since 1978-01-01 12:00:00'
                or (epoch + timedelta(days=scalar(time, 0))).date() != START.date()):
            raise ValueError('OISST date mismatch')
        lat, lon, sst, ice = map(variable, ('lat', 'lon', 'sst', 'ice'))
        if (units(lat), units(lon), units(sst), units(ice)) != (
                b'degrees_north', b'degrees_east', b'Celsius', b'%'):
            raise ValueError('OISST units differ')
        result = {}
        for cell, (y, x) in CELLS.items():
            row = round((y + 89.875) / .25)
            col = round((x % 360 - .125) / .25)
            y_grid, x_grid = scalar(lat, row), scalar(lon, col)
            if abs(y_grid - y) > .125 or abs(x_grid - x % 360) > .125:
                raise ValueError('OISST nearest grid cell mismatch')

            def unpack(var):
                raw = scalar(var, 0, 0, row, col)
                if raw == number(var, b'_FillValue'):
                    return None
                return raw * number(var, b'scale_factor') + number(var, b'add_offset')

            result[cell] = {
                'coordinates': [y_grid, x_grid - 360],
                'seaSurfaceTemperatureC': unpack(sst),
                'icePercent': unpack(ice),
            }
        return result
    finally:
        call('nc_close', dataset)


def river_reference(path):
    features = json.loads(path.read_text())['features']
    values = {}
    for feature in features:
        row = feature['properties']
        key = date.fromisoformat(row['time'])
        if (row['monitoring_location_id'], row['parameter_code'], row['statistic_id'],
                row['unit_of_measure'], row['approval_status']) != (
                'USGS-02081094', '00010', '00003', 'degC', 'Approved') or key in values:
            raise ValueError('Unexpected or duplicate USGS record')
        values[key] = float(row['value'])
    if sorted(values) != [START.date() + timedelta(days=i) for i in range(30)]:
        raise ValueError('USGS comparison date coverage incomplete')
    return {
        'station': 'USGS-02081094',
        'coordinates': features[0]['geometry']['coordinates'][::-1],
        'dateBasis': 'station daily record',
        'temperatureCByDate': {str(day): values[day] for day in sorted(values)},
        'usedInModel': False,
        'reason': 'Hydrologic correspondence to the modeled outlet has not been established',
    }


def main(raw, target):
    first = json.loads((raw / 'sources.json').read_text())
    recovery = json.loads((raw / 'sources-recovery.json').read_text())
    names = ['hycom-ts-2020.nc', 'oisst.nc', 'usgs-daily.json']
    sources = {name: metadata(raw / name, (first | recovery)[name]) for name in names}
    cells = read_hycom(raw / names[0])
    result = {
        'schema': 'coastal-initial-state-v1',
        'startUtc': START.strftime('%Y-%m-%dT%H:%M:%SZ'),
        'mapping': 'Nearest HYCOM wet profile, trapezoidal average 0–20 m, practical salinity used numerically as g/kg proxy',
        'cells': cells,
        'oisstSurfaceReference': oisst_reference(raw / names[1]),
        'riverReference': river_reference(raw / names[2]),
        'sources': sources,
    }
    target.write_text(json.dumps(result, indent=2) + '\n')


if __name__ == '__main__':
    main(*map(Path, sys.argv[1:]))
