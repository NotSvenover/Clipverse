'use strict';

// Only the compact studio status view is projected. Editing, recovery and
// existing API consumers still read complete, authoritative records.
function project(kind,body){
 const row=JSON.parse(body);
 if(kind==='source'){
  const {file,transcript,signals,...info}=row;
  return {file,info};
 }
 if(kind==='job'){
  if(row.checkpoint)delete row.checkpoint.best;
  if(row.selectionTrace){
   const {counts,stages,compacted}=row.selectionTrace;
   row.selectionSummary={counts,stages,compacted};
   delete row.selectionTrace;
  }
  if(!['running','queued'].includes(row.status)&&row.events?.length){
   row.historyCount=row.events.length;
   delete row.events;
  }
 }
 return row;
}
const tables=['job','clip','source','monitor','mine-visibility','download','discovery-link'];
const indexes=new WeakMap();
function create(db,{budget=32*1024*1024}={}){
 if(indexes.has(db))return indexes.get(db);
 const actualVersion=db.prepare('PRAGMA main.data_version');
 const select=db.prepare('SELECT id,kind,body FROM main.records WHERE kind IN ('+tables.map(()=>'?').join(',')+')');
 const one=db.prepare('SELECT id,kind,body FROM main.records WHERE id=?');
 const lists=new Map(tables.map(kind=>[kind,new Map()]));
 const pending=new Set(),sizes=new Map();
 let previous,bytes=0,large=false,rebuild=true;
 // A trigger on this connection only. A rollback may leave an extra dirty
 // key in memory. A fresh read will safely discard it. Never read or write
 // SQLite from the callback. Other connections invalidate via data_version.
 db.function('cv_status_dirty',id=>{
  if(!rebuild){
   if(pending.size>4096){rebuild=true;pending.clear()}
   else pending.add(id);
  }
  return null;
 });
 db.exec(`CREATE TEMP TRIGGER cv_status_insert AFTER INSERT ON main.records BEGIN
 SELECT cv_status_dirty(new.id); END;
 CREATE TEMP TRIGGER cv_status_change AFTER UPDATE ON main.records BEGIN
 SELECT cv_status_dirty(old.id); SELECT cv_status_dirty(new.id); END;
 CREATE TEMP TRIGGER cv_status_remove AFTER DELETE ON main.records BEGIN
 SELECT cv_status_dirty(old.id); END;`);
 function clear(){
  lists.forEach(m=>m.clear());pending.clear();sizes.clear();bytes=0;
 }
 function read(id,record){
  const old=sizes.get(id);
  if(old){lists.get(old.kind).delete(id);bytes-=old.bytes;sizes.delete(id)}
  if(!record||!lists.has(record.kind))return;
  const {kind,body}=record,entry=project(kind,body);
  const approx=JSON.stringify(entry).length*2;
  bytes+=approx;
  lists.get(kind).set(id,entry);sizes.set(id,{kind,bytes:approx});
 }
 function refresh(){
  if(db.isTransaction)throw Error('Projectoverzicht is tijdelijk niet beschikbaar.');
  const version=actualVersion.get().data_version;
  if(rebuild||previous!==version){
   clear();rebuild=true;
   for(const row of select.iterate(...tables))read(row.id,row);
   previous=version;rebuild=false;
  }else{
   for(const id of pending)read(id,one.get(id));
   pending.clear();
  }
  large=bytes>budget;
 }
 function list(kind){
  const group=lists.get(kind);
  if(!group)throw Error('Onbekend type voor het projectoverzicht.');
  return Array.from(group.values(),entry=>({...entry}));
 }
 function finish(){
  if(large){clear();rebuild=true}
 }
 const api={refresh,list,finish};
 indexes.set(db,api);
 return api;
}
module.exports={create,project};