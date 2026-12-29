'use strict';
const {randomUUID}=require('node:crypto');
const fs=require('node:fs');
const {snapshot}=require('./versions');
const {options}=require('./layers');
const {durationOf,editSegments}=require('../public/cut-order');
const {savedRisk}=require('./privacy-cues');

function check(ok,message,status=400){
 if(!ok)throw Object.assign(Error(message),{status});
}
const fileAvailable=asset=>!!(asset?.file&&!asset.trashedAt&&!asset.temporary&&
 fs.statSync(asset.file,{throwIfNoEntry:false})?.isFile());
const pick=(item,keys)=>structuredClone(Object.fromEntries(keys.filter(k=>item[k]!==undefined).map(k=>[k,item[k]])));

// The library's "sound" kind can also contain narration and effects. Only the
// editor can identify music. Never offer an audio stream embedded in a video.
function choices(clip,source,get){
 const length=durationOf(clip)/(clip.speed??1);
 const tracks=[];
 for(const row of options(clip).layers||[]){
  if(row.kind!=='sound'||!row.enabled||row.mute||!row.volume||row.at>=length)continue;
  const asset=get(row.assetId,'music');
  if(!fileAvailable(asset)||!Number.isFinite(asset.duration)||row.seek+row.duration>asset.duration+.002)continue;
  const name=String(asset.name||'').split(/[\\/]/).pop().replace(/[?#].*$/,'').trim();
  tracks.push({id:row.id,name:name||'Geluidslaag',at:row.at,duration:Math.min(row.duration,length-row.at)});
 }
 return {id:clip.id,revision:clip.revision,locked:!!clip.locks?.audio,sourceAudio:!!source.media.audio,tracks};
}

function draft(clip,selection){
 // Start from the versioned edit, never from the complete clip record. In
 // particular delivery choices, review decisions, publication, export and
 // preview receipts belong to a different project and artifact.
 const doc=snapshot(clip);
 const context=pick(clip,['vodEditDuration','peak','hostCamera','groupScene','shared','dialogueContrast','soloCaptionY',
  'keepScreen','preserveScreen','manualCrop','sourceComedy','sensitive','uncertainCamera','uncertainSpeech']);
 if(clip.privacyReview)context.privacyReview=savedRisk(clip.privacyReview);
 if(clip.narrative)context.narrative=pick(clip.narrative,['gaps','preserveScreen']);
 if(clip.cutaway)context.cutaway=pick(clip.cutaway,['id','tag','after','length','seek','theme','description']);
 // Preserve local asset credits and editing clearance. They never amount to
 // publication clearance. Ignore unrelated metadata on legacy layer records.
 if(doc.layers)doc.layers=options(clip).layers.filter(row=>!selection.includes(row.id));
 delete doc.locks.review;
 const id=randomUUID();
 const label=(clip.title||clip.hook||'Montage').replace(/^(?:(?:TikTok|Instagram|Reels?|YouTube(?: Shorts)?|Shorts?) · )+/i,'');
 return {...context,...doc,id,sourceId:clip.sourceId,created:new Date().toISOString(),revision:1,
  title:'YouTube · '+label.slice(0,110).replace(/[\ud800-\udbff]$/,''),
  platformEdit:'youtube',safeZone:doc.locks.layout?doc.safeZone:'shorts',review:'pending',
  protected:true,checkBeforeUse:true,favorite:false,parentClipId:clip.id,parentRevision:clip.revision,
  youtubeCut:{id,omit:selection}};
}

function create({db,get,save}){
 // The marker lives on the copy, so normal trash, restore and permanent purge
 // handle retries too. Plain duplicates cannot take over another copy's key.
 const previous=db.prepare("SELECT id,json_extract(body,'$.trashedAt') AS trashed FROM records WHERE kind='clip' "+
  "AND json_extract(body,'$.parentClipId')=? AND json_extract(body,'$.parentRevision')=? "+
  "AND json_extract(body,'$.youtubeCut.id')=id AND json_extract(body,'$.youtubeCut.omit')=?");
 function inspect(id,revision){
  const clip=get(id,'clip');
  check(clip&&!clip.trashedAt,'Montage niet gevonden.',404);
  check(Number.isSafeInteger(revision)&&revision===clip.revision,'De montage is gewijzigd. Open de nieuwste versie.',409);
  const source=get(clip.sourceId,'source');
  check(source?.media&&fileAvailable(source),'Koppel eerst de oorspronkelijke opname.',404);
  check(editSegments(clip.segments,clip.start,clip.end,clip,source,clip.speed??1),'Controleer de bron en de knippen.');
  return {clip,plan:choices(clip,source,get)};
 }
 function duplicate(id,input){
  check(input?.target==='youtube'&&Array.isArray(input.omitMusic),'Kies een YouTube-kopie en controleer de geluidssporen.');
  const {revision,omitMusic}=input;
  db.exec('BEGIN IMMEDIATE');
  try{
   const {clip,plan}=inspect(id,revision);
   check(!omitMusic.length||!plan.locked,'Het geluid is beschermd. De kopie kan alleen alle sporen behouden.',409);
   const selected=plan.tracks.filter(row=>omitMusic.includes(row.id)).map(row=>row.id);
   check(selected.length===omitMusic.length,'De gekozen geluidslaag is niet beschikbaar. Controleer de montage.',409);
   const existing=previous.get(id,revision,JSON.stringify(selected));
   check(!existing?.trashed,'Deze YouTube-kopie staat in de prullenbak. Herstel de kopie om verder te werken.',409);
   const copy=existing||draft(clip,selected);
   if(!existing)save('clip',copy);
   db.exec('COMMIT');
   return {id:copy.id,reused:!!existing};
  }catch(e){db.exec('ROLLBACK');throw e}
 }
 function handle(action){
  return (req,res)=>{
   try{
    const result=action(req);
    res.set('Cache-Control','no-store').status(result.reused===false?201:200).json(result);
   }catch(e){
    if(!e.status)throw e;
    res.status(e.status).json({error:e.message});
   }
  };
 }
 return {plan:handle(req=>inspect(req.params.id,Number(req.query.revision)).plan),
  copy:handle(req=>duplicate(req.params.id,req.body))};
}
module.exports={create};
