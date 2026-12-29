"""Renders the dry DI through the plugin and prints loudness, peak and balance.
Usage: measure.py [id=value ...], or measure.py presets. Needs numpy and scipy."""
import re, subprocess, sys, tempfile, pathlib
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from scipy.io import wavfile
from scipy.signal import lfilter, resample_poly
ROOT=pathlib.Path(__file__).parent.parent
EXE=ROOT/'lib/target/release/examples/render.exe'
def di():
    rate,x=wavfile.read(ROOT/'docs/audio/dry-di.wav')
    x=x/np.iinfo(x.dtype).max if x.dtype.kind=='i' else x
    x=x if x.ndim==1 else x[:,0]
    return resample_poly(x,48000,rate) if rate!=48000 else x
def render(x,args,rate=48000):
    with tempfile.TemporaryDirectory() as d:
        a,b=pathlib.Path(d,'a'),pathlib.Path(d,'b')
        np.asarray(x,'<f4').tofile(a)
        subprocess.run([EXE,a,b,str(rate),*args],check=True)
        return np.fromfile(b,'<f4').reshape(-1,2)[:,0].astype(float)
def lufs(y):
    """BS.1770 at 48 kHz, for the same signal in both channels."""
    k=lfilter([1.53512485958697,-2.69169618940638,1.19839281085285],[1,-1.69065929318241,.73248077421585],y)
    k=lfilter([1,-2,1],[1,-1.99004745483398,.99007225036621],k)
    n,h=19200,4800
    p=2*np.array([np.mean(k[i:i+n]**2) for i in range(0,len(k)-n,h)]); L=lambda v:-.691+10*np.log10(v+1e-20)
    p=p[L(p)>-70]; p=p[L(p)>L(p.mean())-10]; return L(p.mean())
BANDS=[(60,120),(120,250),(250,500),(500,1000),(1000,2000),(2000,4000),(4000,8000),(8000,16000)]
def balance(y):
    s=np.abs(np.fft.rfft(y))**2; f=np.fft.rfftfreq(len(y),1/48000)
    e=np.array([s[(f>=a)&(f<b)].sum() for a,b in BANDS]); return 10*np.log10(e/e.sum())
def report(name,args,x):
    y=render(x,args); return '%-15s %6.1f LUFS  peak %.3f  '%(name,lufs(y),abs(y).max())+' '.join('%6.1f'%b for b in balance(y))
CHOICE={'drive':0,'overdrive':1,'v30':0,'g12m':1,'true':1,'false':0}
def presets():
    text=(ROOT/'soundor.config.ts').read_text(encoding='utf-8')
    for name,body in re.findall(r"name: '([^']+)', parameters: \{(.*?)\}",text,re.S):
        yield name,['%s=%s'%(k,CHOICE.get(v.strip("'"),v)) for k,v in re.findall(r"(\w+): ('?[\w.-]+'?)",body)]
if __name__=='__main__':
    x=di(); jobs=list(presets()) if sys.argv[1:]==['presets'] else [(' '.join(a.split()) or 'default',a.split()) for a in (' '.join(sys.argv[1:]).split(' / '))]
    print(' '*39,' '.join('%6d'%a for a,_ in BANDS))
    with ThreadPoolExecutor(6) as pool:
        for line in pool.map(lambda j:report(*j,x),jobs): print(line)
