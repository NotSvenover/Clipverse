'use strict';
// OCR is a locator only. A replay layer shows the original pixels, never the OCR string.
const path=require('node:path');
const fs=require('node:fs/promises');
const {promisify}=require('node:util');
const exec=promisify(require('node:child_process').execFile);
const {options}=require('./layers');
const {limits,inputCount}=require('../public/layers');

const unsafe=(q,aligned=false)=>!q||q.private||q.sensitive||q.privacyReview||q.blocked||q.trashedAt||
 (q.manual&&!aligned)||q.locked||q.protected||q.unresolved||q.uncertainSpeech||Object.values(q.locks||{}).some(Boolean);
const clean=s=>String(s||'').toLowerCase().replace(/[^a-z0-9 ]/g,'').trim().replace(/\s+/g,' ');
const aliases=new Map([['jinxie','jynxzi'],['jynxi','jynxzi'],['lamin','lamine']]);
const canonical=name=>aliases.get(name)??name;
function claim(text){
 const quote=/^(?:(?:someone|somebody|this guy|a viewer)(?: in chat)? (?:just )?(?:typed|wrote|sent)|chat (?:says|said)) ([a-z]{2,18}(?: [a-z]{2,18}){1,4})$/.exec(clean(text));
 if(quote&&!/\b(?:phone|number|address|password|email|code|account|dm|kill|die)\b/.test(quote[1]))return ['quote',quote[1]];
 const m=/^(?:(?:no way|wait|(?:like )?do you guys think im gonna fall for) )?([a-z0-9]{3,22})(?: [a-z]{3,15})? (?:did not |just )?(reposted|reposting|repost|followed|donated|subscribed|shared)(?: it)?$/.exec(clean(text));
 if(!m||/^(?:you|they|bro|chat|someone|she|who|nobody|everyone|not|that|just|never|why|how|youre)$/.test(m[1]))return;
 return [canonical(m[1]),m[2].startsWith('repost')?'reposted':m[2]];
}
function cues(clip){
 const out=[];
 let elapsed=0;
 for(const part of clip.segments||[clip]){
  if(unsafe(part)||!Number.isFinite(part.start)||!Number.isFinite(part.end)||part.end<=part.start)return [];
  for(const q of clip.captions||[]){
   // Name corrections can flag aligned transcript cues as manual. They
   // may locate pixels, but never override a locked or hand-timed edit.
   if(q.start<part.start||q.end>part.end||!Number.isFinite(q.start)||!(q.end>q.start)||
      unsafe(q,q.timing==='aligned')||q.timing==='manual'||q.words?.some(w=>unsafe(w)))continue;
   const target=claim(q.text);
   if(!target||out.some(c=>c.target.join(' ')===target.join(' ')))continue;
   const at=elapsed+q.start-part.start, duration=Math.min(3.4,q.end-q.start+.32,part.end-q.start);
   if(duration<1||at+duration>360||out.length&&at<out.at(-1).at+out.at(-1).duration)continue;
   out.push({target,at,duration,start:q.start,end:Math.min(part.end,q.end+.5),from:part.start});
   if(out.length>=limits.inputs)return out;
  }
  elapsed+=part.end-part.start;
 }
 return out;
}
function matches(words,[name,verb]){
 // A coloured handle must precede the claim. Only allow the observed chat
 // shorthand and a narrow spelling variant, never negation or further claims.
 const colon=words.findIndex(w=>/^[a-z0-9_-]{2,28}:$/i.test(w.text));
 if(colon<0||colon>2||words[colon].x>250||words.slice(0,colon).some(w=>w.text.length>3))return;
 const msg=words.slice(colon+1);
 if(name==='quote'){
  if(msg.map(w=>w.text.toLowerCase().replace(/[!?.]+$/,'')).join(' ')===verb)return {handle:words[colon],msg};
  return;
 }
 if(msg.length<2||msg.length>3||msg[2]&&!/^(omg|lol|lmao)[!?]*$/i.test(msg[2].text))return;
 const first=msg[0].text.toLowerCase(),action=msg[1].text.toLowerCase().replace(/!+$/,'');
 if(canonical(first)!==name)return;
 if(action!==verb&&!(verb==='reposted'&&/^(repostt?|reporsted)$/.test(action)))return;
 return {handle:words[colon],msg};
}
const evenDown=v=>Math.floor(v/2)*2,evenUp=v=>Math.ceil(v/2)*2;
function locate(blocks,target,media,raw,width,height){
 // Windows may split the username and white message into separate columns.
 // Rejoin only neighbours on one baseline. Leave other UI elements separate.
 const lines=[];
 for(const w of blocks.flatMap(b=>b.words).sort((a,b)=>a.x-b.x)){
  const adjacent=lines.find(l=>{
   const last=l.words.at(-1),gap=w.x-last.x-last.w;
   return Math.abs(l.words[0].y-w.y)<=5&&gap>=-2&&gap<=18;
  });
  if(adjacent)adjacent.words.push(w);
  else lines.push({words:[w]});
 }
 for(const {words} of lines){
  const found=matches(words,target);
  if(!found)continue;
  const {handle,msg}=found;
  const x=handle.x,y=handle.y;
  if(words.some((w,i)=>w.h<7||w.h>36||Math.abs(w.y-y)>10||i&&w.x-words[i-1].x-words[i-1].w>24))continue;
  const top=evenDown(Math.min(...msg.map(w=>w.y),y)-3);
  const bottom=evenUp(Math.max(...msg.map(w=>w.y+w.h),y+handle.h)+3);
  const right=evenUp(msg.at(-1).x+msg.at(-1).w+6);
  if(top<0||bottom>height||right>=width-8||right<130||bottom-top>40)continue;
  // Reject mixed rows, browser labels, and images without a coloured
  // handle and a light message on a dark background.
  if(lines.some(l=>l.words!==words&&l.words.some(w=>w.x<right&&w.y+w.h/2>=top&&w.y+w.h/2<bottom)))continue;
  let colour=0,light=0,dark=0,edge=0;
  for(let j=top;j<bottom;j++)for(let i=0;i<right;i++){
   const k=(j*width+i)*3,r=raw[k],g=raw[k+1],b=raw[k+2];
   const lo=Math.min(r,g,b),hi=Math.max(r,g,b);
   if(i>=x&&i<x+handle.w&&hi-lo>65&&hi>110)colour++;
   if(i>=msg[0].x&&lo>175)light++;
   if(hi<95)dark++;
   if(i>=right-2&&hi>150)edge++;
  }
  if(colour<18||light<50||edge>3||dark<right*(bottom-top)*.48)continue;
  return {sourceWidth:media.width,sourceHeight:media.height,left:0,top,width:right,height:bottom-top};
 }
}
async function scan(source,cue,signal){
 const media=require('./media'),sharp=require('sharp');
 const {width:w,height:h}=source.media;
 const width=evenDown(Math.min(1030,w*.35)),height=evenDown(Math.min(400,h*.22));
 const rightStart=evenDown(w-width);
 const filename=path.join(media.scratchDirectory(),require('node:crypto').randomUUID()+'.png');
 const cmd=await fs.readFile(path.join(__dirname,'chat-ocr.ps1'),'utf8');
 const powershell=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 const offsets=[.25,1.01,1.7,-.45,-1.7,-2.23,2.55,3.79].filter(dt=>cue.start+dt>=cue.from&&cue.start+dt<cue.end);
 if(!offsets.length)return;
 const step=height+24,stride=width+32;
 const frames=[];
 try{
  // Decode the short window once. Select the first frame at each timestamp
  // and discard the batch if a gap prevented a one-to-one mapping.
  const seeks=offsets.map(dt=>Math.round((cue.start+dt)*1000)/1000);
  const sorted=[...seeks].sort((a,b)=>a-b),first=sorted[0];
  const select=sorted.map(t=>{
   const at=(t-first).toFixed(3);
   return 'gte(t,'+at+')*(isnan(prev_t)+lt(prev_t,'+at+'))';
  }).join('+');
  const bytes=w*height*3;
  const {data:batch}=await media.run(['-v','error','-ss',String(first),'-t',String(sorted.at(-1)-first+.25),
   '-i',source.file,'-an','-frames:v',String(sorted.length),'-vf',"select='"+select+"',crop="+w+':'+height+':0:0',
   '-fps_mode','passthrough','-pix_fmt','rgb24','-f','rawvideo','-'],undefined,bytes*sorted.length,undefined,signal);
  if(batch.length!==bytes*sorted.length)return;
  for(const seek of seeks){
   const pos=sorted.indexOf(seek)*bytes,data=batch.subarray(pos,pos+bytes);
   for(const left of [0,rightStart]){
    const region=Buffer.alloc(width*height*3);
    for(let y=0;y<height;y++)data.copy(region,y*width*3,(y*w+left)*3,(y*w+left+width)*3);
    frames.push({seek,left,data:region});
   }
  }
  if(!frames.length)return;
  await sharp({create:{width:stride+width,height:frames.length/2*step,channels:3,background:'black'}})
   .composite(frames.map(({data},i)=>({input:data,raw:{width,height,channels:3},left:i%2*stride,top:step*Math.floor(i/2)})))
   .removeAlpha().png().toFile(filename);
  const {stdout}=await exec(powershell,['-NoProfile','-NonInteractive','-Command',cmd],{
   windowsHide:true,signal,timeout:8500,maxBuffer:256*1024,env:{...process.env,CLIPVERSE_CHAT_FRAME:filename}});
  const lines=JSON.parse(stdout.replace(/^\uFEFF/,''));
  for(const [i,{seek,data,left}] of frames.entries()){
   const local=lines.map(l=>({words:l.words.map(w=>({...w,x:w.x-i%2*stride,y:w.y-step*Math.floor(i/2)}))
    .filter(w=>w.x>=0&&w.x+w.w<=width&&w.y>=0&&w.y+w.h<=height)}));
   const crop=locate(local,cue.target,source.media,data,width,height);
   if(crop)return {seek,crop:{...crop,left}};
  }
 }finally{await fs.rm(filename,{force:true});}
}
async function add(clip,source,signal,find=scan){
 if(unsafe(clip)||unsafe(source)||!clip.autoGenerated||clip.export||source.id!==clip.sourceId||
    !source.file||source.temporary||source.retained||clip.liveWindow||clip.monitorId||clip.fastLive||
    !['Twitch','YouTube'].includes(source.platform)||!['video','replay'].includes(source.liveStatus)||
    !(source.media?.width>=1280&&source.media.height>=720)||clip.hookEnabled||clip.speed&&clip.speed!==1||
    clip.cutaway||clip.keepOriginalEdit||clip.layers?.some(l=>l.kind!=='sound')||
    !['chat-claim','chat-response'].includes(clip.storyEdit?.kind)&&
    !clip.captions?.some(q=>/\b(?:chat|lying to me|lied to me|trolling me|tricked me|repost(?:ed|ing)?|typed|wrote)\b/i.test(q.text)))return 0;
 const layers=[...clip.layers||[]];
 for(const c of cues(clip)){
  if(layers.length>=limits.layers||inputCount(layers)>=limits.inputs)break;
  signal?.throwIfAborted();
  const hit=await find(source,c,signal);
  signal?.throwIfAborted();
  if(!hit||!(hit.seek>=c.from&&hit.seek<c.end&&hit.seek+.12<source.media.duration))continue;
  layers.push({id:'chat-'+layers.length,kind:'replay',editorial_reason:'source_chat',freeze:true,
   at:c.at,duration:c.duration,x:.5,y:.154,size:.76,mute:true,volume:0,fadeIn:.075,fadeOut:.10,
   seek:hit.seek,crop:hit.crop});
 }
 const added=layers.length-(clip.layers?.length||0);
 if(added)clip.layers=options({layers}).layers;
 return added;
}
module.exports={add,cues,scan,matches,locate};
