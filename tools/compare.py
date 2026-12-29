"""Sends the same signals through one or more VST3 set-ups and measures the output.
Usage: compare.py <setups.json> [outDir]   Needs numpy and scipy, and tools/host.mjs.
setups.json: { "name": { "plugin": path, "channels": 1|2, "state"?: path, "set": { "Parameter": normalized | {"plain": x} } } }"""
import json, pathlib, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly
ROOT=pathlib.Path(__file__).resolve().parent.parent
R=48000; LEVELS=list(range(-84,1,6)); STEP=R//4; SWEEP_DB=-70
CENTRES=np.array([50,80,125,200,315,500,800,1250,2000,3150,5000,8000,12500])
db=lambda v:20*np.log10(np.abs(v)+1e-12)
def sweep(n=3*R,a=20.,b=20000.):
    t=np.arange(n)/R; k=np.log(b/a); T=n/R
    x=np.sin(2*np.pi*a*T/k*(np.exp(t*k/T)-1)); f=R//50
    x[:f]*=np.linspace(0,1,f); x[-f:]*=np.linspace(1,0,f); return np.concatenate([x*10**(SWEEP_DB/20),np.zeros(R//2)])
def ladder(freq):
    t=np.arange(STEP)/R; return np.concatenate([10**(L/20)*np.sin(2*np.pi*freq*t) for L in LEVELS])
def burst():
    t=np.arange(int(1.6*R))/R; a=np.where((t>=.4)&(t<1.),10**(-6/20),10**(-46/20)); return a*np.sin(2*np.pi*110*t)
def di():
    rate,x=wavfile.read(ROOT/'docs/audio/dry-di.wav'); x=x/np.iinfo(x.dtype).max if x.dtype.kind=='i' else x
    x=x if x.ndim==1 else x[:,0]; return resample_poly(x,R,rate) if rate!=R else x
SIGNALS={'silence':lambda:np.zeros(R),'sweep':sweep,'ladder110':lambda:ladder(110),'ladder1k':lambda:ladder(1000),'burst':burst,'di':di}
def response(x,y):
    n=1<<int(np.ceil(np.log2(len(x)*2))); X=np.fft.rfft(x,n); Y=np.fft.rfft(y[:len(x)],n)
    P=np.abs(X)**2; H=Y*np.conj(X)/(P+P.max()*1e-9); f=np.fft.rfftfreq(n,1/R)
    return np.array([10*np.log10(np.mean(np.abs(H[(f>=c*2**(-1/6))&(f<c*2**(1/6))])**2)+1e-20) for c in CENTRES])
def steps(y,freq):
    out=[]
    for i in range(len(LEVELS)):
        n=R//10; s=y[(i+1)*STEP-n:(i+1)*STEP]; t=np.arange(n)/R
        h=np.array([2*abs(np.mean(s*np.exp(-2j*np.pi*freq*k*t))) for k in range(1,10)])
        out.append({'in':LEVELS[i],'out':db(np.sqrt(np.mean((s-s.mean())**2))),'h':(db(h)-db(h[0]))[1:]})
    return out
def envelope(y):
    n=R//110*2; return [round(float(db(np.sqrt(np.mean(y[int(t*R):int(t*R)+n]**2)))),2) for t in (.3,.405,.42,.45,.5,.6,.8,.95,1.01,1.03,1.06,1.1,1.2,1.4)]
def bands(y):
    s=np.abs(np.fft.rfft(y))**2; f=np.fft.rfftfreq(len(y),1/R); e=np.array([s[(f>=c/1.26)&(f<c*1.26)].sum() for c in CENTRES]); return 10*np.log10(e/e.sum()+1e-20)
def measure(setups,out):
    out=pathlib.Path(out).resolve(); out.mkdir(parents=True,exist_ok=True)
    for k,f in SIGNALS.items(): f().astype('<f4').tofile(out/f'in-{k}.f32')
    def run(item):
        name,s=item; d=out/name; d.mkdir(exist_ok=True)
        jobs=dict(rate=R,channels=s.get('channels',1),jobs=[dict(name=k,input=str(out/f'in-{k}.f32'),set=s.get('set',{})) for k in SIGNALS])
        if s.get('state'): jobs['state']=s['state']
        (d/'jobs.json').write_text(json.dumps(jobs)); p=s['plugin']; p=str(ROOT/p) if not pathlib.Path(p).is_absolute() else p
        r=subprocess.run(['node',str(ROOT/'tools/host.mjs'),'render',p,str(d/'jobs.json'),str(d)],cwd=ROOT,capture_output=True,text=True)
        if r.returncode: raise SystemExit(f'{name}: {r.stderr[-1500:]}')
        y={k:np.fromfile(d/f'{k}.f32','<f4').astype(float) for k in SIGNALS}; g=di()
        return name,dict(noise=float(db(np.sqrt(np.mean(y['silence'][R//2:]**2)))),response=response(sweep(),y['sweep']),l110=steps(y['ladder110'],110),l1k=steps(y['ladder1k'],1000),
            burst=envelope(y['burst']),bands=bands(y['di']),rms=float(db(np.sqrt(np.mean(y['di']**2)))),crest=float(db(np.abs(y['di']).max())-db(np.sqrt(np.mean(y['di']**2)))))
    with ThreadPoolExecutor(2) as pool: return dict(pool.map(run,setups.items()))
def show(res):
    row=lambda a:' '.join('%6.1f'%v for v in a)
    print('noise floor / DI rms / DI crest (dB)'); [print('  %-14s %7.1f %7.1f %6.1f'%(n,r['noise'],r['rms'],r['crest'])) for n,r in res.items()]
    print('small-signal gain in dB, sweep at %d dBFS\n  %-14s %s'%(SWEEP_DB,'Hz',' '.join('%6d'%c for c in CENTRES))); [print('  %-14s %s'%(n,row(r['response']))) for n,r in res.items()]
    print('guitar recording, band balance in dB'); [print('  %-14s %s'%(n,row(r['bands']))) for n,r in res.items()]
    for k,l in (('l110','110 Hz'),('l1k','1 kHz')):
        print('%s output level (dB rms) against input peak\n  %-14s %s'%(l,'dBFS',' '.join('%6d'%v for v in LEVELS))); [print('  %-14s %s'%(n,row([s['out'] for s in r[k]]))) for n,r in res.items()]
        for L in (-60,-36,-12):
            print('  harmonics 2-9 at %d dBFS, dB below the fundamental'%L); [print('    %-12s %s'%(n,row(next(s for s in r[k] if s['in']==L)['h']))) for n,r in res.items()]
    print('110 Hz, quiet - loud 0.4 to 1.0 s - quiet: level over time'); [print('  %-14s %s'%(n,row(r['burst']))) for n,r in res.items()]
if __name__=='__main__':
    res=measure(json.loads(pathlib.Path(sys.argv[1]).read_text(encoding='utf-8')),sys.argv[2] if len(sys.argv)>2 else ROOT/'work/ref/out'); show(res)
