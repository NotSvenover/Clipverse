'use strict';
// An explicit choice about a scene, the edit and the wording are independent.
// The selector only sees a relative preference and a decision about that
// particular event. Never use creator, views or song choice as a proxy.
const {recognize,videoKey}=require('./ingest');
const dimensions=['moment','edit','title'];
const normalize=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const visibleTitle=c=>c.hookEnabled===false?'':normalize(c.hook);
function validChoice(dimension='moment',verdict){
 return dimensions.includes(dimension)&&(['keep','reject','clear'].includes(verdict)||dimension==='moment'&&verdict==='duplicate');
}
function vote(c,{dimension='moment',verdict,revision,artifact,draftRevision}){
 if(!validChoice(dimension,verdict))return null;
 const current=c.export?.revision===c.revision;
 if(draftRevision!==undefined&&(dimension!=='moment'||!Number.isSafeInteger(draftRevision)||
    draftRevision!==c.revision||revision!==undefined||artifact!==undefined))return null;
 if((dimension!=='moment'||revision!==undefined||artifact!==undefined)&&
    (revision!==c.revision||!Number.isSafeInteger(revision)||!current||c.exportMissing||
     (c.export.artifact??'')!==artifact))return null;
 const feedback={...c.editorialFeedback};
 if(dimension==='title'&&verdict!=='clear'&&!visibleTitle(c))return null;
 const key=dimension+'Verdict';
 if(verdict==='clear'){
  delete feedback[key];
  delete feedback[dimension+'Review'];
 }else{
  feedback[key]=dimension==='title'&&verdict==='reject'?'rejected':verdict;
  feedback[dimension+'Review']={revision:c.revision,artifact:c.export?.artifact??'',at:new Date().toISOString(),
   ...(dimension==='title'?{wording:visibleTitle(c)}:{})};
 }
 return feedback;
}
function clock(src){
 if(!src?.id||src.liveWindow||src.temporary)return null;
 let key='local:'+src.id,origin=0;
 if(src.radar){
  if(!/^\d+$/.test(src.radar.vod)||!(Number.isFinite(src.radar.origin)&&src.radar.origin>=0))return null;
  return {key:'https://www.twitch.tv/videos/'+src.radar.vod,origin:src.radar.origin};
 }
 if(src.retained){
  if(!Number.isFinite(src.retained.start)||src.retained.start<0||!src.retained.origin)return null;
  key='local:'+src.retained.origin;
  origin=src.retained.start;
 }
 if(src.originalUrl||src.url){
  try{
   const m=recognize(src.originalUrl||src.url);
   if(m.platform==='Twitch'&&m.kind==='vod'||m.platform==='YouTube'&&m.kind==='video')key=videoKey(m);
  }catch{} // Unrecognised links may match only by local source.
 }else if(/^[a-f0-9]{64}$/i.test(src.sha256))key='file:'+src.sha256;
 return {key,origin};
}
function interval(c,origin){
 const {start,end}=c.analysisOrigin||c;
 if(!(Number.isFinite(start)&&Number.isFinite(end)&&start>=0&&end>start))return null;
 return {start:start+origin,end:end+origin};
}
function sameEvent(a,b){
 if(!a||!b)return false;
 const share=Math.min(a.end,b.end)-Math.max(a.start,b.start);
 return share>=.7*Math.max(a.end-a.start,b.end-b.start);
}
function current(c,r){
 return !r||(r.revision===c.revision&&r.artifact===(c.export?.artifact??''));
}
// Only an explicit quality judgement is a ranking signal. In particular,
// "duplicate" reserves this event but says nothing about other stories.
function quality(c){
 const f=c.editorialFeedback;
 if(!f||!current(c,f.momentReview))return;
 if(f.momentVerdict==='keep'||f.momentVerdict==='reject')return f.momentVerdict;
}
function votes(c,detailed){
 const out={},f=c.editorialFeedback||{};
 let linkedAt='';
 const add=(dimension,value,at='')=>{
  if(out[dimension]?.at>at)return;
  if(dimension==='moment'&&value==='duplicate')out.moment={duplicate:true,at};
  else if(['approve','reject','keep','rejected'].includes(value))out[dimension]={reject:value==='reject'||value==='rejected',at};
 };
 for(const r of detailed||[]){
  if(r.revision!==c.revision||r.sourceId!==c.sourceId||r.point!=null||(r.beat??'none')!=='none')continue;
  if((r.element??'all')==='all'){
   // The editable copy lives on the clip. Clearing it must not resurrect
   // a previous rating from the append-only review history.
   if(r.linkedMoment){if(r.at>linkedAt)linkedAt=r.at}
   else add('moment',r.story,r.at);
   add('edit',r.edit,r.at);
  }else if(r.element==='title'&&visibleTitle(c))add('title',r.edit,r.at);
 }
 if(linkedAt&&out.moment?.at<=linkedAt)delete out.moment;
 for(const d of dimensions){
  const ref=f[d+'Review'];
  if(current(c,ref)&&(d!=='title'||!ref||ref.wording===visibleTitle(c)))add(d,f[d+'Verdict'],ref?.at);
 }
 return out;
}
// A family is a concrete narrative pattern. Broad labels like "Funny" do
// not identify a pattern, nor does the creator's identity.
const family=c=>typeof c.narrative?.episode==='string'?c.narrative.episode:null;
function build(source,{all,get,DATA}){
 const target=clock(source);
 if(!target)return Object.assign(p=>p,{retry:()=>false});
 const details=new Map(),origins=new Map(),groups=new Map(),nearby=[],retries=new Set();
 for(const row of all('evidence-review')){
  if(!details.has(row.clipId))details.set(row.clipId,[]);
  details.get(row.clipId).push(row);
 }
 for(const c of all('clip')){
  if((!c.editorialFeedback&&!details.has(c.id))||c.sensitive||c.privacyReview||c.monitorId)continue;
  const rows=details.get(c.id);
  const stamp=rows&&DATA&&c.export?.revision===c.revision?require('./evidence').stamp(c,DATA):null;
  const v=votes(c,rows?.filter(r=>!!stamp&&r.stamp===stamp));
  if(!Object.keys(v).length)continue;
  if(!origins.has(c.sourceId))origins.set(c.sourceId,clock(get(c.sourceId,'source')));
  const origin=origins.get(c.sourceId);
  if(!origin)continue;
  if(origin.key===target.key){
   nearby.push({range:interval(c,origin.origin),v,wording:visibleTitle(c)});
   // A negative packaging vote can otherwise never take effect: the
   // window detector would discard the interval as "already used".
   if(c.sourceId===source.id&&c.autoGenerated&&c.export?.revision===c.revision&&
      !c.protected&&!c.manual&&!v.moment?.reject&&!v.moment?.duplicate&&
      (v.edit?.reject&&!c.keepOriginalEdit||v.title?.reject&&visibleTitle(c)))
    retries.add(c.id+'@'+c.revision);
  }else if(v.moment&&!v.moment.duplicate&&family(c)&&!c.trashedAt){
   if(!groups.has(family(c)))groups.set(family(c),new Map());
   const group=groups.get(family(c)),answer=v.moment.reject?-1:1;
   group.set(origin.key,group.has(origin.key)&&group.get(origin.key)!==answer?0:answer);
  }
 }
 const lookup=(p,trace)=>{
  const where=interval(p,target.origin);
  const atScene=nearby.filter(item=>sameEvent(item.range,where));
  const decision=(d,rows=atScene)=>{
   const latest=rows.map(item=>item.v[d]).filter(Boolean).sort((a,b)=>b.at.localeCompare(a.at));
   if(latest.length&&latest.some(v=>v.at===latest[0].at&&v.reject!==latest[0].reject))return;
   return latest[0];
  };
  const moment=decision('moment');
  if(moment?.reject||moment?.duplicate){
   trace?.reject(p,moment.duplicate?'already_used':'personal_rejection','selection');
   return null;
  }
  const applied={};
  if(moment?.reject===false)applied.preferred=true;
  if(decision('edit')?.reject)applied.clean=true;
  // Match the final generated wording, not a provisional detector label.
  const wording=p.analysisOrigin&&visibleTitle(p);
  if(wording&&decision('title',atScene.filter(x=>x.wording===wording))?.reject)applied.noTitle=true;
  const group=groups.get(family(p));
  if(group?.size>=4&&Math.abs([...group.values()].reduce((a,b)=>a+b,0))===group.size)
   applied.pattern=group.values().next().value;
  return Object.keys(applied).length?{...p,editorialPreference:applied}:p;
 };
 lookup.retry=c=>retries.has(c.id+'@'+c.revision);
 return lookup;
}
function apply(clip,lookup){
 const preference=lookup(clip)?.editorialPreference||clip.editorialPreference;
 if(!preference)return;
 clip.editorialPreference=preference;
 if(preference.clean)Object.assign(clip,{keepOriginalEdit:true,hideCutaway:true});
 if(preference.noTitle&&clip.hookEnabled!==false&&!clip.locks?.title&&clip.titleMode!=='on'){
  clip.hookEnabled=false;
  clip.titleDecision={enabled:false,hook:'',hookAccent:'',reason:'Je wees deze titel eerder af bij dit moment.'};
 }
}
module.exports={validChoice,vote,quality,clock,sameEvent,votes,build,apply};
