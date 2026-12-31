'use strict';
const {timedWords}=require('./short-captions');
const {validated}=require('../public/cut-order');
const {privacyRisk}=require('./privacy-cues');
const {overlap}=require('./interruptions');

const intent=/\bi (?:must|need to|have to|gotta|will|am going to|am gonna) (?:make|build|construct|create|assemble|fix|move|set up|put together) (?:a |an |this |the |my )?[a-z]{3,}/;
const setback=/^(?:oh |no |wait )?(?:get (?:this |that |it )?off (?:of )?me|let go of me|im stuck|it(?:s| is) stuck|it (?:broke|fell apart|collapsed)|i broke it|help me out)\b/;
const regret=/^(?:(?:oh|wait|bro|man|no) )*(?:what (?:did|have) (?:i|we) (?:do|done)|why did i (?:do|try) (?:this|that)|now what|how do i (?:get out|fix this)|that (?:didnt work|was a mistake))$/;
// The aligner sometimes pads a leading pronoun or trailing particle.
// Those can stay in a complete cue, never serve as evidence or as a cut.
const safe=r=>r.quality>=.7&&!r.checkText&&!r.estimated&&r.timing!=='estimated'&&Array.isArray(r.words)&&!!timedWords(r)&&
 !r.words.some((w,i)=>w.cutSound||w.checkText||w.estimated&&
  (i!==0&&i!==r.words.length-1||!/^(i|we|me|us|here|there)[.?!]?$/i.test(w.text)));
const ending=r=>typeof r.text==='string'&&/[.?!]$/.test(r.text.trim());
function sceneTitle(source,record){
 const r=source.radar;
 if(!r?.scan||!r.streamId||record?.streamId!==r.streamId||record.vod!==r.vod||record.date!==r.date)return;
 const match=/\blocked in (?:a |the )?(white )?room for ([1-9]\d{0,2}) hours\b/i.exec(record.title);
 if(match)return match[2]+' hours in a '+(match[1]?'white ':'')+'room';
}
function* proposals(rows){
 for(const [i,r] of rows.entries()){
  if(!intent.test(r.key)||!ending(r)||!safe(r)||r.end-r.start>5)continue;
  for(let k=i+1;k<rows.length&&rows[k].start-r.end<=150;k++){
   const hit=rows[k];
   if(!setback.test(hit.key)){
    // Drop a sparse ASR artefact only in omitted footage. Never treat a
    // different conversation as the attempt we were looking for.
    if(hit.quality>.55||k-i>4)break;
    continue;
   }
   const close=rows[k+1];
   if(!close||hit.start-r.end<15||close.start-hit.end<3||close.start-hit.end>16||
      !safe(hit)||!safe(close)||!ending(hit)||!ending(close)||!regret.test(close.key))break;
   const tail=Math.min(4.4,(close.start-hit.end)/2);
   yield {type:'attempt',name:r.text,beat:k,parts:[[i,i,3.8,.18],[k,k,tail,6.2],[k+1,k+1,.58,1.42]]};
   break;
  }
 }
}

// An intervening shot needs sustained motion. A hard cut, flickering
// overlay or the source timer changing by itself should not be enough.
const width=64,height=36,area=width*height;
function motion(data){
 const result=[];
 for(let offset=area;offset<data.length;offset+=area){
  let delta=0;
  for(let i=width*4;i<area-width*2;i++)if(Math.abs(data[offset+i]-data[offset+i-area])>20)delta++;
  result.push(delta/(area-width*6));
 }
 return result;
}
async function sample(source,start,duration,signal){
 const {data}=await require('./media').run(['-ss',String(start),'-skip_frame','noref','-i',source.file,
  '-t',String(duration),'-vf','fps=2:start_time=0,scale=64:36','-pix_fmt','gray','-an','-f','rawvideo','pipe:1'],
  undefined,undefined,undefined,signal);
 return data;
}
// Only trim the empty tails of the plan and the recovery. The complete
// impact, the final response and all source clocks remain unmodified.
function pace(p){
 const {segments,captions}=p;
 if((p.discovery?.kind??p.storyEdit?.kind)!=='physical-attempt'||!Array.isArray(segments)||
    ![4,5].includes(segments.length)||captions?.length!==3)return p;
 const [plan,hit,last]=captions;
 const inside=(q,s)=>q.start>=s.start&&q.end<=s.end;
 if(!inside(plan,segments[0])||!inside(hit,segments.at(-2))||!inside(last,segments.at(-1)))return p;
 const parts=segments.map((s,i)=>{
  if(i===segments.length-1)return s;
  const until=i===0?plan.end+1.65:i===segments.length-2?hit.end+2.5:s.start+2.95;
  return {...s,end:Math.min(s.end,Math.round(until*100)/100)};
 });
 if(!validated(parts,p.start,p.end,{vodEditDuration:true}))return p;
 return {...p,segments:parts};
}
function compose(p,rows,data,{blocked,insets,used}){
 const [intro,impact,outro]=p.segments;
 const origin=Math.floor(intro.start),until=Math.ceil(outro.end);
 if(!data||data.length!==(until-origin)*area*2||impact.end-impact.start<5)return;
 const changes=motion(data);
 const score=(start,end)=>{
  const m=changes.slice(Math.ceil(2*(start-origin)),Math.floor(2*(end-origin))-1);
  if(m.filter(v=>v>.065&&v<.65).length<4)return 0;
  return m.reduce((sum,d)=>sum+(d>.65?0:Math.min(d,.3)),0)/m.length;
 };
 if(!score(intro.start,intro.end)||!score(impact.start,impact.end))return;
 const shots=[],distance=impact.start-intro.end;
 // Show the build-up and the last attempt. The original, unbroken
 // collision, voice and recovery always take precedence over a bridge.
 const count=distance>=40?2:1;
 for(let k=0;k<count;k++){
  const from=intro.end+distance*k/count,until=intro.end+distance*(k+1)/count;
  let best=0,chosen;
  for(let start=Math.ceil(from+2);start+5<=until;start++){
   const end=start+3.6;
   if(rows.some(r=>r.start<end+.25&&r.end>start-.25))continue;
   const rating=score(start,end);
   if(rating<=best)continue;
   best=rating;chosen={start,end};
  }
  if(chosen)shots.push(chosen);
 }
 if(!shots.length)return;
 const segments=[intro,...shots,impact,outro];
 if(!validated(segments,p.start,p.end,{vodEditDuration:true}))return;
 for(const part of segments){
  if(blocked(part)||used.some(other=>overlap(part,other))||privacyRisk(rows,part))return;
  for(let i=Math.floor(part.start);i<part.end;i++)if(insets.has(i))return;
 }
 const cut=pace({...p,segments,checkBeforeUse:true});
 // A shortened shot still needs to show sustained movement.
 return cut.segments.slice(0,-1).every(s=>score(s.start,s.end))?cut:{...p,segments,checkBeforeUse:true};
}

// Both a new scan and the "extra moments" button pass through here.
// The additional decode is confined to a proven candidate on this file.
async function verify(picks,rows,{source,signal,blocked=()=>false,insets=new Set(),used=[],trace,read=sample}){
 if(!picks.some(p=>p.discovery?.kind==='physical-attempt'))return picks;
 const output=[];
 for(const p of picks){
  if(p.discovery?.kind!=='physical-attempt'){output.push(p);continue}
  signal.throwIfAborted();
  const start=Math.floor(p.start),duration=Math.ceil(p.end)-start;
  let checked;
  if(duration>0&&duration<=180&&start>=0&&start+duration<=source.media.duration&&
     !blocked({start:p.start,end:p.end})&&!source.radar?.muted?.some(m=>m.start<source.radar.origin+p.end&&m.end>source.radar.origin+p.start)){
   let frames;
   try{frames=await read(source,start,duration,signal)}
   catch(error){
    signal.throwIfAborted();
    if(error.name==='AbortError'||error.code==='CLIPVERSE_STORAGE')throw error;
    trace?.reject(p,'broken_scene','visual');
    continue;
   }
   signal.throwIfAborted();
   checked=compose(p,rows,frames,{blocked,insets,used});
  }
  if(checked)output.push(checked);
  else trace?.reject(p,'missing_turn');
 }
 return output;
}
module.exports={proposals,verify,sceneTitle,pace};
