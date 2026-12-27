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
 return row.manual||row.blocked||row.loopAdjusted||row.repetitionDetected||row.words?.some(w=>w.manual);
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
module.exports={refine};
