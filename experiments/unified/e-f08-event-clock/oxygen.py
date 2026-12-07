"""Exact conditional oxygen exchange model: mg/L, hours."""
import math
TOL=1e-10
def check(ok,m):
    if not ok:raise ValueError(m)
def good(x):return type(x) in (int,float) and math.isfinite(x)
def saturation(t):
    check(good(t) and 0<=t<=40,'TEMP')
    a=t+273.15
    return math.exp(-139.34411+1.575701e5/a-6.642308e7/a**2+1.2438e10/a**3-8.621949e11/a**4)
def advance(c,cs,k,src,dem,h):
    check(all(good(x) and x>=0 for x in (c,cs,k,src,*dem)) and good(h) and 0<h<=12,'INPUT')
    d=math.fsum(dem);b=src-d+k*cs
    # Free solution until first zero boundary. Compute time to zero without cancellation.
    if b<0:
        hit=c/(-b) if k==0 else math.log1p(k*c/(-b))/k
        free=min(h,hit)
    else:free=h
    def value(t):
        if k==0:return c+b*t
        return c*math.exp(-k*t)+b*(-math.expm1(-k*t))/k
    def integ(t):
        if k==0:return c*t+b*t*t/2
        phi=-math.expm1(-k*t)/k
        return c*phi+b/k*(t-phi)
    end=0. if free<h else value(free)
    check(end>=-1e-12,'NEGATIVE');end=max(end,0.)
    # Sign-resolved atmosphere flux integrals, including a saturation crossing.
    gasin=gasout=0.
    if k and free>0:
        cut=[0.,free]
        if (c-cs)*(value(free)-cs)<0:
            eq=b/k
            cross=-math.log((cs-eq)/(c-eq))/k
            check(0<cross<free,'CROSS');cut=[0.,cross,free]
        for lo,hi in zip(cut,cut[1:]):
            gas=k*(cs*(hi-lo)-(integ(hi)-integ(lo)))
            if gas>=0:gasin+=gas
            else:gasout-=gas
    bound=h-free
    gasin+=bound*k*cs
    unmet=max(0.,d-src-k*cs)*bound
    req=d*h;actual=req-unmet
    check(actual>=-1e-12,'ACTUAL');actual=max(0.,actual)
    actuals=[actual*x/d for x in dem] if d else [0. for x in dem]
    r={'source':src*h,'requested':req,'actual':actual,'unmet':unmet,'gasIn':gasin,'gasOut':gasout,'end':end,'actualBySink':actuals,'boundaryHours':bound}
    check(abs(end-c-r['source']+actual-gasin+gasout)<TOL,'BALANCE')
    return r

