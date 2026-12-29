"""Continuous-time small-signal check of the power stage and preamp, solved as
a nodal circuit with complex numbers. Prints the targets the Rust tests use."""
import functools, sys
import numpy as np
TAU=2*np.pi
def solve(n,parts,srcs,s):
    """parts: ('r'|'c'|'l',a,b,value) or ('gm',out+,out-,ctl+,ctl-,g). srcs: node->volts. node 0 = ground"""
    Y=np.zeros((n,n),complex)
    for p in parts:
        if p[0]=='gm':
            _,o,q,a,b,g=p
            Y[o,a]+=g;Y[o,b]-=g;Y[q,a]-=g;Y[q,b]+=g
        else:
            k,a,b,v=p; y={'r':lambda:1/v,'c':lambda:s*v,'l':lambda:1/(s*v)}[k]()
            Y[a,a]+=y;Y[b,b]+=y;Y[a,b]-=y;Y[b,a]-=y
    known=[0]+list(srcs); free=[i for i in range(n) if i not in known]
    v=np.zeros(n,complex)
    for k,x in srcs.items(): v[k]=x
    v[free]=np.linalg.solve(Y[np.ix_(free,free)],-Y[np.ix_(free,known)]@v[known])
    return v
def par(*r): return 1/sum(1/x for x in r)
# operating points -----------------------------------------------------------
@functools.cache
def pair_idle(B,ohms,depth):
    feet=par(4700,ohms+depth); I=np.array([1e-3,1e-3]); R=[82e3,100e3]
    for _ in range(80):
        t=I.sum()
        for k in range(2):
            lo,hi=0,5e-3
            for _ in range(50):
                m=(lo+hi)/2; tot=m+I[1-k]
                e=-470*tot+(B-R[k]*m-(470+10e3+feet)*tot)/100
                if 0.00188*max(e,0)**1.5>m: lo=m
                else: hi=m
            I[k]=.5*I[k]+.5*lo
    return I
# Both halves of the output stage together, below their limit: amperes for each
# volt between the grids, and what the plates draw. lib/src/power.rs.
GM,LEAK=0.00897,3.17e-5
V30=dict(re=12.9,le=.182e-3,eddy=[(1.87e-3,7.25),(.534e-3,29.),(.252e-3,147.)],fc=110.,qmc=5.,qec=.75)
def seen(d):
    """The load as the output valves see it: lib/src/speaker.rs."""
    return dict(d,le=.099*d['le'],eddy=[(.099*l,r) for l,r in d['eddy']],fc=.791*d['fc'],qmc=.4*d['qmc'],qec=.555*d['qec'])
def track(x,two,five,eight): return np.interp(x,[0,.2,.5,.8,1],[0,two,five,eight,1])
def power(hz,fb,depth,pres,drv=V30,raa=1900.,leak=16.7e-3,shunt=10e-12,cgrid=0.,pcap=59e-12,open_loop=False,lm=381.,copper=70.,loss=(3e-9,2e3)):
    s=1j*TAU*hz
    ohms=13.3e3+103e3*track(.5-fb/10,.0365,.113,.66)
    d=300+329e3*track(depth,.067,.2,.528); drv=seen(drv)
    I=pair_idle(378,ohms,d); g=1.5*0.00188*(I/0.00188)**(1/3)
    k=raa/64
    SRC,W,G1,G2,J,K,F,P,D,A1,A2,O1,O2,V,L,T,TAP,X=range(1,19)
    parts=[('r',SRC,W,47e3),('c',W,G1,208e-9),('r',G1,J,1e6),('r',G2,J,1e6),('c',G2,F,480e-9),
      ('r',K,J,470),('r',J,F,10e3),('r',F,0,4.7e3),('r',F,P,1+27e3*(1-pres)),('c',P,0,100e-9),
      ('r',F,D,ohms),('r',D,TAP,d),('c',D,TAP,4.9e-9),
      ('gm',A1,K,G1,K,g[0]),('r',A1,K,100/g[0]),('gm',A2,K,G2,K,g[1]),('r',A2,K,100/g[1]),
      ('r',A1,0,82e3),('r',A2,0,100e3),('c',A1,A2,pcap),('c',A1,O1,234e-9),('c',A2,O2,234e-9),('r',O1,0,220e3),('r',O2,0,220e3),
      ('c',O1,0,cgrid+1e-18),('c',O2,0,cgrid+1e-18),
      # half primary: i = I2 - I1
      ('gm',0,V,O2,O1,GM),('r',V,0,1/LEAK),('l',V,0,lm/4),('c',V,0,4*shunt),('c',V,X,4*loss[0]+1e-18),('r',X,0,loss[1]/4),
      ('l',V,L,leak/4),('r',L,T,copper/4)]
    w=TAU*hz;res=drv['re']*drv['qmc']/drv['qec'];wc=TAU*drv['fc']
    z=drv['re']+s*drv['le']+sum(s*l*r/(r+s*l) for l,r in drv['eddy'])+1/(1/res+s*drv['qmc']/(wc*res)+wc*drv['qmc']/(res*s))
    parts.append(('r',T,0,z*k))
    n=19; ratio=.5/np.sqrt(k)
    # tap is a controlled source: solve twice and close the loop by superposition
    a=solve(n,parts,{SRC:1.,TAP:0.},s); b=solve(n,parts,{SRC:0.,TAP:1.},s)
    beta=b[T]*ratio
    if open_loop: return beta
    t=a[T]*ratio/(1-beta); v=a+t*b
    full=2*470*np.sqrt(16/raa)
    return np.abs([v[O1],v[O2],v[F],t/(.5*full)])
RES=dict(re=15.9,le=1e-9,eddy=[(1e-9,.05)]*3,fc=100.,qmc=.001,qec=1.)
def margins(name,drv,**more):
    """b returns for 1 V sent round the loop. It must stay clear of +1."""
    f=np.r_[np.geomspace(3,3000,60),np.geomspace(3100,400e3,160)]
    for fb in (-5,0,5):
        for depth,pres in ((.5,.5),(1,1),(0,0)):
            b=np.array([power(x,fb,depth,pres,drv,open_loop=True,**more) for x in f]); hf=f>3000
            print(name,fb,depth,pres,'loop at 1k %.2f'%abs(b[np.argmin(abs(f-1000))]),
              'closest above 3k %.2f at %.0f Hz'%(b.real[hf].max(),f[hf][np.argmax(b.real[hf])]),
              'below %.2f at %.0f Hz'%(b.real[~hf].max(),f[~hf][np.argmax(b.real[~hf])]))
if __name__=='__main__' and sys.argv[1:2]==['targets']:
    for name,drv in (('RESISTOR',RES),('VINTAGE',V30)):
        for knobs in ((.5,0,.5),(0,-5,0),(1,5,1),(.5,5,.5)):
            print(name,knobs,[round(float(power(hz,knobs[1],knobs[0],knobs[2],drv)[3]),4) for hz in (60,110,400,1000,3000,8000)])
if __name__=='__main__' and sys.argv[1:2]==['margins']:
    margins(sys.argv[2],{'resistor':RES,'v30':V30}[sys.argv[2]],**{k:float(v) for k,v in (a.split('=') for a in sys.argv[3:])})
