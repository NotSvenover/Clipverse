'use strict';
const media=require('./media');
const clock=require('./montage-clock');
const {timedWords}=require('./short-captions');

// A cue boundary can cap the aligner's last word. Inspect the sound either
// side of that boundary in 10 ms blocks. A low level alone is not a release.
const rate=16000,block=rate/100,prior=20,following=40;
const pixels=64*36,epsilon=1e-6;
function levels(data){
 const {samples}=media.audioFeatures(data);
 if(samples.length<(prior+following)*block)return;
 const rms=[];
 for(let i=0;i<prior+following;i++){
  let sum=0;
  for(let j=i*block;j<(i+1)*block;j++)sum+=samples[j]**2;
  rms.push(Math.sqrt(sum/block));
 }
 if(rms.every(Number.isFinite))return rms;
}
function median(values){
 return [...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
}
function release(rms,start,end,fps,limit){
 const active=median(rms.slice(prior-8,prior));
 const after=rms.slice(prior);
 // The word must still be audible across the cut, then lose at least
 // half its amplitude without another attack. Require 60 ms of lower
 // sound and check through the rounded video frame plus a short guard.
 if(active<.008||Math.min(...rms.slice(prior-2,prior+1))<active/2)return;
 const drop=after.findIndex(x=>x<active/2);
 if(drop<1||drop>15||Math.max(...after.slice(0,drop))>1.5*active)return;
 const stop=start+Math.ceil((end-start+(drop+6)/100)*fps-epsilon)/fps;
 const guard=Math.ceil((stop-end)*100-epsilon)+2;
 if(end+guard/100>limit+epsilon||Math.max(...after.slice(drop,guard))>active/2)return;
 return stop;
}
function distance(data,a,b){
 let total=0;
 for(let p=0;p<pixels;p++)total+=Math.abs(data[a*pixels+p]-data[b*pixels+p]);
 return total/pixels/255;
}
// Only a sustained new shot in the last tenth of a second, entirely
// beyond the spoken word, can shorten a story. A flash, pan, or change
// during the speaker's turn does not identify a new story.
function shot({data,motion,center,base,fps,end,word,rms}){
 const local=motion.slice(1,center);
 const floor=Math.max(.08,4*median(local));
 for(let i=center-1;i>=2;i--){
  const at=base+i/fps;
  if(at<word.end||at<end-.1-epsilon)return;
  if(at>=end||motion[i]<floor)continue;
  const until=center+Math.ceil(.1*fps);
  if(Math.max(motion[i-1],...motion.slice(i+1,until+1))>=motion[i]/2)return;
  for(let j=i+1;j<=until;j++){
   if(distance(data,i-1,j)<motion[i]/2||distance(data,i,j)>=motion[i]/2)return;
  }
  // An unexplained attack could be a reaction missed by the transcript.
  const from=prior+Math.floor((at-end)*100+epsilon);
  if(Math.max(...rms.slice(from,prior))>2*Math.max(.008,median(rms.slice(0,from))))return;
  return at;
 }
}
function locked(row){
 return !row||row.locked||row.manual||row.blocked||row.loopAdjusted||row.repetitionDetected||
  row.words!=null&&(!Array.isArray(row.words)||row.words.some(w=>!w||w.manual||w.locked));
}
async function refine({candidate,captions,source,signal,warnings=[],run=media.run}){
 const original={candidate,captions};
 const {start,end,narrative}=candidate,next=narrative?.nextCueStart;
 const fps=source.media?.fps,last=captions.at(-1),beat=narrative?.beats?.at(-1);
 // The caller withholds nextCueStart at chapter, manual, interruption
 // and unknown boundaries. This module never guesses a following cue.
 if(!narrative?.narrated||narrative.ending||!Number.isFinite(next)||next<end-epsilon||
    !(next<=source.media?.duration)||source.liveWindow||!source.media.audio||candidate.segments?.length||
    candidate.manual||!Number.isFinite(fps)||fps<20||fps>120||candidate.outputFps&&candidate.outputFps!==fps||
    !(start>=0&&end-start>=4&&end+.5<=source.media.duration)||
    !['turn','closing'].includes(beat?.role)||!(Math.abs(beat.end-end)<epsilon)||
    last?.timing!=='aligned'||last.chapterEnd||last.laugh||last.checkText||captions.some(locked)||
    !(Math.abs(last.end-end)<epsilon)||!/[.!?]["'’”)]?\s*$/.test(last.text))return original;
 const word=timedWords(last)?.at(-1);
 if(!word||word.checkText||word.estimated||word.end>end||word.end-word.start<.08)return original;
 const pinned=end-word.end<.01;
 if(pinned?next-end<.09:next-end>1/fps||end-word.end>.2)return original;
 signal?.throwIfAborted();
 let stop;
 try{
  const {data:audio}=await run(['-ss',String(end-prior/100),'-i',source.file,
   '-t',String((prior+following)/100),'-vn','-ac','1','-ar',String(rate),'-f','f32le','pipe:1'],
   undefined,rate*4,undefined,signal);
  signal?.throwIfAborted();
  const rms=levels(audio);
  if(!rms)return original;
  if(pinned){
   stop=release(rms,start,end,fps,next);
   if(!stop)return original;
  }
  // Use the renderer's pre-roll and frame phase, including non-frame-aligned starts.
  const center=Math.ceil(.4*fps),count=2*center;
  const base=start+(Math.round((end-start)*fps)-center)/fps;
  const args=['-vf','scale=64:36:flags=area','-an','-frames:v',String(count),
   '-fps_mode','passthrough','-pix_fmt','gray','-f','rawvideo','pipe:1'];
  clock.alignSource(args,{start:base,end:base+count/fps});
  const {data}=await run([...clock.input(source.file,base),...args],undefined,count*pixels,undefined,signal);
  signal?.throwIfAborted();
  if(data.length!==count*pixels)return original;
  const motion=media.visualFeatures(data);
  if(pinned){
   const until=Math.ceil((stop-base)*fps-epsilon);
   if(motion.slice(center-1,until+1).some(x=>x>=.08))return original;
  }else stop=shot({data,motion,center,base,fps,end,word,rms});
 }catch(error){
  signal?.throwIfAborted();
  if(error.code==='CLIPVERSE_STORAGE'||error.name==='AbortError')throw error;
  warnings.push('De laatste klank en beeldwisseling konden niet worden gecontroleerd.');
  return original;
 }
 if(!(stop>beat.start&&stop>=word.end&&stop<=next+epsilon&&stop-start>=4)||
    candidate.peak>=stop||captions.slice(0,-1).some(c=>c.end>stop)||
    narrative.beats.slice(0,-1).some(b=>b.end>stop))return original;
 const ending={reason:pinned?'release':'shot',originalEnd:end,lastWordEnd:word.end};
 const beats=[...narrative.beats.slice(0,-1),{...beat,end:stop}];
 // Preserve the actual word clock. An acoustic tail is not another subtitle.
 const adjusted=stop>end?captions:[...captions.slice(0,-1),{...last,end:stop}];
 return {candidate:{...candidate,end:stop,narrative:{...narrative,beats,ending}},captions:adjusted};
}

// In consecutive ASR rows the next speaker can appear to start on the
// exact frame a long last word was capped. Re-measure both sides together
// and require an independently audible pause before the new attack.
// A continuous exchange sometimes ends on a hard camera cut. Only extend
// to the first changed frame when both acoustic decodes, a decaying vowel,
// a trough and the new shot agree. Never fill a fixed tail or cross a cut.
async function shotRelease({start,end,fps,source,signal,run,heard,onset,energy,reply=false}){
 const peak=Math.max(...Array.from({length:7},(_,i)=>energy(end+(i-3)/100)));
 if(!Number.isFinite(peak)||peak<.03||energy(end-.01)<peak*.4||energy(end)<peak*.4||
    energy(end+.05)<peak*.3)return;
 const fresh=Math.max(...Array.from({length:9},(_,i)=>energy(onset+(i-4)/100)));
 if(!Number.isFinite(fresh)||fresh<peak*.45)return;
 const base=start+(Math.ceil((end-start)*fps-epsilon)-4)/fps;
 const count=Math.ceil((onset+.11-base)*fps);
 const args=['-vf','scale=64:36:flags=area','-an','-frames:v',String(count),
  '-fps_mode','passthrough','-pix_fmt','gray','-f','rawvideo','pipe:1'];
 clock.alignSource(args,{start:base,end:base+count/fps});
 const {data}=await run([...clock.input(source.file,base),...args],undefined,count*pixels,undefined,signal);
 signal?.throwIfAborted();
 if(data.length!==count*pixels)return;
 const motion=media.visualFeatures(data);
 const index=motion.findIndex((v,i)=>i>0&&v>=.08);
 if(index<4||motion[index]<3*median(motion.slice(1,index)))return;
 // A fast reply can run right into the first frame from the next
 // conversation. Keep one old frame in reserve for frame-rate rounding.
 const stop=base+(reply?index-1:index)/fps,frames=Math.ceil(.08*fps);
 if(stop<heard+.035||stop>end+.24||stop>onset-(reply ? .05 : .07)||index+frames>=count)return;
 for(let j=index+1;j<=index+frames;j++){
  if(distance(data,index-1,j)<motion[index]/2||distance(data,index,j)>motion[index]/2)return;
 }
 if(reply){
  // Ambient sound need not vanish. Demand five quieter blocks before
  // the cut and reject a second attack, including in the decay itself.
  if(stop<end+.09||fresh<peak*.8)return;
  for(let t=stop-.05;t<stop-epsilon;t+=.01)if(!(energy(t)<peak*.50))return;
  for(let t=end+.03;t<stop-.05;t+=.01)if(!(energy(t)<peak*1.35))return;
  return stop;
 }
 const low=Math.max(...[-.01,0,.01].map(t=>energy(stop+t)));
 if(!Number.isFinite(low)||low>=Math.min(peak,fresh)*.35)return;
 let quiet=false;
 for(let t=end+.03;t<stop;t+=.01){
  const level=energy(t);
  if(!Number.isFinite(level)||quiet&&level>peak*.4)return;
  if(level<peak*.25)quiet=true;
 }
 if(quiet)return stop;
}
// A joint alignment can put the first frame of the next word at the
// end of a clipped vowel. Locate both words independently in the same
// audio with per-word acoustic support, including a vowel in each one.
function sharedBoundary(left,right,end,scores,at){
 if(!left||!right||Math.abs(left.end-right.start)>epsilon||
    right.start-end<.18||right.start-end>.4)return;
 const {locate}=require('./alignment');
 const check=word=>{
  if(!/^[a-z]{4,}[.!?,'"]?$/i.test(word.text))return;
  const found=locate({...word,start:word.start-.09,end:word.end+.2},scores,at,true)?.[0];
  if(found&&Math.abs(found.start-word.start)<=.04+epsilon&&found.end<word.end+.2-epsilon)return found;
 };
 const a=check(left),b=check(right);
 if(!a||!b)return;
 // locate adds 180 ms of display padding after its last supported sound.
 const spoken=a.end-.18;
 if(spoken>=end+.015&&spoken<=end+.14&&b.start-spoken>=.13)return spoken;
}
async function refineTurn({candidate,captions,spoken,source,signal,warnings=[],run=media.run,
 match=require('./alignment').align}){
 const original={candidate,captions},n=candidate.narrative,beat=n?.beats?.at(-1);
 if(!Array.isArray(captions)||!captions.length)return original;
 const {start,end}=candidate,info=source.media,fps=info?.fps,last=captions.at(-1);
 const decision=!n?.sequence&&n?.beats?.some(b=>b.role==='decision');
 const reply=n?.episode==='repeat-question'&&beat?.role==='response'&&n.beats.some(b=>b.role==='turn'&&b.end<=beat.start);
 if(reply&&(candidate.keepOriginalEdit||candidate.export||candidate.revision>1||candidate.protected||candidate.locked||
    candidate.sensitive||candidate.private||candidate.privacyReview||candidate.monitorId||candidate.fastLive||
    candidate.uncertainSpeech||candidate.unresolved||source.temporary||source.private||source.privacyReview||
    captions.some(r=>locked(r)||r.sensitive||r.private||r.privacyReview||r.words?.some(w=>w.sensitive||w.private||w.privacyReview))||
    n.nextTurn!=null&&n.nextTurn!==end||![start,end,beat.start,beat.end].every(Number.isFinite)))return original;
 if(!reply&&(!(n?.sequence||decision)||!Number.isFinite(n.nextTurn)||Math.abs(n.nextTurn-end)>epsilon)||n.ending||
    candidate.manual||candidate.locks?.captions||candidate.locks?.timeline||candidate.segments?.length||
    source.liveWindow||!info?.audio||!Number.isFinite(fps)||fps<20||fps>120||
    candidate.outputFps&&candidate.outputFps!==fps||end+.6>info.duration||end-start<4||
    !reply&&beat?.role!=='closing'||Math.abs(beat.end-end)>epsilon||last?.timing!=='aligned'||
    Math.abs(last.end-end)>epsilon||last.chapterEnd||!/[.!?]$/.test(last.text)||!Array.isArray(spoken))return original;
 if(locked(last))return original;
 const left=timedWords(last),word=left?.at(-1);
 if(!word||end-word.start<(reply ? .22 : .35)||Math.abs(end-word.end)>epsilon||left.length<2||end-last.start>4)return original;
 const neighbours=spoken.filter(r=>r&&r.start<end+.6&&r.end>last.start+epsilon).sort((a,b)=>a.start-b.start);
 const [raw,next]=neighbours;
 if(!next||raw.text!==last.text||Math.abs(raw.end-end)>epsilon||Math.abs(next.start-end)>epsilon||
    next.chapterStart||raw.chapterEnd||next.end-end>3||next.end-end<.5||
    neighbours.slice(2).some(c=>c.start<next.end)||!['duration','aligned'].includes(next.timing))return original;
 const safe=r=>r.language==='en'&&r.quality>=.8&&r.quality<=1&&!r.sensitive&&!r.privacyReview&&!r.uncertainSpeech&&
  !r.private&&!r.uncertain&&!r.music&&!r.laugh&&!r.checkText&&!r.sparse&&!locked(r)&&typeof r.text==='string'&&timedWords(r)&&
  !r.words.some(w=>w.estimated||w.checkText||w.sensitive||w.private||w.privacyReview||w.blocked||w.uncertain||w.cutSound);
 if(![raw,last,next].every(safe)||next.words.length<2||next.words[0].start>end+.16||
    !/^[a-z]{3,}/i.test(next.words[0].text)||next.end+.2>info.duration)return original;
 const from=Math.max(0,last.start-.55),to=Math.min(info.duration,next.end+.55);
 try{
  signal?.throwIfAborted();
  const {data}=await run(['-ss',String(from),'-i',source.file,'-t',String(to-from),
   '-vn','-ac','1','-ar',String(rate),'-f','f32le','pipe:1'],undefined,rate*4*9,undefined,signal);
  signal?.throwIfAborted();
  const {samples}=media.audioFeatures(data);
  if(Math.abs(samples.length/rate-(to-from))>.02)return original;
  const join={language:'en',timing:'estimated',text:last.text+' '+next.text,start:last.start,end:next.end};
  let syllable;
  const [aligned]=await match([join],samples,from,signal,true,decision||reply?(_,words,scores,at,alphabet)=>{
   if(reply){syllable=sharedBoundary(words[left.length-1],words[left.length],end,scores,at);return;}
   const onset=words[left.length]?.start;
   if(alphabet&&Number.isFinite(onset))syllable=require('./repeated-phrase').lastSyllable(scores,at,alphabet,word,end,onset);
  }:undefined);
  const words=aligned?.timing==='aligned'&&timedWords(aligned),i=left.length;
  if(!words||words.length!==i+next.words.length||words.some((w,j)=>{
   const prior=j<i?left[j]:next.words[j-i];
   return w.text!==prior.text||w.checkText||w.estimated||Math.abs(w.start-prior.start)>(j<i ? .08 : .32)+epsilon;
  }))return original;
  const heard=words[i-1].end,onset=words[i].start;
  if(decision||reply){
   if(!syllable||Math.abs(heard-onset)>epsilon)return original;
   const stop=await shotRelease({start,end,fps,source,signal,run,heard:syllable,onset,energy,reply});
   if(!stop)return original;
   const ending={reason:'syllable',originalEnd:end,lastWordEnd:syllable};
   const beats=[...n.beats.slice(0,-1),{...beat,end:stop}];
   const final={...last,end:stop,words:[...left.slice(0,-1),{...word,end:stop}]};
   return {candidate:{...candidate,end:stop,checkBeforeUse:true,narrative:{...n,beats,ending,nextTurn:onset,
    warnings:[...(n.warnings||[]),'Laatste woord verlengd tot de beeldwissel. Controleer de overgang.']}},
    captions:[...captions.slice(0,-1),final]};
  }
  if(heard<end-.04||heard>end+.15||onset-heard<.2||onset-end<.19||onset-end>.48)return original;
  // Retain a smooth release, at most 280 ms. Never include a second
  // attack or authorize another sentence from the previous transcription.
  const stop=start+Math.floor((Math.min(end+.28,onset-.08)-start)*fps+epsilon)/fps;
  if(stop<heard+.06||stop<end+.08||stop>next.end)return original;
  function energy(t){
   const a=Math.round((t-from)*rate);
   let sum=0;
   for(let j=a;j<a+block;j++)sum+=samples[j]**2;
   return Math.sqrt(sum/block);
  }
  const floor=median(Array.from({length:10},(_,k)=>energy(end-.1+k/100)));
  const attack=Math.max(...Array.from({length:10},(_,k)=>energy(onset-.02+k/100)));
  if(!Number.isFinite(floor+attack)||floor<.003||attack<Math.max(.018,floor*2.7))return original;
  for(let t=end;t<stop+.02;t+=.01){
   const value=energy(t);
   if(!Number.isFinite(value)||value>floor*1.9||value>attack*.55)return original;
  }
  // Compare from the last already-visible frame. A camera move preceding
  // that frame belongs to the old cut, outside the added interval.
  const base=start+(Math.ceil((end-start)*fps-epsilon)-1)/fps,count=Math.ceil((stop-base)*fps-epsilon)+1;
  const args=['-vf','scale=64:36:flags=area','-an','-frames:v',String(count),
   '-fps_mode','passthrough','-pix_fmt','gray','-f','rawvideo','pipe:1'];
  clock.alignSource(args,{start:base,end:base+count/fps});
  const video=await run([...clock.input(source.file,base),...args],undefined,count*pixels,undefined,signal);
  signal?.throwIfAborted();
  if(video.data.length!==count*pixels||media.visualFeatures(video.data).some(v=>v>=.08))return original;
  const ending={reason:'speaker',originalEnd:end,lastWordEnd:word.end};
  const beats=[...n.beats.slice(0,-1),{...beat,end:stop}];
  return {candidate:{...candidate,end:stop,checkBeforeUse:true,narrative:{...n,beats,ending,nextTurn:onset,
   warnings:[...(n.warnings||[]),'De laatste klank loopt door. Luister of de volgende spreker buiten de clip blijft.']}},captions};
 }catch(error){
  signal?.throwIfAborted();
  if(error.code==='CLIPVERSE_STORAGE'||error.name==='AbortError')throw error;
  warnings.push('De overgang naar de volgende stem kon niet worden gecontroleerd.');
  return original;
 }
}
module.exports={refine,refineTurn};
