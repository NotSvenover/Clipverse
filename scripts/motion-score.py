from pathlib import Path
import numpy as np, wave,json,sys
R=48000
story=json.loads(Path('script.json').read_text(encoding='utf8'))
beats=[]; starts=[]; lens=[]; clips=[]
voice_only='--voice-only' in sys.argv
time=.035 if voice_only else .085
for i in range(len(story)):
 x=np.fromfile(str(i)+'.raw','<f4')
 indices=np.where(abs(x)>.008)[0]
 x=x[max(0,indices[0]-840):indices[-1]+1600]
 x=np.interp(np.arange(0,len(x),.509 if voice_only else .5),np.arange(len(x)),x)
 x=x+.36*np.diff(x,prepend=0)
 x=.73*np.tanh(x*.177/(np.sqrt(np.mean(x*x))+.00001))
 starts.append(time);lens.append(len(x)/R);clips.append(x)
 pause=.85 if i==len(story)-1 else .38 if i in [3,6,7,10,11,15,19,20,21] else .19
 if voice_only:
  pause=.55 if i==len(story)-1 else .04 if i in [1,14] else .27 if i in [0,3,6,7,10,11,15,19,20,21] else .115
 time+=len(x)/R+pause
frames=int(np.ceil(time*24));n=frames*2000
v=np.zeros(n);m=np.zeros((n,2));fx=m.copy()
for at,x in zip(starts,clips):v[int(at*R):int(at*R)+len(x)]=x
def add(at,x,pan=0,to=m):
 a=round(at*R);l=min(len(x),n-a)
 if l>0 and a>=0:to[a:a+l]+=x[:l,None]*np.sqrt([1-pan,1+pan])
pi=np.pi
def T(d):return np.arange(int(d*R))/R
def sin(f,t):return np.sin(2*pi*f*t)
def hz(i):return 440*2**((i-69)/12)
rng=np.random.default_rng(16)
def noise(t):return rng.normal(size=len(t))
def env(t,a,k):return np.minimum(t/a,1)*np.exp(-k*t)*np.clip((t[-1]-t)/.014,0,1)
def note(at,f,d,g,pan=0,to=m):
 t=T(d)
 x=np.sin(2*pi*f*t+1.12*np.exp(-13*t)*sin(f*2,t))+.3*sin(f*2.002,t)+.16*sin(f*3,t)
 add(at,x*g*env(t,.008,3.8/d),pan,to)
beat=60/103
for k in range(int(time/beat)+1):
 at=k*beat
 root,notes=[(30,[54,57,61,68]),(26,[54,57,61,64]),(33,[52,56,61,64]),(28,[52,56,59,66])][(k//4)%4]
 if starts[20]<at<starts[22]:continue
 if k%4==0:
  for j,key in enumerate(notes):note(at+.014*j,hz(key),3.7,.066,j*.32-.48)
 if k%4 in [0,2]:
  t=T(.85);f=hz(root if k%4==0 else root+7)
  add(at,(sin(f,t)+.44*sin(f*2,t)+.15*sin(3*f,t))*.17*env(t,.021,2.4))
 for off in ([0,.75] if k%4==2 else [0] if k%4==0 else []):
  t=T(.32);add(at+off*beat,.36*env(t,.002,14)*np.sin(2*pi*(53*t+2.7*(1-np.exp(-58*t)))))
 if k%2==1:
  t=T(.19);z=noise(t);add(at,(np.diff(z,prepend=0)*.058+.096*sin(185,t))*env(t,.001,26))
 for off in [.03,.535,.785] if k%4==3 else [.02,.535]:
  t=T(.078);z=noise(t);add(at+off*beat,.031*np.diff(z,prepend=0)*env(t,.001,55),.35 if off>.5 else -.3)
 if k%4 in [1,3]:
  f=hz(notes[-1]+12);note(at+.5*beat,f,.54,.041,.32);note(at+.875*beat,f,.44,.018,-.48)
for j in [2,4,8,12,16,20,22]:
 t=T(.34);z=np.convolve(noise(t),np.ones(12)/12,'same')
 add(starts[j]-.21,(z*.03+.052*sin(335-340*t,t))*np.sin(pi*t/.34)**2,0,fx)
for j in range(4):note(starts[2]+j*.13,hz(74+[0,4,7,9][j]),.25,.057,(j-2)*.21,fx)
for j in range(3):note(starts[9]+.44+j*.39,hz(75+j*2),.31,.052,.25,fx)
for j in range(6):
 t=T(.065);add(starts[17]+j*.94,.106*(sin(1010,t)+.3*noise(t))*env(t,.0006,112),0,fx)
for j in range(4):note(starts[20]+1.2+j*.18,hz([81,85,81,85][j]),.27,.12,0,fx)
for j in [7,11,15,19]:
 t=T(.5);add(starts[j]+.1,.19*np.sin(2*pi*(45*t+3*(1-np.exp(-35*t))))*env(t,.002,7),0,fx)
for shift,gain in [(.236,.13),(.466,.076)]:
 d=int(shift*R);m[d:]+=m[:-d,::-1]*gain
t=T(n/R+.01)[:n]
level=np.interp(t,np.arange(len(v[::960]))*.02,np.sqrt(np.mean(np.pad(v,(0,(-n)%960)).reshape(-1,960)**2,axis=1)))
duck=np.convolve(np.clip(level[::480]*11,0,1),np.ones(17)/17,'same')
volume=(.73-.29*np.interp(t,np.arange(len(duck))*.01,duck))*np.clip((n/R-t)/.55,0,1)
volume*=1-.76*np.clip((t-starts[20])*10,0,1)*np.clip((starts[22]-t)*8,0,1)
music=m*volume[:,None]+fx
def write(name,data):
 with wave.open(name+'.wav','wb') as f:
  f.setparams((2,2,R,0,'NONE',''));f.writeframes((np.clip(data,-.988,.988)*32767).astype('<i2').tobytes())
write('Music',music)
write('Speech',np.repeat(v[:,None],2,axis=1))
write('Mix',np.repeat((v*1.14)[:,None],2,axis=1) if voice_only else np.tanh((music+v[:,None])*1.34))
Path('timing.json').write_text(json.dumps(dict(starts=starts,lens=lens,frames=frames)))
for i,s in enumerate(story):
 s['duration']=round((starts[i+1] if i+1<len(story) else frames/24)-(starts[i] if i else 0),6)
Path('scenes.json').write_text(json.dumps(story,indent=2))
print(frames/24,starts)
