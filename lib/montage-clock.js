'use strict';
// An interleaved concat takes the longer track at every boundary. With
// sub-frame edits that silently pushes the audio behind the editor clock.
// Round cumulative video boundaries, concatenate audio independently in
// samples and keep both on the same timeline regardless of cut order.
const hz=48000;
// Keep the frame displayed at the cut, even when its PTS precedes the cut
// by a long VFR hold. Let the filters discard pre-roll from the keyframe.
function input(file,start){
 return ['-ss',String(start),...(start>0?['-noaccurate_seek']:[]),'-i',file];
}
function videoClock(fps,end){
 // Like a video element, hold the last picture when audio outlasts it.
 // Pad before dropping pre-roll so a cut entirely in that tail still has
 // a picture. The following trim limits output to the chosen interval.
 const hold='tpad=stop_mode=clone:stop_duration='+Math.ceil(end);
 return fps?hold+',fps=fps='+fps+':start_time=0:round=up:eof_action=pass':hold;
}
// Retain the source clock across missing audio packets, including gaps
// shorter than FFmpeg's default 100 ms compensation threshold.
const audioClock='atrim=start=0,aresample='+hz+':first_pts=0:async=1:min_hard_comp=0.01';
function alignSource(args,clip){
 const fps=clip.start>0?(require('./finishing').options(clip).outputFps||'source_fps'):null;
 const video=videoClock(fps,clip.end)+',trim=duration='+(clip.end-clip.start)+',';
 args[1]=args[0]==='-vf'?video+args[1]:args[1].replace('[0:V:0]','[0:V:0]'+video);
 // Align the main audio before effects, offsets or a mix reset its PTS.
 const af=args.indexOf('-af');
 if(af>=0)args[af+1]=audioClock+','+args[af+1];
 else args[1]=args[1].replace('[0:a:0]','[0:a:0]'+audioClock+',');
}
function plan(parts,rate){
 // Keep cinema frames on their native clock through the intermediate file.
 // A legal 40 ms insert can round to zero below 25 fps. In that case retain
 // the original 30 fps clock for the entire edit, including adjacent cuts.
 const fps=Number.isFinite(rate)&&rate>=23.976&&rate<=120?rate:30;
 let sum=0,frames=0,samples=0;
 const cuts=[];
 for(const part of parts){
  sum+=part.end-part.start;
  const stop=Math.round(sum*fps),until=Math.round(sum*hz);
  const cut={frames:stop-frames,samples:until-samples};
  if(cut.frames===0&&fps<25)return plan(parts,30);
  if(!(cut.frames>0&&cut.samples>0))throw Error('Kies minstens één beeld per fragment.');
  frames=stop;
  samples=until;
  cuts.push(cut);
 }
 return {cuts,fps,seconds:sum};
}
// Ease only jumps in source time. Keep both sides of each join on their
// original samples so the captions, video and subsequent cuts stay in sync.
function cutRamps(parts,i,samples){
 const last=samples-1;
 // At most 2 ms per side, leaving at least half of a short fragment intact.
 const span=Math.min(Math.round(hz*.002),Math.floor(last/4));
 if(!span)return '';
 const jump=(a,b)=>Math.round(a.end*hz)!==Math.round(b.start*hz);
 const attack=i>0&&jump(parts[i-1],parts[i]);
 const release=i+1<parts.length&&jump(parts[i],parts[i+1]);
 return (attack?',afade=t=in:ss=0:ns='+span+':curve=hsin':'')+
  (release?',afade=t=out:ss='+(last-span)+':ns='+span+':curve=hsin':'');
}
function graph(parts,media,speed){
 const {cuts,fps,seconds}=plan(parts,media.fps);
 const streams=[];
 for(const [i,cut] of cuts.entries()){
  streams.push('['+i+':V:0]'+videoClock(fps,parts[i].end)+',trim=end_frame='+cut.frames+',setpts=PTS-STARTPTS[v'+i+']');
  if(media.audio)streams.push('['+i+':a:0]'+audioClock+',apad=whole_len='+cut.samples+',atrim=end_sample='+cut.samples+
   ',asetpts=N/SR/TB'+cutRamps(parts,i,cut.samples)+'[a'+i+']');
 }
 const pins=tag=>cuts.map((_,i)=>'['+tag+i+']').join('');
 const deliveryFrames=Math.max(1,Math.round(seconds*fps/speed));
 const rate=speed===1?'':',fps=fps='+fps+':start_time=0,tpad=stop_mode=clone:stop=2,trim=end_frame='+deliveryFrames;
 streams.push(pins('v')+'concat=n='+cuts.length+':v=1:a=0,settb=AVTB,setpts=N/('+fps+'*TB*'+speed+')'+rate+'[v]');
 if(media.audio){
  const count=Math.round(seconds*hz/speed);
  const tempo=speed===1?'':',atempo='+speed+',apad=whole_len='+count+',atrim=end_sample='+count;
  streams.push(pins('a')+'concat=n='+cuts.length+':v=0:a=1'+tempo+',asetpts=N/SR/TB[a]');
 }
 return {filter:streams.join(';'),fps};
}
module.exports={plan,graph,input,alignSource};
