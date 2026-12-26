'use strict';
const {safeZone}=require('./short-captions');
const round=n=>Math.round(n*1e5)/1e5;
const clamp=(t,max)=>Math.max(0,Math.min(max,t));
const small=0.00001;
const check=(condition,message)=>{if(!condition)throw Error(message);};

// The review proxy only contains the selected source plus a little room on both sides.
// A long VOD must never be copied because a user requested a three-second phone check.
function plan(clip,media,duration){
 const parts=clip.segments??[clip];
 const speed=clip.speed??1;
 check(Number.isFinite(duration)&&duration>0&&Number.isFinite(speed)&&speed>=0.1&&speed<=100&&
  Array.isArray(parts)&&parts.length&&parts.length<=500,'Deze tijdlijn kan niet worden gecontroleerd.');
 let cursor=0;
 const edits=parts.map(({start,end})=>{
  check(Number.isFinite(start)&&Number.isFinite(end)&&start>=0&&end>start&&end<=duration+.06,'Een knip ligt buiten de bron.');
  const at=round(cursor);
  cursor+=(end-start)/speed;
  return {start,end,at};
 });
 const a=Math.max(0,Math.min(...edits.map(s=>s.start))-3);
 const b=Math.min(duration,Math.max(...edits.map(s=>s.end))+3);
 const actual=media.duration;
 check(Number.isFinite(actual)&&actual>0,'De controleversie heeft geen leesbare duur.');
 const aligned=Math.abs(actual-cursor)<=Math.max(.15,2/(media.fps||24));
 const compare=aligned&&b-a<=180.01;
 const message=!aligned?'De lengte wijkt af van de kniplijst. Controleer het begin en einde op beeld.':
  !compare?'De bronstukken liggen meer dan drie minuten uit elkaar. Je krijgt de bewerkte versie zonder bronkopie.':'';
 const sourceLength=round(b-a);
 // Compute coverage in SOURCE order, even after reordering or repeating a take in the editor.
 const kept=[];
 for(const s of [...edits].sort((x,y)=>x.start-y.start)){
  const start=round(s.start-a),end=round(Math.min(b,s.end)-a),last=kept.at(-1);
  if(last&&start<=last.end+small)last.end=Math.max(last.end,end);
  else kept.push({start,end});
 }
 let pos=0;
 const dropped=[];
 for(const part of [...kept,{start:sourceLength,end:sourceLength}]){
  if(part.start-pos>small)dropped.push({start:pos,end:part.start,reason:'Buiten de montage'});
  pos=part.end;
 }
 const edl={source_duration:sourceLength,edited_duration:actual,keep_ranges:kept,delete_ranges:dropped,
  removed:round(dropped.reduce((n,r)=>n+r.end-r.start,0)),source_offset:round(a),speed,sequence:edits};
 return {edits,edl,seconds:actual,speed,compare,aligned,message};
}
function sourceAt(plan,time){
 if(!plan.aligned)return null;
 const s=plan.edits.findLast(x=>x.at<=time)??plan.edits[0];
 return round(Math.max(s.start,Math.min(s.end,s.start+(time-s.at)*plan.speed)));
}
const labels={cut:'Knip',scene:'Beeldwissel',pause:'Stilte',end:'Einde terugkijken'};
function mark(plan,input){
 const list=[];
 const put=(kind,t,end)=>{
  if(!Number.isFinite(t)||t<0||t>=plan.seconds)return;
  list.push({kind,t:round(t),...(end!==undefined?{end:round(end)}:{}),name:labels[kind],source:sourceAt(plan,t)});
 };
 if(plan.aligned)for(const e of plan.edits.slice(1))put('cut',e.at);
 for(const t of input.scenes??[]){
  if(t>.05&&!list.some(m=>Math.abs(t-m.t)<.12))put('scene',t);
 }
 for(const s of input.silences??[]){
  if(!Array.isArray(s)||!s.every(Number.isFinite))continue;
  const [a,b]=s.map(v=>clamp(v,plan.seconds));
  if(b-a>=.4)put('pause',a,b);
 }
 put('end',Math.max(0,plan.seconds-3));
 return list.sort((a,b)=>a.t-b.t);
}
function film(plan,marks,info){
 const useSource=plan.compare;
 const {width:w,height:h}=info;
 check([w,h].every(v=>Number.isSafeInteger(v)&&v>0&&v<=16384),'Beeldmaat ontbreekt.');
 const clips=useSource?plan.edits.map((s,i)=>({
  src:'bron.mp4',id:'deel-'+(i+1),at:s.at,speed:plan.speed,
  time:[s.start,s.end].map(t=>round(clamp(t-plan.edl.source_offset,plan.edl.source_duration)))
 })):[{src:'montage.mp4',id:'montage',at:0,time:[0,plan.seconds]}];
 const markers=marks.slice(0,1000).map((m,i)=>({name:m.name,id:'punt-'+i,t:m.t,
  color:({cut:'purple',scene:'blue',pause:'yellow',end:'green'})[m.kind]}));
 return {stage:{w,h},clips,markers};
}
function opening(clip,seconds){
 check(Number.isFinite(seconds)&&seconds>0,'Begin ontbreekt.');
 const zone=safeZone(clip);
 const inset=[['top',1920],['right',1080],['bottom',1920],['left',1080]]
  .map(([key,size])=>{
   const n=zone[key];
   check(Number.isFinite(n)&&n>=0&&n<size/2,'Onbekende veilige zone.');
   return round(n/size*100)+'%';
  }).join(' ');
 // The clip pixels, including its current emoji, are already in the preview.
 // No text from an edit is interpolated as markup or executable code here.
 return `<!doctype html>
<html lang="nl"><head><meta charset="utf-8"><title>Controle • Eerste seconden</title>
<style>body{margin:0;background:#111119}main{overflow:hidden;position:relative}video{width:100%;height:100%;object-fit:contain}
#safe{position:absolute;inset:${inset};border:1.5px dashed #d0c0ff;outline:400px solid #06040f6b}
#marker{position:absolute;bottom:0;left:0;width:100%;height:5px;background:#b8a0fe;transform-origin:0 50%}</style>
<script src="assets/gsap.min.js"></script></head>
<body><main id="stage" data-composition-id="opening" data-start="0" data-width="360" data-height="640" data-duration="${seconds}">
<video id="first" class="clip" data-start="0" data-track-index="0" data-duration="${seconds}" muted src="assets/first.mp4"></video>
<div id="safe"></div><div id="marker"></div></main>
<script>const tl=gsap.timeline({paused:true});tl.fromTo("#marker",{scaleX:0},{scaleX:1,duration:${seconds},ease:"none"},0);window.__timelines=window.__timelines||{};window.__timelines.opening=tl;</script></body></html>`;
}
module.exports={plan,mark,sourceAt,film,opening};