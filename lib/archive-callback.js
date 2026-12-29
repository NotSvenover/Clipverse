'use strict';
// Join evidence on the broadcast clock before copying any media. Only a
// complete repeated-attempt story can request the extra local file. It
// remains a separate edit source, never a new unit of archive coverage.
const archive=require('./archive');
const breaks=require('./interruptions');
const {scan}=require('./reveal-stories');
const {isDeepStrictEqual:same}=require('node:util');
const {createHash}=require('node:crypto');
const clock=(r,dt)=>({...r,start:r.start+dt,end:r.end+dt});
const line=(r,dt)=>({...clock(r,dt),words:r.words?.map(w=>clock(w,dt))});
const span=(s,dt)=>({...clock(s,dt),segments:s.segments?.map(p=>clock(p,dt))});
const valid=r=>r&&archive.valid(r)&&r.start>=0;
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function sameStream(a,b){
 const x=a.radar,y=b.radar;
 return x.vod===y.vod&&x.streamId&&x.streamId===y.streamId&&x.date===y.date&&
  x.group!=null&&x.group===y.group&&x.format===y.format&&a.creator===b.creator&&
  x.origin<y.origin&&x.mediaEnd<y.mediaEnd&&x.mediaEnd-y.origin>=2&&x.scan.end===y.scan.start&&
  ['height','width','fps','sar','audio'].every(k=>a.media[k]===b.media[k]);
}
function gather(anchor,record,get,read){
 if(!anchor?.radar?.scan||!record?.entries||record.vod!==anchor.radar.vod)return [];
 const windows=[];
 // A valid four-part chain has at most three 240s pauses and four
 // sentences of up to nine seconds each. Stop at any ambiguity or gap.
 let s=anchor;
 while(s&&s.radar.scan.end>=anchor.radar.scan.start-756){
  if(windows.length&&!sameStream(s,windows[0].source))break;
  let proof;
  try{proof=read(s)}catch{break}
  const options=proof.parent.options;
  if(!options?.storyMix||options.selection!=='auto'||options.range!=='story'||
     windows.length&&!same(windows[0].parent.options,options))break;
  windows.unshift({...proof,source:s});
  const previous=record.entries.filter(r=>r.scan?.end===s.radar.scan.start);
  if(previous.length!==1)break;
  s=get(previous[0].sourceId,'source');
  if(!s?.radar?.scan||s.radar.scan.end!==previous[0].scan.end)break;
 }
 return windows;
}
function timeline(windows){
 const rows=[],regions=[];
 for(const w of windows){
  const {source:s,parent}=w,r=s.radar;
  // Keep the entire utterance from its owner. A leading context word
  // from the next transcript must never replace the end of a sentence.
  for(const cue of w.rows){
   if(cue.start<r.start||cue.start>=r.end)continue;
   const next=line(cue,r.origin);
   if(rows.length&&rows.at(-1).end>next.start+.001){
    // Two ASR passes disagree at a seam. The discrepancy may only fall
    // in footage omitted by this cut, not in an included sentence.
    regions.push({start:next.start,end:rows.at(-1).end,confirmed:true,reason:'Overlappende spraak'});
   }
   rows.push(next);
  }
  for(const gap of [...(s.breaks||[]),...(parent.breaks||[]),...w.muted]){
   if(!valid(gap))return;
   regions.push(clock(gap,r.origin));
  }
 }
 return {rows,regions:breaks.merge(regions)};
}
function intervals(windows,cut){
 const start=windows[0].source.radar.origin;
 const from=start+Math.floor(cut.start-archive.context-start);
 const to=start+Math.ceil(cut.end+archive.context-start);
 if(from<start||to>windows.at(-1).source.radar.mediaEnd)return;
 let cursor=from;
 const pieces=[];
 for(const [i,{source}] of windows.entries()){
  const r=source.radar;
  const edge=i===windows.length-1?to:r.origin+Math.round(r.scan.end-r.origin);
  if(cursor<r.origin||edge>r.mediaEnd||edge<=cursor)return;
  if(i&&cut.segments.some(p=>p.start<cursor+2&&p.end>cursor-2))return;
  pieces.push({source,start:cursor-r.origin,end:edge-r.origin});
  cursor=edge;
 }
 return {from,to,pieces};
}
function plan(input,clips=[],otherSources=[]){
 if(input.length<2||input.some((w,i)=>i&&!sameStream(input[i-1].source,w.source)))return;
 const proof=timeline(input);
 if(!proof)return;
 const last=input.at(-1),end=last.source.radar,options=last.parent.options;
 const source={creator:last.source.creator,platform:'Twitch',media:{...last.source.media,duration:end.mediaEnd}};
 // Only an isolated camera is allowed. A UI or embedded video in the
 // centre of a game must never become part of this sequence.
 const trials=scan(proof.rows,{source,options});
 for(const cut of trials){
  if(cut.kind!=='last-try'||cut.peak<end.scan.start||cut.peak>=end.scan.end||cut.start>=end.scan.start||
     proof.regions.some(r=>r.confirmed&&breaks.overlap(r,cut)))continue;
  const at=input.findIndex(w=>cut.captions[0].start>=w.source.radar.scan.start&&cut.captions[0].start<w.source.radar.scan.end);
  if(at<0||at>=input.length-1)continue;
  const windows=input.slice(at);
  const bounds=intervals(windows,cut);
  if(!bounds)continue;
  const {from,to,pieces}=bounds;
  const imports=windows.map(({source:s,parent})=>({id:s.id,job:parent.id,hash:s.sha256,origin:s.radar.origin}));
  const offsets=new Map(input.map(w=>[w.source.id,w.source.radar.origin]));
  for(const s of otherSources){
   if(s?.radar?.vod===end.vod&&Number.isFinite(s.radar.origin))offsets.set(s.id,s.radar.origin);
   if(s?.callback?.vod===end.vod&&Number.isFinite(s.callback.from))offsets.set(s.id,s.callback.from);
  }
  if(clips.some(c=>offsets.has(c.sourceId)&&breaks.overlap(cut,span(c,offsets.get(c.sourceId)))))continue;
  const rows=proof.rows.filter(c=>c.start>=from&&c.end<=to).map(r=>line(r,-from));
  const regions=proof.regions.map(r=>({...r,start:Math.max(from,r.start),end:Math.min(to,r.end)})).filter(valid).map(r=>clock(r,-from));
  const pick=scan(rows,{source:{...source,media:{...source.media,duration:to-from}},options})
   .find(p=>p.kind===cut.kind&&Math.abs(p.peak+from-cut.peak)<.001&&p.segments.length===cut.segments.length&&
    p.segments.every((v,i)=>['start','end'].every(k=>Math.abs(v[k]+from-cut.segments[i][k])<.001)));
  if(!pick)continue;
  const key=hash([end.vod,end.streamId,cut.kind,Math.round(cut.peak*10)]);
  const identity=hash({imports,from,to,regions,rows,options,pick});
  return {callback:{version:1,key,identity,anchor:last.source.id,vod:end.vod,imports,from,to},pieces,
   pick,options,rows,regions};
 }
}
module.exports={plan,gather};
