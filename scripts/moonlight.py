import numpy as np,wave,json
from pathlib import Path
import sys
p=Path(sys.argv[1])
R=48000
with wave.open(str(p/'Speech.wav'),'rb') as src:
 v=np.frombuffer(src.readframes(src.getnframes()),dtype='<i2').astype(float).reshape(-1,2)/32768
starts=json.loads((p/'timing.json').read_text())['starts']
def save(name,x):
 with wave.open(str(p/(name+'.wav')),'wb') as f:
  f.setparams((2,2,R,0,'NONE',''))
  f.writeframes((np.clip(x,-.985,.985)*32767).astype('<i2').tobytes())
def track(name,duration):
 rng=np.random.default_rng(72)
 n=min(len(v),round(R*duration))
 m=np.zeros((n,2))
 def add(at,a,pan=0):
  j=round(R*at)
  if j>=n:return
  count=min(len(a),n-j)
  m[j:j+count]+=a[:count,None]*np.sqrt([1-pan,1+pan])
 def T(d):return np.arange(round(d*R))/R
 def hz(k):return 440*2**((k-69)/12)
 def wavelet(f,t):return np.sin(2*np.pi*f*t)
 def shape(t,a,r):return np.minimum(t/a,1)*np.minimum((t[-1]-t)/r,1)
 def pad(at,key,d,g):
  t=T(d)
  for side in [-1,1]:
   f=hz(key)*2**(side*.055/12)
   a=.65*wavelet(f,t)+.25*wavelet(2*f,t)+.095*wavelet(3*f,t)+.055*wavelet(4*f,t)
   add(at,a*shape(t,.48,.96)*g,side*.74)
 def bell(at,key,g,pan=0):
  t=T(2.4);freq=hz(key)
  a=np.zeros(len(t))
  for mult,weight,decay in [(1,.84,2.1),(2.01,.31,4),(2.98,.14,5),(5.09,.12,12)]:
   a+=wavelet(freq*mult,t)*np.exp(-decay*t)*weight
  a*=shape(t,.007,.21)*g
  add(at,a,pan);add(at+.265,a*.18,-.65);add(at+.43,a*.12,.64)
 # Leave the punchlines and the alarm silent.
 for i,keys in [(0,[45,52,59]),(2,[41,48,57]),(4,[43,50,59]),(8,[40,47,55]),(12,[41,48,57]),(16,[45,52,59]),(22,[45,52,59])]:
  at=starts[i]
  for j,key in enumerate(keys):pad(at+.08*j,key,3.8,.047)
 for ix in [0,22]:
  at=starts[ix]
  for j,note in enumerate([76,71,78]):bell(at+[0,.49,1.26][j],note,.073,.29*j-.29)
 for ix,key in [(2,69),(4,67),(8,71),(12,69),(16,64)]:
  bell(starts[ix],key,.036,.12)
  bell(starts[ix]+.52,key+7,.032,-.18)
 for shift,gain in [(.161,.12),(.45,.065)]:
  d=int(shift*R);m[d:]+=m[:-d,::-1]*gain
 # Attenuate the score when speech is present, with lookahead and gradual release.
 block=960
 levels=np.sqrt(np.mean(np.pad(v[:n,0],(0,(-n)%block)).reshape(-1,block)**2,axis=1))
 talk=np.convolve(np.clip(levels*24,0,1),np.ones(17)/17,'same')
 gain=.67-.39*np.interp(np.arange(n)/block+3,np.arange(len(talk)),talk)
 m*=gain[:,None]*np.clip((n-np.arange(n))[:,None]/(R*.52),0,1)
 # Music peak stays below the narration even in gaps.
 m*=min(1,.078/np.max(abs(m)))
 mix=v[:n]*1.15+m
 print('Music peak',abs(m).max(),'speech peak',abs(v).max(),'mix peak',abs(mix).max())
 print('relative rms',20*np.log10(np.linalg.norm(m)/np.linalg.norm(v)))
 save('Music',m);save('Mix',mix)
track('Maanlicht',len(v)/R)
