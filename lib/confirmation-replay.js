'use strict';
const {replay,unsafe}=require('./source-evidence');
const {position}=require('../public/cut-order');
const {options}=require('./layers');
const {limits,inputCount}=require('../public/layers');
const even=n=>2*Math.round(n/2);

// Show only the original question from a centered confirmation dialog.
// Never synthesize UI or include the account, comment, or neighbouring text.
function locate(lines,pixels,media,width,height,noun){
 const rows=lines.filter(r=>r.words.length).sort((a,b)=>a.words[0].y-b.words[0].y);
 if(!rows.length||rows.length>6)return;
 let match;
 for(let i=1;i<=Math.min(4,rows.length);i++){
  const words=rows.slice(0,i).flatMap(r=>r.words);
  if(words.map(w=>w.text).join(' ').toLowerCase()==='are you sure you want to delete this '+noun+'?'){
   match=words;break;
  }
 }
 if(!match||!rows.some(r=>r.words.length===1&&/^cancel$/i.test(r.words[0].text)))return;
 const l=Math.min(...match.map(w=>w.x)),r=Math.max(...match.map(w=>w.x+w.w));
 const t=Math.min(...match.map(w=>w.y)),b=Math.max(...match.map(w=>w.y+w.h));
 if(Math.abs(l+r-width)>.08*width||r-l<.46*width||b-t<.105*height||b-t>.35*height||
    match.some(w=>w.h<7||w.h>.11*height))return;
 const left=even(l-width*.04),right=even(r+width*.04),top=even(t-height*.035),bottom=even(b+height*.035);
 if(left<0||top<0||right>width||bottom>height||(right-left)/(bottom-top)<2.4||
   rows.some(row=>row.words.some(w=>!match.includes(w)&&w.y<bottom&&w.y+w.h>top)))return;
 // A similarly worded caption on moving footage is not a dialog.
 let dark=0,light=0;
 for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
  const i=(y*width+x)*3;
  if(Math.max(pixels[i],pixels[i+1],pixels[i+2])<84)dark++;
  if(Math.min(pixels[i],pixels[i+1],pixels[i+2])>170)light++;
 }
 const count=(right-left)*(bottom-top);
 if(dark/count<.68||light/count<.03)return;
 return {sourceWidth:media.width,sourceHeight:media.height,left,top,width:right-left,height:bottom-top};
}
async function add(clip,source,{blocked,signal},scan=require('./screen-words')){
 if(clip.storyEdit?.kind!=='retracted-post'||clip.storyEdit.visual!=='panels'||!replay(clip,source)||
    !blocked||clip.reducedMotion||clip.frameLayers?.camera?.h!==1140||clip.layers?.length>=limits.layers||
    inputCount(clip.layers||[])>=limits.inputs||!clip.segments?.length||clip.captions?.some(q=>unsafe(q)||q.words?.some(w=>unsafe(w))))return;
 const line=clip.captions?.find(q=>/\bdeleting (?:a|the|one|that) (comment|reply)[.!]?$/i.test(q.text));
 const word=line?.words?.find(w=>/^deleting$/i.test(w.text));
 if(!word||word.estimated||word.checkText||line.checkText)return;
 const noun=/comment[.!]?$/i.test(line.text)?'comment':'reply';
 const pos=position(clip.segments,word.start);
 if(!pos.inCut||pos.index===0||pos.index===clip.segments.length-1)return;
 const part=clip.segments[pos.index];
 const start=Math.max(line.start-.15,part.start),end=Math.min(line.end+.3,part.end,start+2.5);
 if(!(end-start>=1.35&&end>=word.end&&start<=word.start))return;
 const from=clip.start-6;
 if(from<0||blocked({start:from,end:clip.start})||blocked(part))return;
 const width=even(source.media.width*.225),height=even(source.media.height*.362);
 const left=even((source.media.width-width)/2),top=even((source.media.height-height)/2);
 const times=Array.from({length:11},(_,i)=>Math.round((clip.start-1-i*.5)*1000)/1000);
 const hit=await scan(source,times,{width,height,top,left},signal,(lines,pixels)=>locate(lines,pixels,source.media,width,height,noun));
 signal?.throwIfAborted();
 if(!hit||!times.includes(hit.seek))return;
 const item={id:'proof-dialog',kind:'replay',editorial_reason:'source_confirmation',freeze:true,
  at:position(clip.segments,start).elapsed,duration:end-start,x:.5,y:.76,size:.55,
  mute:true,volume:0,fadeIn:.09,fadeOut:.12,seek:hit.seek,crop:hit.crop};
 clip.layers=options({layers:[...clip.layers||[],item]}).layers;
 return true;
}
module.exports={add,locate};
