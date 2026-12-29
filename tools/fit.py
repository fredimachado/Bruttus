"""Fits the speaker's impedance and the two speaker + SM57 responses with a few filters."""
import numpy as np
from scipy.optimize import least_squares
TAU=2*np.pi
# --- voice coil impedance rise (S29): |12.3 + 0.0328 (jw)^0.66|, 16 ohm
f=np.geomspace(600,20000,60); w=TAU*f
z=12.3+0.0328*(1j*w)**0.66
def coil(p,w,re=12.3):
    le,l2,r2,l3,r3=np.exp(p); s=1j*w
    return re+s*le+s*l2*r2/(r2+s*l2)+s*l3*r3/(r3+s*l3)
def err(p): return np.abs(coil(p,w))/np.abs(z)-1
r=least_squares(err,np.log([1e-4,6e-4,12,3e-4,60]))
print('coil le l2 r2 l3 r3',np.exp(r.x),'max err',np.abs(err(r.x)).max())
# --- acoustic targets, dB
V30={200:98.1,250:98.9,315:97.9,400:98.1,500:100.1,630:100.7,800:100.3,1000:100.9,1150:99.3,1300:98.2,1500:101.3,1750:100.9,2000:103.6,2300:105.8,2700:102.3,3200:105.2,4000:102.6,4500:101.2,5000:96.8,5500:89.7,6000:86.1,7000:81.2,8700:77.4,9640:81.0}
G12M={200:96.8,250:97.1,315:96.4,400:95.6,500:98.1,750:99.1,1000:96.6,1250:94.5,1370:92.7,1600:95.8,1800:101.2,2000:102.6,2460:107.4,2650:103.3,3150:107.5,3660:102.8,4500:99.3,5000:97.0,5500:93.7,6000:89.9,7080:71.8,9225:81.0}
SM57={42:-11.3,50:-10,100:-4.7,200:-.5,400:-1.6,1000:0,2000:.5,3000:1.9,4000:3.5,5000:5.2,6000:6.5,7000:3,8000:2,9000:4,11000:1.3,15000:-3.5}
def interp(t,f): return np.interp(np.log(f),np.log(list(t)),list(t.values()))
FS=192000.
def bell(f,hz,q,g):
    a=10**(g/40);w0=TAU*hz/FS;al=np.sin(w0)/(2*q);c=np.cos(w0);zi=np.exp(-1j*TAU*f/FS)
    return (1+al*a-2*c*zi+(1-al*a)*zi**2)/(1+al/a-2*c*zi+(1-al/a)*zi**2)
def low(f,hz,q):
    w0=TAU*hz/FS;al=np.sin(w0)/(2*q);c=np.cos(w0);zi=np.exp(-1j*TAU*f/FS)
    return (1-c)/2*(1+zi)**2/(1+al-2*c*zi+(1-al)*zi**2)
def db(h): return 20*np.log10(np.abs(h)+1e-12)
def model(p,f,n):
    h=low(f,np.exp(p[0]),.55)*low(f,np.exp(p[1]),1.2)*10**(p[2]/20)
    for hz,q,g in p[3:].reshape(n,3): h=h*bell(f,np.exp(hz),np.exp(q),g)
    return h
for name,t,start in [('V30',V30,[330,540,850,1280,1720,2300,2720,3250,4500,6200,9300]),('G12M',G12M,[330,560,800,1370,1950,2440,2720,3150,4300,7080,9300])]:
    f=np.geomspace(150,11000,260)
    ref=np.interp(500,list(t),list(t.values()))
    target=interp(t,np.clip(f,200,None))-ref+np.where(f>150,interp(SM57,f),0)
    target=np.where(f<200,target[np.searchsorted(f,200)],target)
    # Above 7.2 kHz the published plots are cone breakup 20 dB down. Follow loosely.
    weight=np.where(f>7200,.25,1.)
    n=len(start)
    p0=np.concatenate([[np.log(5200),np.log(5600),0],np.array([[np.log(h),np.log(2.5),.5] for h in start]).ravel()])
    lo=np.concatenate([[np.log(3800),np.log(3800),-12],np.array([[np.log(h/1.22),np.log(.6),-16] for h in start]).ravel()])
    hi=np.concatenate([[np.log(8000),np.log(8000),12],np.array([[np.log(h*1.22),np.log(9),16] for h in start]).ravel()])
    s=least_squares(lambda p:np.r_[(db(model(p,f,n))-target)*weight,.03*p[5::3]],p0,bounds=(lo,hi),max_nfev=400)
    e=db(model(s.x,f,n))-target; m=f<6500
    print(name,'low %.1f %.1f gain %.2f'%(np.exp(s.x[0]),np.exp(s.x[1]),s.x[2]),'mean abs err <6.5k %.2f max %.2f'%(np.abs(e[m]).mean(),np.abs(e[m]).max()))
    for hz,q,g in s.x[3:].reshape(n,3): print('    (%.0f., %.2f, %.2f),'%(np.exp(hz),np.exp(q),g))
