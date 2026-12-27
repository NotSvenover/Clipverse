'use strict';
const {version,valid,clip,missing}=require('./archive');
const {checkedWindow}=require('./archive-coverage');
const live=require('./live-recovery');

// Report on the archive only. Never close or rewrite the live gap journal.
function status(gap,entry,archive,dependencies,active){
 if(!archive)return 'open';
 const {record}=archive;
 const origin=Date.parse(record.date);
 // Preview can help someone inspect an uncertain boundary. It is not proof
 // that the whole original interval is present, even with its search margin.
 if(!Number.isSafeInteger(entry.liveStart)||entry.liveStart<=0||entry.liveStart>gap.start||
    !(record.login||record.name)||gap.start<origin||
    gap.end>origin+record.duration*1000)return 'open';
 let range;
 try{
  range=live.rangeFor({...gap,streamId:entry.streamId,liveStart:entry.liveStart},
   {...record,id:record.vod,login:record.login||record.name});
 }catch{return 'open'}
 // A later search may have changed record.range. Inspect only overlapping
 // cores, once per request, without retaining media or loading clip data.
 const reviewed=[],pending=[];
 let failed=false,stale=false,changed=false,interrupted=false;
 for(const ref of record.entries||[]){
  if(!valid(ref.scan)||!valid(clip(ref.scan,range)))continue;
  if(!archive.windows.has(ref)){
   const {state,job}=checkedWindow(record,ref,dependencies);
   archive.windows.set(ref,{state,scan:ref.scan,queue:job?.status});
  }
  const w=archive.windows.get(ref);
  if(w.state==='stale')stale=true;
  else if(w.state==='failed'&&w.queue==='cancelled')interrupted=true;
  else if(w.state==='failed')failed=true;
  else if(w.state==='pending')pending.push(w);
  // A journal can be split by a live retry. A previous targeted scan must
  // not silently certify the revised interval, even within rounding error.
  else if(ref.liveGap&&String(ref.liveGap).startsWith(entry.id+'_')&&!archive.current.has(ref.liveGap))changed=true;
  else reviewed.push(w.scan);
 }
 const gaps=missing(range,reviewed);
 if(!gaps.length)return 'complete';
 const work=pending.filter(w=>gaps.some(g=>valid(clip(g,w.scan))));
 if(work.length&&!missing(range,[...reviewed,...work.map(w=>w.scan)]).length){
  if(work.some(w=>w.queue==='running'))return 'running';
  return work.some(w=>w.queue==='queued')?'queued':'paused';
 }
 const requested=valid(record.range)&&!missing(range,[record.range]).length;
 if(requested&&record.status==='fetching'&&active(record.vod))return 'fetching';
 if(changed)return 'changed';
 if(reviewed.length)return 'partial';
 if(work.length)return 'partPending';
 if(stale)return 'stale';
 if(failed||requested&&record.status==='failed')return 'failed';
 if(interrupted||requested&&['fetching','stopped','interrupted'].includes(record.status))return 'interrupted';
 return 'open';
}
function list(all,dependencies,active){
 const journal=all(live.kind);
 const items=live.list(()=>journal);
 if(!items.length)return [];
 const entries=new Map(journal.map(entry=>[entry.id,entry]));
 const archives=new Map(),current=new Set(items.map(g=>g.id));
 for(const record of all('archive-search')){
  if(record.version!==version||!record.streamId)continue;
  // As in the manual lookup, ambiguous recordings need a human check.
  archives.set(record.streamId,archives.has(record.streamId)?null:{record,current,windows:new Map()});
 }
 return items.map(gap=>{
  const entry=entries.get(gap.id.split('_')[0]);
  return {...gap,archiveStatus:status(gap,entry,archives.get(entry.streamId),dependencies,active)};
 });
}
module.exports={list};
