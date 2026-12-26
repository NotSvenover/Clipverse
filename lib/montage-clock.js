'use strict';
// An interleaved concat takes the longer track at every boundary. With
// sub-frame edits that silently pushes the audio behind the editor clock.
// Round cumulative video boundaries, concatenate audio independently in
// samples and keep both on the same timeline regardless of cut order.
const hz=48000;
function plan(parts,rate){
 const fps=Number.isFinite(rate)&&rate>=25&&rate<=120?rate:30;
 let sum=0,frames=0,samples=0;
 const cuts=parts.map(part=>{
  sum+=part.end-part.start;
  const stop=Math.round(sum*fps),until=Math.round(sum*hz);
  const cut={frames:stop-frames,samples:until-samples};
  if(!(cut.frames>0&&cut.samples>0))throw Error('Kies minstens één beeld per fragment.');
  frames=stop;
  samples=until;
  return cut;
 });
 return {cuts,fps,seconds:sum};
}
function graph(parts,media,speed){
 const {cuts,fps,seconds}=plan(parts,media.fps);
 const streams=[];
 for(const [i,cut] of cuts.entries()){
  streams.push('['+i+':V:0]fps=fps='+fps+':start_time=0,tpad=stop_mode=clone:stop=2,trim=end_frame='+cut.frames+',setpts=PTS-STARTPTS[v'+i+']');
  if(media.audio)streams.push('['+i+':a:0]aresample='+hz+':first_pts=0,apad=whole_len='+cut.samples+',atrim=end_sample='+cut.samples+',asetpts=N/SR/TB[a'+i+']');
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
module.exports={plan,graph};
