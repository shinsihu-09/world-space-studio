"""Time-integrated oxygen activity, exact for frozen first-order forcing.
Not a calibrated physiological law. At the zero boundary the pointwise gate is zero.
"""
import math
from oxygen import check,good

def logratio(x):
    return math.log1p(x)/x if x else 1.

def average(c,cs,k,src,dem,h,K):
    check(all(good(x) and x>=0 for x in (c,cs,k,src,*dem)) and good(h) and 0<h<=12 and good(K) and K>0,'ACTIVITY_INPUT')
    b=src-math.fsum(dem)+k*cs
    free=min(h,c/(-b) if k==0 else math.log1p(k*c/(-b))/k) if b<0 else h
    if not free:return 0.
    if k==0:
        j=free/(c+K)*logratio(b*free/(c+K))
    else:
        phi=math.expm1(k*free)/k
        j=phi/(c+K)*logratio((b+k*K)*phi/(c+K))
    a=(free-K*j)/h
    check(-1e-12<=a<=1+1e-12,'ACTIVITY_RANGE')
    return min(1.,max(0.,a))
