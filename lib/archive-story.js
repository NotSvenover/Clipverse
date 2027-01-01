'use strict';
// Pair a recollection, a simultaneous microphone and the original event.
// Match words inside the quote, not the surrounding reaction or stream title.
const {checkedWindow,transcript}=require('./archive-coverage');
const {safeWindow,denied,clock,blocked,unavailable,align,named}=require('./stream-link');
const {privacyRisk}=require('./privacy-cues');
const {timedWords}=require('./short-captions');
const clean=t=>t.toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]/g,'');
const safe=q=>!blocked(q)&&timedWords(q)&&!q.words.some(w=>w.checkText);
const tokens=words=>words.map(w=>clean(w.text));
const overlap=(a,b)=>a.start<b.end&&a.end>b.start;
function visible(w,start,end,displayOnly=false){
 const span={start,end};
 return start>=0&&end<=w.source.media.duration&&!denied(w.source,w.a,span,w.job)&&
  !privacyRisk(w.rows,span)&&!w.rows.some(r=>overlap(r,span)&&blocked(displayOnly?
   {...r,words:r.words?.map(word=>({...word,estimated:false}))}:r));
}
// A duration question needs its actual reply, not the milestone
// mentioned in the later story. Verify it against the earlier VOD.
function context(p){
 const {base,camera,story,event}=p,rows=base.rows;
 const hours=Number(event.a.title?.match(/\b(\d+) hours?\b/i)?.[1]);
 const before=rows.filter(q=>q.end<story.lead.start&&q.start>story.lead.start-120);
 const question=before.findLast(q=>safe(q)&&/^how long (?:was|have) i\b.+\?$/i.test(q.text));
 if(!question||!(hours>=story.hour))return;
 const answer=rows[rows.indexOf(question)+1];
 if(!answer||!safe(answer)||answer.start-question.end>2||answer.end>story.lead.start||
   !new RegExp('^'+hours+' hours?[.!]?$','i').test(answer.text))return;
 const offset=p.seek-story.start;
 const alt=camera.rows.filter(q=>Math.abs(question.start+offset-q.start)<.45&&safe(q)&&
  tokens(q.words).join(' ')===tokens(question.words).join(' '));
 if(alt.length!==1)return;
 return [{w:camera,id:'question',rows:alt,start:alt[0].start,end:alt[0].end},
  {w:base,id:'duration',rows:[answer],start:answer.start-.04,end:answer.end+.15}];
}
function closing(p){
 const {base,story,camera}=p;
 const rows=base.rows.filter(q=>q.start>=story.end&&q.end<story.end+6).slice(0,4);
 if(rows.length<2||rows[0].start-story.end>.45||!safe(rows[0])||rows[0].words.length>5||
    !/^(?:oh|on|no way|really|what|wait|wow|bro)\b/i.test(rows[0].text)||
    !safe(rows[1])||!/\b(?:timing|coincidence|weird|strange|crazy)\b/i.test(rows[1].text))return;
 const selected=rows.slice(0,2);
 // Only retain an additional interpretation when the other camera
 // confirms the thought, and stop at its complete sentence boundary.
 const last=rows.slice(2);
 if(last.length&&last.every(q=>timedWords(q))&&/^(like |as if |your )/i.test(last[0].text)&&
   /[.!?]$/.test(last.at(-1).text)&&last.at(-1).end-last[0].start<2.8){
  const delta=p.seek-story.start;
  const corroborated=camera.rows.flatMap(q=>q.words||[]).filter(w=>!w.estimated&&
   w.start>=last[0].start+delta-.3&&w.end<last.at(-1).end+delta+.3);
  const words=last.flatMap(q=>q.words);
  const matches=words.filter(w=>!w.estimated&&corroborated.some(b=>
    Math.abs(w.start+delta-b.start)<.32&&clean(w.text)===clean(b.text)));
  if(matches.length>=6&&matches.length>=words.length*.72)selected.push(...last);
 }
 if(selected.some((r,i)=>i&&r.start-selected[i-1].end>.55))return;
 const lastLine=selected.at(-1),next=base.rows[base.rows.indexOf(lastLine)+1];
 const boundary=next?.words?.[0]?.start??next?.start??Infinity;
 return {w:base,id:'reaction',rows:selected,start:selected[0].start,
  end:Math.max(lastLine.end,Math.min(lastLine.end+.14,boundary-.02))};
}
function narration(rows){
 const results=[];
 for(let i=0;i<rows.length;i++){
  const q=rows[i];
  if(!/\b(?:you said|you told me)\b/i.test(q.text)||!safe(q))continue;
  const lines=[q];
  for(const p of rows.slice(i+1,i+4)){
   if(!safe(p)||p.start-lines.at(-1).end>.6||p.end-q.start>12)break;
   lines.push(p);
  }
  const words=lines.flatMap(l=>l.words),t=tokens(words);
  const a=t.findIndex((v,i)=>v==='you'&&(t[i+1]==='said'||t[i+1]==='told'&&t[i+2]==='me'));
  const b=t.findIndex((v,i)=>i>a+6&&/^(clock|timer)$/.test(v)&&/^(hit|reached|said|showed)$/.test(t[i+1]));
  if(a<0||b<0||!/^hours?$/.test(t[b+3])||!(/^[1-9]\d?$/.test(t[b+2])))continue;
  const last=words[b+3];
  if(!/[.!?]$/.test(last.text)&&words[b+4]?.start-last.end<.4)continue;
  const quote=t.slice(a+(t[a+1]==='said'?2:3),b).join(' ').split(/ (?:and |then )?(?:as|when|right as|right when) you /)[0].split(' ');
  if(quote.length<5||new Set(quote).size<4)continue;
  const lead=rows.slice(Math.max(0,i-3),i).reverse().find(l=>safe(l)&&q.start-l.end<4&&
    l.end-l.start>=1&&l.end-l.start<=3.5&&/^(?:i.ll tell you|you know|do you remember|remember|the (?:craziest|weirdest|funniest))\b/i.test(l.text)&&
    /(?:craziest|weirdest|funniest|strangest|scariest|remember)/i.test(l.text)&&/[.?!]$/.test(l.text));
  if(!lead||lines.some(r=>/\b(?:never said|didn't say|what if|imagine|you lied|just kidding)\b/i.test(r.text)))continue;
  const spoken=words.slice(a,b+4);
  results.push({lead,quote,spoken,hour:+t[b+2],start:spoken[0].start-.09,end:last.end+.06,
    lines:lines.filter(q=>q.start<last.end)});
 }
 return results;
}
function original(rows,quote){
 const grams=new Set(quote.slice(2).map((_,i)=>quote.slice(i,i+3).join(' ')));
 const hits=[];
 for(const q of rows){
  if(!safe(q)||q.end-q.start<1.6||q.end-q.start>11||!/[.?!]$/.test(q.text))continue;
  const t=tokens(q.words);
  const shared=new Set(t.slice(2).map((_,i)=>t.slice(i,i+3).join(' ')).filter(s=>grams.has(s)));
  if(shared.size<2||new Set([...shared].join(' ').split(' ')).size<4)continue;
  hits.push(q);
 }
 return hits;
}
function load(a,ref,get){
 const {source,job,state}=checkedWindow(a,ref,{get});
 if(state!=='review'||unavailable(job)||!safeWindow(source,a)||job.options?.reducedMotion||job.options?.fastLive||
    job.options?.preset!=='viral-streamer'||job.options?.selection!=='auto')return;
 const rows=transcript(source,job,get);
 if(!rows.length||rows.length!==job.checkpoint?.transcriptCount)return;
 return {source,job,rows,a,ref,time:clock(source.radar)};
}
function discover(id,{all,get}){
 const selected=get(id,'source');
 if(!selected?.radar||unavailable(selected))return [];
 const archives=all('archive-search').filter(a=>!unavailable(a)&&Array.isArray(a.entries)&&
  Math.abs(Date.parse(a.date)-Date.parse(selected.radar.date))<6*86400000);
 const own=archives.find(a=>a.vod===selected.radar.vod);
 if(!own||!safeWindow(selected,own))return [];
 const views=[],cache=new Map();
 function window(a,ref){
  if(!cache.has(ref))cache.set(ref,load(a,ref,get));
  return cache.get(ref);
 }
 // Skip unrelated catalogs without opening their transcript blocks.
 for(const a of archives){
  const cameras=archives.filter(b=>b.login!==a.login&&named(b.login,a.title||'')&&
   archives.some(d=>d.login===b.login&&Date.parse(d.date)<Date.parse(b.date)));
  if(!cameras.length||a!==own&&!cameras.some(b=>b.login===own.login))continue;
  for(const ref of a.entries){
   if(a===own&&ref.sourceId!==id)continue;
   const base=window(a,ref);
   if(!base)continue;
   for(const story of narration(base.rows)){
    if(!visible(base,story.lead.start,story.end))continue;
    const when=base.time+story.start;
    const matches=[];
    for(const b of cameras)for(const alt of b.entries){
     const t=when-Date.parse(b.date)/1000;
     if(!alt.scan||t<alt.scan.start-12||t>alt.scan.end+12)continue;
     const camera=window(b,alt);
     if(!camera)continue;
     const lock=align(story.lines,camera.rows,base.time-camera.time);
     if(!lock||lock.evidence.end>story.end+lock.loc.start-lock.from+.5)continue;
     const seek=story.start+lock.loc.start-lock.from;
     if(!visible(camera,seek,seek+story.end-story.start))continue;
     matches.push({camera,seek});
    }
    if(matches.length!==1)continue;
    const {camera,seek}=matches[0];
    for(const d of archives){
     if(d.login!==camera.a.login||d.vod===camera.a.vod||d.streamId===camera.a.streamId||
        Date.parse(d.date)>=Date.parse(camera.a.date))continue;
     for(const old of d.entries){
      const event=window(d,old);
      if(!event)continue;
      for(const line of original(event.rows,story.quote)){
       const age=when-event.time-line.start;
       if(age<60||age>4*86400||line.start<event.source.radar.start||line.start>=event.source.radar.end||
          !visible(event,line.start,line.end+.18))continue;
       const key=[a.vod,camera.a.vod,d.vod,story.hour,Math.round(when/5)].join('-');
       views.push({base,story,camera,seek,event,line,key});
      }
     }
    }
   }
  }
 }
 return views.filter(p=>[p.base,p.camera,p.event].some(w=>w.source.id===id)&&
  !views.some(q=>q!==p&&q.base===p.base&&q.story===p.story));
}
module.exports={discover,narration,original,visible,context,closing};
