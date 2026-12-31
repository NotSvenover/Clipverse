'use strict';
const {deflateRawSync,inflateRawSync}=require('node:zlib');
const {isDeepStrictEqual}=require('node:util');
const {position,runs}=require('../public/cut-order');

// Only editorial state goes into history. Paths, exports, publications and the source
// identity always come from the live record, even on a complete restoration.
const {groups,isProtected,switchesFrame}=require('../public/versions');
const keys=[...Object.values(groups).flat(),'frameLayers','layers','locks'];
const pick=(item,names)=>Object.fromEntries(names.filter(key=>item[key]!==undefined).map(key=>[key,item[key]]));
function locksOf(locks){
 return Object.fromEntries(Object.keys(groups).filter(key=>locks?.[key]===true).map(key=>[key,true]));
}
function snapshot(clip){
 return structuredClone({...pick(clip,keys),locks:locksOf(clip.locks)});
}
function replace(target,stored,fields){
 for(const field of fields){
  if(stored[field]===undefined)delete target[field];
  else target[field]=structuredClone(stored[field]);
 }
}
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
const different=(a,b)=>JSON.stringify(a)!==JSON.stringify(b);
const clockChanged=(a,b)=>a.start!==b.start||a.end!==b.end||(a.speed??1)!==(b.speed??1)||
 different(a.segments??[{start:a.start,end:a.end}],b.segments??[{start:b.start,end:b.end}]);

// Sequence picks anchor the reveal to the source clock. Its position on the
// edited timeline changes after trims, moves and undo. Never snap a removed
// reveal to an unrelated shot. Other story types use different anchors.
function syncSequence(clip){
 const story=clip.storyEdit;
 if(story?.version!==3||story.chapter!=='sequence'||!Number.isFinite(clip.peak))return;
 const parts=runs(clip.segments?.length?clip.segments:[clip]);
 const at=position(parts,clip.peak);
 clip.storyEdit={...story,cuts:parts.length-1,turnAt:at.inCut?at.elapsed:null};
}

function restoreLayer(current,stored,key){
 const {override}=require('../public/framing');
 const initial=stored?.initial??stored;
 const base=current||{...initial,layout:stored.layout,initial,origin:stored.origin,shots:[]};
 let result=override(base,{[key]:(stored||current.initial||current)[key]});
 for(const shot of stored?.shots||[]){
  if(shot[key]===undefined)continue;
  result=override(result,{[key]:shot[key]},shot);
  if(!result)fail('Te veel verschillende shots. Herstel een volledige versie.',409);
 }
 // Differently divided shots must never erase the other layer.
 const validated=require('./frame-layers').validatedLayers(result);
 if(!validated)fail('De indeling van de shots verschilt. Herstel een volledige versie om beide lagen terug te zetten.',409);
 return validated;
}
// A change outside the selected group can still discard a tracked camera or
// switch off its saved layers at render time. Comparisons remain read-only.
function restoreRestriction(clip,next,element){
 const locks=clip.locks;
 if(!locks||element==='all')return;
 // captionsFor suppresses both text tracks on Original except for headline
 // layouts. Restoring only the layout must respect their visibility locks.
 const suppressesText=doc=>doc.preset==='original'&&doc.layout!=='headline';
 if(element==='layout'&&suppressesText(clip)!==suppressesText(next)){
  const title=locks.title&&clip.hookEnabled!==false&&clip.hook?.trim();
  const captions=locks.captions&&!clip.hideCaptions&&clip.captions?.some(c=>c.text?.trim());
  if(title||captions){
   const part=title&&captions?'titel en ondertiteling':title?'titel':'ondertiteling';
   return 'Deze beeldindeling wijzigt de zichtbaarheid van de beschermde '+part+'. Ontgrendel eerst de '+part+'.';
  }
 }
 if(element==='timeline'&&locks.camera&&clip.tracking&&!next.tracking)
  return 'Deze tijdlijn wist de beschermde volgpunten. Ontgrendel eerst de camera.';
 if(!locks.camera&&!locks.gameplay&&!locks.layout)return;
 if(locks.layout&&['camera','gameplay'].includes(element)&&!isDeepStrictEqual(clip.frameLayers,next.frameLayers))
  return 'Deze beeldlagen zijn beschermd. Ontgrendel eerst de beeldindeling.';
 const {activeLayers}=require('../public/framing');
 const switchesLayers=activeLayers(clip)!==activeLayers(next);
 const switchesLayout=element==='layout'&&(clip.layout!==next.layout||!!clip.gameTop!==!!next.gameTop);
 // A non-portrait export uses fit instead of the selected camera layout.
 const switchesRatio=element==='output'&&switchesFrame(clip,next);
 if(switchesLayout||switchesLayers||switchesRatio){
  const part=locks.camera?'camera':locks.gameplay?'gameplay':'beeldindeling';
  return 'Dit herstel wijzigt de beschermde '+part+'. Ontgrendel dit onderdeel eerst.';
 }
}
function restore(clip,stored,element='all',preview=false){
 const next={...clip,revision:clip.revision+1};
 if(element==='all'){replace(next,stored,keys);return next}
 if(!Object.hasOwn(groups,element))fail('Onbekend onderdeel.');
 if(!preview&&clip.locks?.[element])fail('Ontgrendel dit onderdeel eerst.',409);
 replace(next,stored,groups[element]);
 if(['camera','gameplay','layout'].includes(element)&&(clip.frameLayers||stored.frameLayers))
  next.frameLayers=restoreLayer(clip.frameLayers,stored.frameLayers,element==='layout'?'background':element);
 if(['inserts','audio'].includes(element)&&(clip.layers||stored.layers)){
  const selected=item=>(item.kind==='sound')===(element==='audio');
  next.layers=[...(clip.layers||[]).filter(layer=>!selected(layer)),...(stored.layers||[]).filter(selected)];
  try{require('./layers').options(next)}
  catch(error){fail(error.message,409)}
 }
 if(element==='camera'&&stored.stageTrack&&(clockChanged(stored,clip)||clip.layout!=='track'))
  fail('Deze volgpunten horen bij een andere tijdlijn of beeldindeling. Herstel de volledige versie.',409);
 if((element==='timeline'&&clockChanged(clip,next))||(element==='layout'&&next.layout!=='track'&&clip.stageTrack)){
  if(clip.stageTrack)fail('Handmatige volgpunten horen bij de huidige montage. Bewaar deze versie en zet volgen eerst op automatisch.',409);
  delete next.tracking;
 }
 if(element==='camera'&&clockChanged(stored,clip))delete next.tracking;
 if(!preview){
  const restriction=restoreRestriction(clip,next,element);
  if(restriction)fail(restriction,409);
 }
 return next;
}

function recompose(clip,fresh,hook,captions){
 const next={...clip,revision:clip.revision+1},locks=clip.locks||{};
 if(!locks.captions)next.captions=captions;
 if(!locks.layout&&!locks.camera&&!locks.gameplay&&!clip.frameLayers&&!clip.stageTrack)
  replace(next,fresh,['layout','trimFooter']);
 if(!locks.camera&&!clip.stageTrack)replace(next,fresh,['tracking','camera']);
 if(!locks.gameplay)replace(next,fresh,['gameZoom','gameFocus','gameY']);
 if(!locks.title&&!clip.titleMode&&clip.hookEnabled!==false){
  if(!clip.titleManualPosition)replace(next,fresh,['titleY','titlePlacement']);
  next.hook=fresh.hook??hook;
  next.hookAccent=fresh.hookAccent??'';
  if(next.hook&&clip.title===clip.hook)next.title=next.hook;
 }
 return next;
}

function steps(history,revision,reason,target){
 const {undo=[],redo=[]}=history||{};
 if(reason!=='undo'&&reason!=='redo')return {undo:[...undo,revision].slice(-100),redo:[]};
 const from=reason==='undo'?undo:redo,to=reason==='undo'?redo:undo;
 // A local step between two autosaves has no stored revision to remove.
 // Keep the older checkpoint available after this window is closed.
 const index=Number.isInteger(target)?from.lastIndexOf(target):-1;
 const remaining=index<0?from:from.slice(0,index);
 const back=[...to,revision,...(index<0?[]:from.slice(index+1).reverse())].slice(-100);
 return reason==='undo'?{undo:remaining,redo:back}:{undo:back,redo:remaining};
}
const baselineKind=c=>c.revision>1?'legacy':c.autoGenerated?'automatic':'original';
const metadata='revision,created,reason,label';
const encode=clip=>deflateRawSync(JSON.stringify(snapshot(clip)),{level:1});
const decode=row=>JSON.parse(inflateRawSync(row.body,{maxOutputLength:8*1024*1024}).toString('utf8'));

function repository(db,get){
 db.exec(`CREATE TABLE IF NOT EXISTS editor_versions(
  clip TEXT NOT NULL,revision INTEGER NOT NULL,source TEXT NOT NULL,
  created TEXT NOT NULL,reason TEXT NOT NULL,label TEXT NOT NULL DEFAULT '',
  history TEXT NOT NULL,body BLOB NOT NULL,PRIMARY KEY(clip,revision)
 ) WITHOUT ROWID`);
 const insert=db.prepare('INSERT INTO editor_versions(clip,revision,source,created,reason,history,body) VALUES(?,?,?,?,?,?,?)');
 const current=db.prepare('SELECT history FROM editor_versions WHERE clip=? AND revision=? AND source=?');
 const read=db.prepare('SELECT * FROM editor_versions WHERE clip=? AND revision=? AND source=?');
 const update=db.prepare("UPDATE records SET body=? WHERE kind='clip' AND id=? AND json_extract(body,'$.revision')=? AND json_extract(body,'$.trashedAt') IS NULL");
 function transaction(fn){
  db.exec('BEGIN IMMEDIATE');
  try{const result=fn();db.exec('COMMIT');return result}
  catch(error){db.exec('ROLLBACK');throw error}
 }
 // Only store dependency IDs. An old insert still needs its asset after the
 // current edit removes it. Backfill once if an earlier history table exists.
 const needsIndex=!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='editor_insert_sources'").get();
 function indexInserts(id,doc){
  if(!Array.isArray(doc.layers))return;
  for(const layer of doc.layers){
   if(layer?.kind==='detail'&&typeof layer.assetId==='string')
    db.prepare('INSERT OR IGNORE INTO editor_insert_sources(clip,asset) VALUES(?,?)').run(id,'context-video:'+layer.assetId);
   if(layer?.kind==='insert'&&typeof layer.assetId==='string')
    db.prepare('INSERT OR IGNORE INTO editor_insert_sources(clip,asset) VALUES(?,?)').run(id,layer.assetId);
  }
 }
 if(needsIndex)transaction(()=>{
  db.exec(`CREATE TABLE IF NOT EXISTS editor_insert_sources(
   clip TEXT NOT NULL,asset TEXT NOT NULL,PRIMARY KEY(clip,asset)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS editor_insert_asset ON editor_insert_sources(asset)`);
  for(const row of db.prepare('SELECT clip,body FROM editor_versions').iterate())indexInserts(row.clip,decode(row));
 });
 function usesSource(id){
  return Boolean(db.prepare(`SELECT 1 FROM editor_insert_sources i JOIN records r ON r.id=i.clip
   WHERE i.asset=? AND r.kind='clip' AND json_extract(r.body,'$.sourceId') IS NOT ? LIMIT 1`).get(id,id));
 }
 function purge(id){
  db.prepare('DELETE FROM editor_insert_sources WHERE clip=?').run(id);
  return db.prepare('DELETE FROM editor_versions WHERE clip=?').run(id);
 }
 function ensure(previous){
  const row=current.get(previous.id,previous.revision,previous.sourceId);
  if(row)return JSON.parse(row.history);
  // Capture an existing project lazily on its first write. Never call a legacy
  // edit the original automatic cut if the old app has already overwritten it.
  insert.run(previous.id,previous.revision,previous.sourceId,previous.created||new Date().toISOString(),
   baselineKind(previous),'{}',encode(previous));
  indexInserts(previous.id,previous);
  return {};
 }
 function commit(previous,next,{reason='autosave',target}={}){
  if(previous.id!==next.id||previous.sourceId!==next.sourceId||next.revision!==previous.revision+1)
   fail('Ongeldige projectversie.');
  if(!['autosave','undo','redo','restore','regenerate','recover','lock'].includes(reason))reason='autosave';
  return transaction(()=>{
   const saved=get(previous.id,'clip');
   if(!saved||saved.trashedAt||saved.revision!==previous.revision||saved.sourceId!==previous.sourceId)return false;
   if(clockChanged(saved,next))syncSequence(next);
   const history=steps(ensure(saved),saved.revision,reason,target);
   insert.run(next.id,next.revision,next.sourceId,new Date().toISOString(),reason,JSON.stringify(history),encode(next));
   indexInserts(next.id,next);
   if(!update.run(JSON.stringify(next),next.id,previous.revision).changes)fail('Deze clip is intussen gewijzigd.',409);
   return true;
  });
 }
 function page(clip,before=Number.MAX_SAFE_INTEGER){
  const {id,revision,sourceId}=clip;
  const first=db.prepare(`SELECT ${metadata} FROM editor_versions WHERE clip=? AND source=? ORDER BY revision LIMIT 1`).get(id,sourceId);
  const baseline=first||{revision,created:clip.created,reason:baselineKind(clip),label:''};
  const rows=db.prepare(`SELECT ${metadata} FROM editor_versions WHERE clip=? AND source=? AND revision<? ORDER BY revision DESC LIMIT 31`).all(id,sourceId,before);
  const {undo=[],redo=[]}=JSON.parse(current.get(id,revision,sourceId)?.history||'{}');
  const versions=rows.slice(0,30);
  if(!first&&before>revision)versions.push(baseline);
  return {revision,baseline,versions,undo,redo,next:rows.length>30?versions.at(-1).revision:null};
 }
 function load(clip,revision){
  const row=read.get(clip.id,revision,clip.sourceId);
  if(!row&&clip.revision===revision)return snapshot(clip);
  if(!row)fail('Deze versie is niet beschikbaar.',404);
  return decode(row);
 }
 function name(clip,label){
  if(typeof label!=='string'||!label.trim()||label.trim().length>60)fail('Geef de versie een naam van maximaal 60 tekens.');
  transaction(()=>{
   const saved=get(clip.id,'clip');
   if(!saved||saved.trashedAt||saved.revision!==clip.revision)fail('De clip is intussen gewijzigd.',409);
   ensure(saved);
   db.prepare('UPDATE editor_versions SET label=? WHERE clip=? AND revision=?').run(label.trim(),clip.id,clip.revision);
  });
 }
 return {commit,page,load,name,purge,usesSource};
}

function register(app,{db,get}){
 const repo=repository(db,get),route='/api/clips/:id/versions';
 const handle=fn=>(req,res)=>{
  const clip=get(req.params.id,'clip');
  if(!clip||clip.trashedAt)return res.status(404).json({error:'Clip niet gevonden.'});
  const revision=Number(req.params.revision);
  if(req.params.revision&&(!Number.isSafeInteger(revision)||revision<1))return res.status(400).json({error:'Ongeldig versienummer.'});
  if(req.method==='POST'&&req.body?.revision!==clip.revision)return res.status(409).json({error:'De clip is intussen gewijzigd.',clip});
  res.set('Cache-Control','no-store');
  try{res.json(fn(clip,req,revision))}
  catch(error){if(!error.status)throw error;res.status(error.status).json({error:error.message})}
 };
 app.get(route,handle((clip,req)=>repo.page(clip,Number(req.query.before)||undefined)));
 app.post(route,handle((clip,req)=>{repo.name(clip,req.body.label);return repo.page(clip)}));
 app.get(route+'/:revision',handle((clip,req,revision)=>{
  const stored=repo.load(clip,revision);
  const element=req.query.element;
  if(!element)return {revision,base:clip.revision,doc:stored};
  const doc=snapshot(restore(clip,stored,element,true));
  const restriction=restoreRestriction(clip,doc,element);
  return {revision,base:clip.revision,doc,...(restriction?{restriction}:{})};
 }));
 app.post(route+'/:revision/restore',handle((clip,req,revision)=>{
  const element=req.body.element??'all';
  const next=restore(clip,repo.load(clip,revision),element);
  const reason=element==='all'&&['undo','redo'].includes(req.body.reason)?req.body.reason:'restore';
  if(!repo.commit(clip,next,{reason,target:revision}))fail('Deze clip is intussen gewijzigd.',409);
  return next;
 }));
 return repo;
}
module.exports={register,repository,snapshot,locksOf,restore,clockChanged,steps,recompose,isProtected};
