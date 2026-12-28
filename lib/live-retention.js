'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');

const target=150,eps=.002,kind='live-context';
const segment=/^[a-f0-9-]{36}-part-\d{6}\.mp4$/;
const length=spans=>spans.reduce((sum,g)=>sum+g.end-g.start,0);

// Only adjacent closed rows can establish a gap between files. Internal
// jumps already occupy time in the MP4 and must not shift later rows.
function normalize(rows,gaps=[]){
 let previous,offset=0,count=0;
 for(let i=0;i<rows.length;i++){
  const [name,a,b]=rows[i],start=Number(a),end=Number(b);
  if(!/^part-\d{6}\.mp4$/.test(name)||!Number.isFinite(start)||!Number.isFinite(end)||end<=start)continue;
  const missing=start-previous;
  if(missing>.25){
   if(count++===gaps.length)gaps.push({at:previous-offset,seconds:missing});
   offset+=missing;
  }
  if(offset)rows[i]=[name,start-offset,end-offset,offset];
  previous=end;
 }
 return rows;
}

// Subtract actual scan coverage, including rolling history and late catch-up,
// rather than reporting every stride skipped by the scheduler as lost footage.
function coverage(monitor,start,end,ok){
 const gaps=monitor.analysisGaps||=[];
 const edge=Math.max(monitor.analyzedSeconds||0,gaps.at(-1)?.end||0);
 if(start>edge)gaps.push({start:edge,end:start});
 if(!ok){
  if(end>edge)gaps.push({start:Math.max(edge,start),end});
 }else{
  const left=gaps.flatMap(g=>{
   if(g.end<=start||g.start>=end)return [g];
   return [...(g.start<start?[{start:g.start,end:start}]:[]),...(g.end>end?[{start:end,end:g.end}]:[])];
  });
  monitor.recoveredSeconds=(monitor.recoveredSeconds||0)+Math.max(0,length(gaps)-length(left));
  monitor.analysisGaps=left;
  monitor.analyzedSeconds=Math.max(edge,end);
 }
 monitor.missedSeconds=length(monitor.analysisGaps);
}

// Clip times remain source-relative. Segment coordinates never depend on the
// time a worker started decoding, and separate FFmpeg sessions never splice.
function inspect(record,source,peak,exists){
 const {start,end}=source.liveWindow;
 const event=Number.isFinite(peak)&&peak>=0&&peak<=end-start+eps?start+peak:null;
 const from=(event??record.start)-target,to=(event??record.end)+target;
 const spans=[],gaps=[];
 const left=event??record.start,right=event??record.end;
 let prior=-Infinity,next=Infinity;
 let cursor=from;
 for(const part of record.parts){
  if(!exists(part.file))continue;
  for(const g of part.holes||[]){
   if(!(g.start>=part.start&&g.end<=part.end&&g.end>g.start))continue;
   if(g.start<left)prior=Math.max(prior,g.end);
   if(g.end>right)next=Math.min(next,g.start);
   if(g.start<to&&g.end>from)gaps.push({start:Math.max(from,g.start),end:Math.min(to,g.end)});
  }
  const prev=spans.at(-1);
  if(prev&&Math.abs(prev.end-part.start)<=eps){
   prev.parts.push(part);
   prev.end=part.end;
  }else spans.push({start:part.start,end:part.end,parts:[part]});
 }
 for(const span of spans){
  if(span.end<=cursor||cursor>=to)continue;
  if(span.start>cursor+eps)gaps.push({start:cursor,end:Math.min(to,span.start)});
  cursor=Math.max(cursor,span.end);
 }
 if(cursor<to-eps)gaps.push({start:cursor,end:to});
 const span=spans.find(p=>p.start<=start+eps&&p.end>=end-eps);
 const pending=record.open&&record.edge<to-eps;
 gaps.sort((a,b)=>a.start-b.start);
 const before=span?Math.max(0,left-Math.max(span.start,prior)):0;
 const after=span?Math.max(0,Math.min(span.end,next)-right):0;
 return {span,context:{status:pending?'pending':gaps.length||!span?'partial':'complete',
  before,after,target,gaps,canExtend:!!span&&(span.start<start-eps||span.end>end+eps)}};
}

function create({DATA,all,get,save,drop,media,enqueue,check,db,newJob}){
 const dir=path.join(DATA,'live-context');
 const records=new Map(),refs=new Map(),active=new Map(),requests=new Map();
 const fileOf=file=>path.join(dir,file);
 const retain=file=>refs.set(file,(refs.get(file)||0)+1);
 function unref(file){
  if(refs.get(file)>1){refs.set(file,refs.get(file)-1);return;}
  refs.delete(file);
  if(segment.test(file))try{fs.rmSync(fileOf(file),{force:true});}catch{/* retry on restart */}
 }
 function release(id){
  const r=records.get(id);
  if(!r)return;
  records.delete(id);
  r.sources=r.sources.filter(s=>s!==id);
  if(r.sources.length){save(kind,r);return;}
  active.delete(r.id);
  drop(kind,r.id);
  for(const p of r.parts)unref(p.file);
 }
 // A completed scan is journalled before linking anything. Reconcile this
 // journal and any last closed CSV rows before the server sweeps scratch.
 const rolling=path.join(DATA,'tmp','rolling');
 const scratch=path.join(DATA,'tmp','live-analysis');
 const outstanding=new Set();
 function register(r,folder,recovering=false){
  const {source,snapshot,jobId,options}=r.pending;
  if(!/^[a-f0-9-]{36}\.mp4$/.test(snapshot)||!/^[a-f0-9-]{36}$/.test(source.id)||
     source.file!==path.join(scratch,source.id+'.mp4')||r.id!=='context-'+source.id)throw Error('Ongeldige livebron.');
  const staged=path.join(folder,snapshot);
  const missing=recovering&&!fs.existsSync(source.file)&&!fs.existsSync(staged);
  if(!missing&&!fs.existsSync(source.file))fs.renameSync(staged,source.file);
  const {pending,...registered}=r;
  db.exec('BEGIN');
  try{
   save('source',source);
   const job=newJob({id:jobId,type:'live',window:source.liveWindow,sourceId:source.id,
    name:source.name,options,monitorId:source.liveWindow.monitorId,
    ...(missing?{status:'failed',stage:'Bron ontbreekt',error:'De opname voor deze scan ontbreekt na herstart.'}:{})});
   save(kind,registered);
   db.exec('COMMIT');
   delete r.pending;
   outstanding.delete(folder);
   return job;
  }catch(error){db.exec('ROLLBACK');throw error;}
 }
 const stored=all(kind);
 for(const r of stored){
  for(const id of r.sources)records.set(id,r);
  for(const part of r.parts)retain(part.file);
 }
 const lists=new Map();
 for(const r of stored){
  if(!r.open&&!r.pending)continue;
  const folder=/^hls-[a-zA-Z0-9]+$/.test(r.folder)?path.join(rolling,r.folder):null;
  if(folder&&Number.isFinite(r.base)&&/^[a-f0-9-]{36}$/.test(r.run)){
   const list=path.join(folder,'parts.csv');
   if(!lists.has(folder)){
    const csv=fs.existsSync(list)?fs.readFileSync(list,'utf8'):'';
    // Ignore a torn final CSV row and any segment still being written.
    lists.set(folder,normalize(csv.split('\n').slice(0,-1).map(line=>line.trim().split(','))));
   }
   const rows=lists.get(folder);
   if(r.open)add(folder,r,rows);
   const window=(r.pending?.source||get(r.sources[0],'source'))?.liveWindow;
   const monitor=window&&get(window.monitorId,'monitor');
   if(monitor&&monitor.captureId===window.captureId&&r.edge>(monitor.capturedSeconds||0)){
    monitor.capturedSeconds=r.edge;
    save('monitor',monitor);
   }
  }
  r.open=false;
  if(r.pending){
   if(!folder)throw Error('Ongeldige opnamemap.');
   register(r,folder,true);
  }else save(kind,r);
 }
 for(const id of records.keys())if(!get(id,'source'))release(id);
 if(fs.existsSync(dir))for(const file of fs.readdirSync(dir)){
  if(segment.test(file)&&!refs.has(file))unref(file);
 }

 function internal(file,start,end){
  // A link-only store cannot establish sample timing.
  if(!fs.readSync)return [];
  const {gaps}=require('./live-part-clock').inspect(file,end-start);
  return gaps.map(g=>({start:start+g.start,end:start+g.end}));
 }
 function add(folder,record,parts,checked){
  const {base,run}=record;
  for(const [name,a,b,offset=0] of parts){
   const start=base+Number(a),end=base+Number(b),file=run+'-'+name;
   if(!segment.test(file)||!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end<=record.edge)continue;
   record.edge=end;
   // A new stretch of HLS cannot extend a clip on the other side of a loss.
   if(offset>(record.offset||0)){record.open=false;active.delete(record.id);break;}
   if(offset<(record.offset||0))continue;
   if(end<=record.start-target||start>=record.end+target)continue;
   // One link per part across all overlapping windows. Failure to link a
   // closed segment is represented by a gap, never a fabricated join.
   if(!refs.has(file)){
    const original=path.join(folder,name);
    try{fs.linkSync(original,fileOf(file));}
    catch(error){
     if(error.code!=='EEXIST')continue;
     // A crash can land after linkSync but before saving the part index.
     const linked=fs.lstatSync(fileOf(file),{bigint:true});
     const src=fs.statSync(original,{bigint:true,throwIfNoEntry:false});
     if(!src||!linked.isFile()||src.dev!==linked.dev||src.ino!==linked.ino)continue;
    }
   }
   retain(file);
   // Cold recovery can see an unindexed CSV tail. Inspect only newly
   // linked parts there, never reopen the entire historical archive.
   const holes=checked?checked.get(name):internal(fileOf(file),start,end);
   record.parts.push({file,start,end,...(holes?.length?{holes}:{})});
  }
  if(record.edge>=record.end+target-eps){record.open=false;active.delete(record.id);}
  save(kind,record);
 }
 function session(folder,base){
  fs.mkdirSync(dir,{recursive:true});
  const run=crypto.randomUUID(),gaps=[],sourceClock={inside:[]},checked=new Map();
  let submitted=base,lastPart=-1;
  return {
   gaps,sourceClock,normalize:rows=>normalize(rows,gaps),
   sourceTime:time=>time+(sourceClock.shiftMs||0)/1000+gaps.reduce((sum,g)=>sum+(g.at<=time+eps?g.seconds:0),0),
   pin(source,parts,input){
    const {start,end}=source.liveWindow;
    const offset=parts.find(row=>Number(row[2])>start-base+eps)?.[3]||0;
    const r={id:'context-'+source.id,sources:[source.id],start,end,run,base,offset,folder:path.basename(folder),edge:base,open:true,parts:[]};
    if(input){
     if(path.dirname(folder)!==rolling||path.dirname(input.snapshot)!==folder)throw Error('Ongeldige opnamemap.');
     r.pending={source,snapshot:path.basename(input.snapshot),options:input.options,jobId:crypto.randomUUID()};
     save(kind,r);
     outstanding.add(folder);
    }
    records.set(source.id,r);
    active.set(r.id,r);
    add(folder,r,parts,checked);
    if(input){
     const job=register(r,folder);
     submitted=Math.max(submitted,end);
     return job;
    }
   },
   // A managed restart may interrupt a partially filled window. Remux only
   // the closed local suffix, then use the regular journal and queue. A scan
   // already registered before the interrupt owns its range, even if queued.
   async handoff(parts,size,lookback,onWindow){
    const end=Number(parts.at(-1)?.[2]);
    if(!Number.isFinite(end)||base+end<=submitted+eps||path.dirname(folder)!==rolling||outstanding.has(folder))return;
    let first=Math.max(0,parts.length-size);
    if(lookback){
     while(first<parts.length-1&&base+Number(parts[first][2])<=submitted+eps)first++;
     const from=Number(parts[first][1])-lookback;
     while(first>0&&Number(parts[first-1][2])>from)first--;
    }
    while(first<parts.length-1&&parts[first][3]!==parts.at(-1)[3])first++;
    const start=Number(parts[first][1]);
    if(parts.length-first>20||!(end-start>=1&&end-start<=180))return;
    const lines=[];
    let bytes=0,previous=start,index;
    for(const [name,a,b] of parts.slice(first)){
     const match=/^part-(\d{6})\.mp4$/.exec(name);
     if(!match||index!==undefined&&Number(match[1])!==index+1||
        !(Number(a)>=0&&Number(b)>Number(a)&&Math.abs(Number(a)-previous)<.1))return;
     index=Number(match[1]);previous=Number(b);
     const file=fs.lstatSync(path.join(folder,name),{throwIfNoEntry:false});
     if(!file?.isFile()||!file.size)return;
     bytes+=file.size;
     if(bytes>96*1024**2)return;
     lines.push("file '"+name+"'\nduration "+(b-a).toFixed(6));
    }
    check?.(bytes);
    const manifest=path.join(folder,'tail.ffconcat'),snapshot=path.join(folder,crypto.randomUUID()+'.mp4');
    const signal=AbortSignal.timeout(3000);
    fs.writeFileSync(manifest,lines.join('\n')+'\n');
    await media.run(['-loglevel','error','-protocol_whitelist','file','-f','concat','-safe','1','-i',manifest,
     '-map','0:V:0','-map','0:a:0?','-c','copy',snapshot],undefined,undefined,folder,signal,true);
    const info=await media.probe(snapshot,signal);
    if(!(Math.abs(info.duration-(end-start))<=.5))return;
    const history=Math.max(0,submitted-base-start);
    await onWindow(snapshot,start,end,true,history,parts,false,true);
   },
   append(parts){
    // ingest supplies fresh, newline-committed rows before any pin. Keep
    // only confirmed holes, so an intact stream needs one integer of state.
    for(const [name,a,b] of parts){
     const match=/^part-(\d{6})\.mp4$/.exec(name);
     if(!match||Number(match[1])<=lastPart)continue;
     lastPart=Number(match[1]);
     const holes=internal(path.join(folder,name),base+Number(a),base+Number(b));
     if(!holes.length)continue;
     checked.set(name,holes);
     sourceClock.inside.push(...holes);
    }
    for(const r of active.values())if(r.run===run)add(folder,r,parts,checked);
   },
   close(){
    for(const r of active.values())if(r.run===run){r.open=!!r.pending;active.delete(r.id);save(kind,r);}
   }
  };
 }
 function view(id,peak){
  const record=records.get(id),source=get(id,'source');
  if(!record||!source?.liveWindow)return {context:{status:'unavailable',before:0,after:0,target,gaps:[],canExtend:false}};
  return {record,source,...inspect(record,source,peak,file=>segment.test(file)&&fs.existsSync(fileOf(file)))};
 }
 function summary(id,peak){return view(id,peak).context;}
 const conflict=()=>Object.assign(Error('Er is nog geen extra aansluitend beeld beschikbaar.'),{status:409});
 async function expand(id,peak){
  const r=records.get(id);
  if(!r)throw conflict();
  if(!requests.has(r.id)){
   const work=enqueue(async()=>{
    const {context,span,source}=view(id,peak);
    if(!context.canExtend||source.temporary||source.trashedAt)throw conflict();
    const cached=r.sources.map(s=>get(s,'source')).find(s=>s&&!s.trashedAt&&!s.temporary&&
     s.liveWindow.start===span.start&&s.liveWindow.end===span.end&&fs.existsSync(s.file));
    if(cached)return cached.id;
    check(span.parts.reduce((n,p)=>n+fs.statSync(fileOf(p.file)).size,0));
    const key=crypto.randomUUID(),file=path.join(DATA,'uploads',key+'.mp4');
    const manifest=path.join(dir,key+'.ffconcat');
    const offset=source.liveWindow.start-span.start;
    const move=item=>({...item,start:item.start+offset,end:item.end+offset});
    const signal=AbortSignal.timeout(180000);
    for(const p of span.parts)retain(p.file);
    try{
     fs.writeFileSync(manifest,span.parts.map(p=>"file '"+p.file+"'\nduration "+(p.end-p.start).toFixed(6)).join('\n'));
     await media.run(['-loglevel','error','-protocol_whitelist','file','-f','concat','-safe','1','-i',manifest,
      '-map','0:V:0','-map','0:a:0?','-c','copy',file],undefined,undefined,dir,signal,true);
     const info=await media.probe(file,signal);
     if(Math.abs(info.duration-(span.end-span.start))>.5)throw Error('Controle van de tijdlijn is mislukt.');
     if(records.get(id)!==r||!get(id,'source'))throw conflict();
     const expanded={...source,id:key,file,media:info,created:new Date().toISOString(),
      liveWindow:{...source.liveWindow,estimatedStartedAt:source.liveWindow.estimatedStartedAt-offset*1000,start:span.start,end:span.end,historySeconds:0,first:span.start<1},
      transcript:(source.transcript||[]).map(c=>({...move(c),...(c.words?{words:c.words.map(move)}:{})}))};
     for(const field of ['sha256','localThumbnail','reviewHint','reviewHints','signals','transcriptJobId'])delete expanded[field];
     // If the process stops between writes, startup drops the absent owner.
     save(kind,{...r,sources:[...r.sources,key]});
     save('source',expanded);
     records.set(key,r);r.sources.push(key);
     return key;
    }catch(error){fs.rmSync(file,{force:true});throw error;}
    finally{
     for(const p of span.parts)unref(p.file);
     fs.rmSync(manifest,{force:true});
    }
   }).finally(()=>requests.delete(r.id));
   requests.set(r.id,work);
  }
  const sourceId=await requests.get(r.id),source=get(id,'source'),expanded=get(sourceId,'source');
  if(!source||!expanded||source.temporary||sourceId===id)throw conflict();
  const offset=source.liveWindow.start-expanded.liveWindow.start;
  if(offset<0||source.liveWindow.end>expanded.liveWindow.end)throw conflict();
  return {sourceId,offset,context:summary(id,peak)};
 }
 // An archived live window is not necessarily still recording. Keep shared
 // context under the existing reference counter and refuse in-flight owners.
 function canDiscard(source){
  const id=source.id,w=source.liveWindow,r=records.get(id);
  if(!w?.monitorId||!w.captureId||source.temporary||source.protected||source.favorite||
     source.file!==path.join(DATA,'uploads',id+'.mp4'))return false;
  const m=get(w.monitorId,'monitor');
  if(!m||m.enabled||!['done','stopped','interrupted'].includes(m.status))return false;
  if(r&&(r.open!==false||r.pending||active.has(r.id)||requests.has(r.id)))return false;
  return !all('live-review').some(row=>row.sourceId===id);
 }
 return {session,release,summary,expand,canDiscard,protects:folder=>outstanding.has(folder)};
}
module.exports={create,coverage,target};
