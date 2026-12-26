'use strict';
// Only a completed comparison is persisted. Reuse the local export identity
// and the no-store, version-checked media route from the evidence workspace.
const {randomUUID,randomInt}=require('node:crypto');
const {stamp}=require('./evidence');
const {validated}=require('../public/cut-order');
const kind='blind-review';
function check(ok,message,status=400){
 if(!ok)throw Object.assign(Error(message),{status});
}
const changed='Een export is gewijzigd of ontbreekt. Selecteer de twee actuele exports opnieuw.';
function pair(input,get,DATA){
 check(Array.isArray(input)&&input.length===2,'Kies twee exports.');
 const clips=input.map(item=>{
  const c=typeof item?.id==='string'&&get(item.id,'clip');
  check(c&&Number.isSafeInteger(c.revision)&&c.revision===item.revision&&c.export?.revision===c.revision&&!c.exportMissing,changed,409);
  const mark=stamp(c,DATA);
  check(mark,changed,409);
  const parts=validated(c.segments,c.start,c.end);
  check(parts,'De bronmomenten van deze montage zijn niet controleerbaar.');
  return {id:c.id,revision:c.revision,stamp:mark,sourceId:c.sourceId,parts};
 });
 const [a,b]=clips;
 check(a.id!==b.id&&a.stamp!==b.stamp,'Kies twee verschillende exports.');
 check(a.sourceId&&a.sourceId===b.sourceId&&a.parts.some(x=>b.parts.some(y=>x.start<y.end&&y.start<x.end)),
  'Kies twee montages met een gedeeld moment uit dezelfde opname.');
 return clips;
}
const key=clips=>kind+':'+clips.map(c=>c.stamp).sort().join(':');
function review(input,clips){
 const {outcome,dimension,seenBefore,checks}=input;
 check(input.sameEvent===true,'Bevestig dat beide clips hetzelfde moment laten zien.');
 check(['context','title','framing','captions','insert','pace','overall'].includes(dimension),'Kies wat je vergelijkt.');
 check(['yes','no','unknown'].includes(seenBefore),'Geef aan of je het moment al kende.');
 check(['A','B','tie','neither'].includes(outcome),'Kies een oordeel.');
 check(Array.isArray(checks)&&checks.length===2,'Controleer beide versies.');
 const observations=Array.from(checks,item=>{
  check(item?.opening===true&&item.ending===true,'Bekijk het begin en einde van beide versies.');
  check(['none','setup','reaction','both','other','unclear'].includes(item.missing),'Geef aan wat er ontbreekt.');
  check(['yes','no','unclear'].includes(item.meaningChanged),'Controleer of de betekenis klopt.');
  return {opening:true,ending:true,missing:item.missing,meaningChanged:item.meaningChanged};
 });
 const note=input.note??'';
 check(typeof note==='string'&&note.length<=500,'Gebruik maximaal 500 tekens.');
 return {id:key(clips),at:new Date().toISOString(),clips,observations,outcome,seenBefore,dimension,
  sameEvent:true,note:note.trim(),winner:outcome==='A'?clips[0].id:outcome==='B'?clips[1].id:null};
}
function register(app,{get,save,all,DATA}){
 const pending=new Map();
 function route(action,fn){
  app.post('/api/blind-review/'+action,(req,res)=>{
   res.set('Cache-Control','no-store');
   try{
    check(req.is('application/json')&&req.body,'Ongeldig verzoek.');
    res.json(fn(req.body));
   }catch(e){
    if(e.status===400||e.status===409)return res.status(e.status).json({error:e.message});
    res.status(500).json({error:'Lokale vergelijking niet beschikbaar. Probeer het opnieuw.'});
   }
  });
 }
 function result(row){
  const rows=all(kind);
  return {review:{at:row.at,ids:row.clips.map(c=>c.id),outcome:row.outcome,observations:row.observations,
   note:row.note,dimension:row.dimension,seenBefore:row.seenBefore},pairs:rows.length,sources:new Set(rows.map(r=>r.clips[0].sourceId)).size};
 }
 route('start',body=>{
  const clips=pair(body.clips,get,DATA);
  const previous=get(key(clips),kind);
  if(previous)return result(previous);
  if(randomInt(2))clips.reverse();
  const token=randomUUID();
  for(const [id,p] of pending)if(p.until<Date.now())pending.delete(id);
  if(pending.size>=100)pending.delete(pending.keys().next().value);
  pending.set(token,{clips,until:Date.now()+3600000});
  return {token,urls:clips.map(c=>'/api/evidence/replay/'+encodeURIComponent(c.id)+'/'+c.stamp)};
 });
 route('save',body=>{
  const session=pending.get(body.token);
  check(session&&session.until>=Date.now(),'Deze vergelijking is verlopen. Open de twee exports opnieuw.',409);
  const clips=pair(session.clips,get,DATA);
  check(JSON.stringify(clips)===JSON.stringify(session.clips),changed,409);
  const row=review(body,clips);
  const previous=get(row.id,kind);
  check(!previous,'Dit versiepaar is al beoordeeld. Open het opnieuw om het oordeel te zien.',409);
  save(kind,row);
  pending.delete(body.token);
  return result(row);
 });
}
module.exports={register};
