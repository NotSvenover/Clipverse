'use strict';
// A user override wins. Otherwise reserve every fourth turn for queued work.
function scheduler(){
 let consecutive=0;
 return (queue,ordering,active)=>{
  const live=q=>!!active.get(q.id)?.options?.fastLive;
  const priority=q=>ordering.get(q.id)?.priority??(live(q)&&consecutive<3?1:0);
  const ready=queue.filter(q=>!ordering.get(q.id)?.paused);
  const best=ready.sort((a,b)=>priority(b)-priority(a)||(consecutive>=3?Number(live(a))-Number(live(b)):0))[0];
  if(best)consecutive=live(best)?Math.min(3,consecutive+1):0;
  return best;
 };
}
function candidate({lines,hits=[],picks=[],visual=[],from,duration,breaks=[]}){
 const choices=[
  ...visual,
  ...picks.filter(p=>p.score>=50&&!p.sensitive&&!p.unresolved&&(p.storyArc||p.liveLaugh||p.components?.laughter||p.turnEvidence)).map(p=>({peak:p.peak,rank:p.score,reason:'Mogelijke reactie'})),
  ...hits.filter(h=>h.score>=.35).map(h=>({peak:h.time,rank:65+h.score*20,reason:'Mogelijk gelach'})),
  ...lines.filter(l=>/\b(no way|are you serious|you just said|what the hell|wait what|you.re kidding|bro what|that.s insane|what did you say)\b/i.test(l.text))
   .map(l=>({peak:l.start,rank:45,reason:'Verraste reactie'}))
 ];
 for(const {peak,reason,fromCue} of choices.sort((a,b)=>b.rank-a.rank)){
  if(!Number.isFinite(peak)||peak<from||peak>duration-1)continue;
  const cues=lines.filter(l=>l.start>=(fromCue??peak-14)&&l.start<=peak+5&&l.end<=duration);
  if(cues.length<2||fromCue==null&&!cues.some(l=>l.start<peak-1&&l.end>=peak-6))continue;
  const text=cues.map(l=>l.text).join(' ');
  if(new Set(text.toLowerCase().match(/[a-z]+/g)).size<(fromCue==null?8:4)||/commercial break|thanks? for watching|subscribe|sponsor|ad break|promo code|phone number|home address/i.test(text))continue;
  const start=Math.max(0,cues[0].start-.35),end=Math.min(duration,Math.max(peak+3,cues.at(-1).end+.35));
  if(end-start<6||breaks.some(b=>b.confirmed&&b.start<end&&b.end>start))continue;
  return {start,end,peak,reason,quote:(cues.find(l=>l.end>=peak)||cues.at(-1)).text.slice(0,120)};
 }
}
function expired(items,now){
 let bytes=0,count=0;
 const per=new Map();
 return [...items].sort((a,b)=>b.at-a.at).filter(r=>{
  const n=per.get(r.channel)||0;
  if(now-r.at>=86400000||n>=3||count>=12||bytes+r.bytes>1500*1024*1024)return true;
  per.set(r.channel,n+1);count++;bytes+=r.bytes;return false;
 });
}
module.exports={scheduler,candidate,expired};
