"""Extract 30 exact daily NOAA PSL NCEP R2 fields from annual NetCDF files."""
from ctypes import CDLL, byref, c_double, c_int, c_size_t
from ctypes.util import find_library
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
from pathlib import Path
import sys

BASE='https://downloads.psl.noaa.gov/Datasets/ncep.reanalysis2.dailyavgs/gaussian_grid/'
EPOCH=datetime(1800,1,1,tzinfo=timezone.utc)
START=datetime(2020,7,1,tzinfo=timezone.utc)
DAYS,WIDTH,HEIGHT=30,192,94
FIELDS=('prate','lhtfl','dswrf','uswrf','dlwrf','ulwrf','shtfl')
COAST={'NZ/6/23/55':(35.36570430138219,-75.1243179983612),
       'NZ/6/23/54':(34.19845403350222,-75.1243179983612)}
library=CDLL(find_library('netcdf') or 'libnetcdf.so')

def call(name,*args):
    code=getattr(library,name)(*args)
    if code:
        raise ValueError(f'NetCDF {name} returned {code}')

def extract(path,var):
    ds=c_int()
    call('nc_open',str(path).encode(),0,byref(ds))
    try:
        def vid(name):
            v=c_int()
            call('nc_inq_varid',ds,name.encode(),byref(v))
            return v
        def shape(v,dimensions):
            n=c_int()
            call('nc_inq_varndims',ds,v,byref(n))
            if n.value!=len(dimensions):
                raise ValueError('Unexpected dimensionality')
            ids=(c_int*n.value)()
            call('nc_inq_vardimid',ds,v,ids)
            for id,expected in zip(ids,dimensions):
                size=c_size_t()
                call('nc_inq_dimlen',ds,id,byref(size))
                if size.value!=expected:
                    raise ValueError('Unexpected array shape')
        def read(name,start,size):
            v=vid(name)
            dimensions={'lat':[HEIGHT],'lon':[WIDTH],'time':[366]}
            shape(v,dimensions.get(name,[366,HEIGHT,WIDTH]))
            n=1
            for extent in size:n*=extent
            values=(c_double*n)()
            call('nc_get_vara_double',ds,v,(c_size_t*len(start))(*start),(c_size_t*len(size))(*size),values)
            return list(values)
        def attr(v,name):
            from ctypes import create_string_buffer
            n=c_size_t()
            call('nc_inq_attlen',ds,v,name.encode(),byref(n))
            buf=create_string_buffer(n.value+1)
            call('nc_get_att_text',ds,v,name.encode(),buf)
            return buf.value.decode()
        units=attr(vid(var),'units')
        if units!=('Kg/m^2/s' if var=='prate' else 'W/m^2'):
            raise ValueError(f'Unexpected {var} units: {units}')
        time_units=attr(vid('time'),'units')
        if not time_units.startswith('hours since 1800-1-1'):
            raise ValueError(f'Unexpected time units: {time_units}')
        begin=(START-datetime(2020,1,1,tzinfo=timezone.utc)).days
        times=read('time',[begin],[DAYS])
        if any(EPOCH+timedelta(hours=t)!=START+timedelta(days=i) for i,t in enumerate(times)):
            raise ValueError('Incomplete or shifted UTC calendar')
        data=read(var,[begin,0,0],[DAYS,HEIGHT,WIDTH])
        from math import isfinite
        if not all(isfinite(x) and abs(x)<1e5 for x in data) or var=='prate' and min(data)<0:
            raise ValueError(f'Invalid or missing {var} cells')
        meta={'url':BASE+f'{var}.sfc.gauss.2020.nc','bytes':path.stat().st_size,
              'sha256':sha256(path.read_bytes()).hexdigest(),'units':units}
        return (read('lat',[0],[HEIGHT]),read('lon',[0],[WIDTH])),data,meta
    finally:
        call('nc_close',ds)

def main(raw,target):
    fields,metadata={},{}
    axes=None
    for var in FIELDS:
        grid,fields[var],metadata[var]=extract(raw/(var+'.nc'),var)
        if axes is not None and axes!=grid:
            raise ValueError('Inconsistent grids')
        axes=grid
    def nearest(axis,x):
        return min(range(len(axis)),key=lambda j:abs(axis[j]-x))
    sea={}
    for key,(lat,lon) in COAST.items():
        a=nearest(axes[0],lat)
        b=nearest(axes[1],lon%360)
        indexes=[day*HEIGHT*WIDTH+a*WIDTH+b for day in range(DAYS)]
        sea[key]={'modelLat':lat,'modelLon':lon,'gridLat':axes[0][a],'gridLon':axes[1][b],
                  'fields':{v:[fields[v][i] for i in indexes] for v in FIELDS if v!='prate'}}
    counts={v:len(x) for v,x in fields.items()}
    iso=lambda i:(START+timedelta(days=i)).isoformat().replace('+00:00','Z')
    doc={'grid':{'width':WIDTH,'height':HEIGHT,'latitudes':axes[0],'longitudes':axes[1]},
         'intervals':[{'start':iso(i),'end':iso(i+1),'durationHours':24} for i in range(DAYS)],
         'fields':{v:fields[v] for v in ('prate','lhtfl')},'coastalHeat':sea,'source':metadata}
    target.write_text(json.dumps(doc,separators=(',',':'))+'\n')
    print(json.dumps({'days':DAYS,'counts':counts,'source':metadata}))

if __name__=='__main__':
    main(*map(Path,sys.argv[1:]))
