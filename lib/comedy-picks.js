const {semanticAccent,situation,phrases,localReactions}=require('./situation');
const {relevantCut}=require('./relevance');
const comedySource=require('./source-comedy');
const intelligence=require('./highlights');
function comedyPicks(source,events,hits,existing,lines,model){
 const used=new Set(existing.flatMap(c=>phrases(c.captions||[])));
 const rows=events.length?comedySource.turns(events):lines;
 const picks=events.length?comedySource.select(events,hits,source):[...require('./punchlines').punchlines(lines,source.media.duration,source.creator),...localReactions(lines,hits,source.media.duration)];
 // A familiar conversation pattern alone does not demonstrate a payoff.
 const weak=[];
 for(const c of require('./contrast').contrasts(rows,source.creator,source.media.duration)){
  const after=t=>t>=c.peak&&t<c.end&&t<=c.peak+2;
  const heard=hits.some(h=>after(h.time)&&h.score>=.32);
  const marked=rows.some(r=>r.laugh&&after(r.start)&&r.start>c.peak);
  if(!heard&&!marked){weak.push(c);continue}
  picks.push({...c,score:7+(heard?3:0)+(marked?2:0)});
 }
 // Alternate detectors must not reintroduce the same rejected beat.
 const overlaps=(a,b)=>Math.min(a.end,b.end)-Math.max(a.start,b.start)>.65*Math.min(a.end-a.start,b.end-b.start);
 const rejected=existing.filter(c=>c.sourceId===source.id&&c.review==='rejected');
 return picks.filter(c=>!rejected.some(r=>overlaps(r,c))&&
  !weak.some(r=>Math.abs(r.start-c.start)<2&&overlaps(r,c))&&
  !phrases(c.captions).some(p=>used.has(p))&&!existing.some(k=>k.sourceId===source.id&&k.export&&intelligence.duplicate(k,c))).map(c=>{
  const suggested=!c.dialogueContrast&&situation(c.captions,source.creator,source.name);
  const title=c.kind&&!(suggested?.strength>=4)?undefined:suggested;
  const base=c.kind?c:relevantCut(c);
  const extended=require('./comedy-length').followUp(base,rows,hits,source.media.duration);
  const trimmed=extended!==base&&!phrases(extended.captions).some(p=>used.has(p))&&
   !existing.some(k=>k.sourceId===source.id&&k.start<extended.end&&k.end>base.end)?extended:base;
  const bonus=(c.kind?12:0)+(c.exchange?7:0)+(base!==c?6:0);
  const laughter=hits.some(h=>h.time>=trimmed.start&&h.time<trimmed.end&&h.score>=.32);
  const learningAdjustment=model(trimmed.end-trimmed.start,laughter,trimmed.captions,trimmed.start);
  const score=Math.min(100,learningAdjustment+Math.min(96,Math.round(42+c.score*1.6+(title?.strength||0)*3+bonus)));
  const hookAccent=semanticAccent(title?.hook||c.hook||'',source.creator,title?.hookAccent||c.hookAccent);
  return {...trimmed,...title,hookAccent,score,learningAdjustment,sourceComedy:true,components:{responseSignal:true,laughter},categories:['Funny','Reaction'],
   explanation:c.dialogueContrast?'Humorselectie · '+c.kind+' · Mogelijke vraag bij de post · '+c.prompt:c.kind?'Humorselectie · '+c.kind:c.localSpeech?'Lokale spraak en reactie in de audio.':'Opbouw en reactie rond een lachmoment.',quoteKey:trimmed.captions.map(r=>r.text).join(' ').toLowerCase()};
 }).sort((a,b)=>b.score-a.score);
}
module.exports={comedyPicks};
