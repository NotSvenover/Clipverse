'use strict';
const {visible,context,closing}=require('./archive-story');
const {presetSettings}=require('./short-presets');
const {validatedLayers,studioOptions}=require('./editor');
const framing=require('../public/framing');
const round=t=>Math.round(t*600)/600;
const even=n=>2*Math.round(n/2);
async function sound(s,start,end,signal){const n=end-start;
 const {data}=await require('./media').run(['-v','error','-ss',String(start),'-i',s.file,'-vn','-t',n.toFixed(5),'-ac','1','-ar','16000','-f','s16le','-'],undefined,Math.ceil(n*16000+8)*2,undefined,signal);
 if(data.length<(n-.08)*32000)return;
 let peak=0,sum=0;
 for(let i=0;i<data.length;i+=2){const a=Math.abs(data.readInt16LE(i))/32768;peak=Math.max(a,peak);sum+=a*a}
 return {level:Math.sqrt(sum/(data.length/2)),peak};
}

async function focus(source,start,end,signal,part){
 let samples;
 await require('./faces').track(source.file,source.media,start,end,signal,true,3,true,undefined,q=>{samples=q});
 if(!samples?.length)return;
 const faces=[];
 for(const sample of samples){
  const [a,b]=sample.faces.filter(p=>p.score>.65&&p.h>=.075).sort((a,b)=>b.h-a.h);
  if(a&&(!b||a.h>b.h*(part==='question'?1.09:1.3)))faces.push(a.x);
 }
 if(faces.length<samples.length*.65)return;
 faces.sort((a,b)=>a-b);
 if(part==='reaction'&&faces.length>7){
  // Ignore brief faces crossing the frame during a camera pan.
  const center=faces[faces.length>>1];
  if(center>.2&&center<.8&&faces.filter(x=>Math.abs(center-x)<.12).length>=faces.length*.7)return center;
 }
 if(faces[0]<.16||faces.at(-1)>.84||faces.at(-1)-faces[0]>.2)return;
 return faces[faces.length>>1];
}

// Inserts play over the original track. Only use a measured silent, safe
// lead-in on its timeline, never mix the original dialogue under a quote.
async function quiet(w,before,length,signal){
 for(const gap of [2,8,16,24,32]){
  const end=round(before-gap),start=round(end-length);
  if(!visible(w,start,end)||w.rows.some(q=>q.start<end&&q.end>start))continue;
  const a=await sound(w.source,start,end,signal);
  if(a&&a.level<.0005&&a.peak<.01)return {start,end};
 }
}
function caption(words,shift=0){
 const timed=words.map(w=>({...w,start:round(w.start+shift),end:round(w.end+shift)}));
 // Keep a contrast and its subject together. Preserve actual word times.
 for(let i=2;i<timed.length-1;i++){
  if(/^(but|and|because|when|then)$/i.test(timed[i].text)||
     /^(the|this)$/i.test(timed[i].text)&&/^(timer|clock)$/i.test(timed[i+1].text))timed[i].breakBefore=true;
 }
 return {text:words.map(w=>w.text).join(' '),start:timed[0].start,end:timed.at(-1).end,words:timed,timing:'aligned',language:'en'};
}
async function measurePart(part,signal){
 const {w,start,end,id}=part;
 if(!visible(w,start,end,true))return;
 const x=await focus(w.source,start,end,signal,id);
 if(x==null)return;
 const audio=await sound(w.source,start,end,signal);
 if(!(audio?.level>.004))return;
 return {...part,x,audio,duration:round(end-start)};
}
function insert(id,source,seek,at,duration,x,volume){
 const {width:sourceWidth,height:sourceHeight}=source.media,width=even(sourceHeight*9/16);
 return {id,kind:'insert',assetId:source.id,at,duration,seek,x:.5,y:.5,size:1,
  crop:{sourceWidth,sourceHeight,left:even(sourceWidth*x-width/2),top:0,width,height:sourceHeight},
  mute:false,volume,editorial_reason:'archive_dialogue',cleared:true,credit:source.attributionUrl||source.creator};
}
function label(p,hasQuestion){
 const title=p.event.a.title||'',name=({stableronaldo:'Ron',jasontheween:'Jason',kaicenat:'Kai'})[p.event.a.login]||p.event.source.creator;
 const hours=title.match(/\b(\d+) hours?\b/i)?.[1];
 if(+hours>=p.story.hour&&/\bwhite room\b/i.test(title)&&/\bwhite room\b/i.test(p.camera.a.title||'')){
  return hasQuestion?name+' left the white room':name+'’s '+hours+'h challenge';
 }
 return name+' at hour '+p.story.hour;
}
function framingFor(segments,x,line){
 const layout='blur',camera=framing.initialLayers({layout,wideBackdrop:'ink'},16/9).camera;
 function frame(zoom){
  const sw=81/256/zoom,sh=1/zoom;
  return framing.layer({x:0,y:0,w:1080,h:1920,sx:x-sw/2,sw,sy:.36*(1-sh),sh,fit:false});
 }
 const [base,tick,reply]=segments;
 const beat=line.words.find(w=>/^(but|then|until|except)$/i.test(w.text)&&w.start>reply.start+1&&w.start<reply.end-1);
 const shots=[{...base,gameplay:frame(1)},{...tick,gameplay:frame(1)},
  {...reply,end:beat?.start??reply.end,gameplay:frame(1.13)}];
 if(beat)shots.push({start:beat.start,end:reply.end,gameplay:frame(1.24)});
 return validatedLayers({layout,origin:layout,background:'black',camera,gameplay:frame(1),shots});
}
async function compose(p,signal,store){
 const {base,story,camera,event,line}=p;
 const first=story.lead.start,lead=round(story.lead.end-first+.08),seek=round(p.seek-.085);
 const length=round(story.end-story.start+.025),intro=round(lead+length);
 const reply={start:line.start,end:round(line.end+.18)};
 if(!visible(base,first,first+lead)||!visible(camera,seek,seek+length)||!visible(event,reply.start,reply.end))return;
 const timer=await require('./archive-timer').find(event.source,reply.start-11,reply.end,story.hour,signal);
 if(!timer||timer.time>reply.start-1||timer.time<reply.start-10)return;
 const tick={start:round(timer.time-.84),end:round(timer.time+.74)};
 if(!visible(event,tick.start,tick.end)||event.rows.some(q=>q.start<tick.end&&q.end>tick.start))return;
 let opening=[];
 for(const part of context(p)||[]){
  const measured=await measurePart(part,signal);
  if(!measured){opening=[];break;}
  opening.push(measured);
 }
 let prefix=round(opening.reduce((n,r)=>n+r.duration,0));
 let bed=await quiet(event,tick.start,round(intro+prefix),signal);
 if(!bed&&prefix){opening=[];prefix=0;bed=await quiet(event,tick.start,intro,signal);}
 if(!bed)return;
 const x=await focus(event.source,reply.start,reply.end,signal);
 if(x==null)return;
 const x1=await focus(base.source,first,first+lead,signal);
 const x2=await focus(camera.source,seek,seek+length,signal);
 if(x1==null||x2==null)return;
 const voice=await sound(event.source,reply.start,reply.end,signal);
 const setup=await sound(base.source,first,first+lead,signal);
 const quote=await sound(camera.source,seek,seek+length,signal);
 if(![voice,setup,quote].every(a=>a?.level>.004))return;
 const ratio=a=>Math.min(1,1.15*voice.level/a.level);
 const segments=[bed,tick,reply],frameLayers=framingFor(segments,x,line);
 if(!frameLayers)return;
 const text=label(p,prefix>0);
 const layers=[insert('setup',base.source,first,prefix,lead,x1,ratio(setup)),
  insert('quote',camera.source,seek,round(prefix+lead),length,x2,ratio(quote)),
  {id:'context',kind:'text',at:0,duration:Math.min(2.6,opening[0]?.duration??lead),text,headline:true,claughAccent:true,
   keepClear:true,alignImageEdge:false,motion:'smooth',tint:'FE7C6A',x:.5,y:.135,size:.94,editorial_reason:'missing_source_context'}];
 const captions=[];
 function addPart(part,at,sourceStart){
  const {w,id,start,duration,x,audio,rows}=part;
  layers.push(insert(id,w.source,start,at,duration,x,ratio(audio)));
  for(const row of rows)captions.push(caption(row.words,sourceStart-start));
 }
 let at=0;
 for(const part of opening){
  addPart(part,at,bed.start+at);
  at=round(at+part.duration);
 }
 captions.push(caption(story.lead.words,bed.start+prefix-first),
  {...caption(story.spoken,bed.start+prefix+lead-seek+p.seek-story.start),wordsPerGroup:5},caption(line.words));
 at=round(prefix+intro);
 for(const part of [tick,reply]){
  const {width:sourceWidth,height:sourceHeight}=event.source.media;
  layers.push({id:'clock-'+layers.length,kind:'replay',at,duration:round(part.end-part.start),seek:part.start,
   x:.5,y:.126,size:.46,crop:{sourceWidth,sourceHeight,...timer.crop},mute:true,volume:0});
  at=round(at+part.end-part.start);
 }
 const impact=require('./challenge-rewind').sounds(store).impact;
 if(impact)layers.push({...impact,id:'clock-hit',kind:'sound',at:round(prefix+intro+timer.time-tick.start),
  duration:Math.min(impact.duration,.78),volume:Math.min(.075,voice.level*1.2),mute:false,fadeOut:.1,duck:false,cleared:true});
 const tail=closing(p);
 if(tail){
  const end=round(reply.end+tail.end-tail.start);
  if(visible(event,reply.end,end)&&!event.rows.some(q=>q.start<end&&q.end>reply.end)){
   const room=await sound(event.source,reply.end,end,signal);
   const part=room?.level<.0005&&room.peak<.01&&await measurePart(tail,signal);
   if(part){
    addPart(part,at,reply.end);
    reply.end=end;
   }
  }
 }
 const config={...presetSettings('viral-streamer'),layers,captionBottom:525,captionSize:96,outputFps:60,outputSize:1080};
 return {...config,...studioOptions(config,{}),sourceId:event.source.id,segments,frameLayers,start:bed.start,end:reply.end,
  captions,preset:'viral-streamer',safeZone:'tiktok',layout:'blur',titleMode:'off',hookEnabled:false,hook:'',
  title:text,score:null,explanation:'De herinnering naast de oorspronkelijke uitspraak met de echte klok.',
  storyEdit:{kind:'archive-timer',key:p.key,from:[base.source.id,camera.source.id,event.source.id],hour:story.hour,
   tick:timer.time,reply:line.start},warnings:[],review:'pending',revision:1,autoGenerated:true};
}
module.exports={compose};
