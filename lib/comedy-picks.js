const {semanticAccent,situation,phrases,localReactions}=require('./situation');
const {relevantCut}=require('./relevance');
const comedySource=require('./source-comedy');
const intelligence=require('./highlights');
function comedyPicks(source,events,hits,existing,lines,model){
 const used=new Set(existing.flatMap(c=>phrases(c.captions||[])));
 const picks=events.length?comedySource.select(events,hits,source):[...require('./punchlines').punchlines(lines,source.media.duration,source.creator),...localReactions(lines,hits,source.media.duration)];
 picks.push(...require('./contrast').contrasts(events.length?comedySource.turns(events):lines,source.creator,source.media.duration));
 return picks.filter(c=>!phrases(c.captions).some(p=>used.has(p))&&!existing.some(k=>k.sourceId===source.id&&k.export&&intelligence.duplicate(k,c))).map(c=>{
  const suggested=!c.dialogueContrast&&situation(c.captions,source.creator,source.name);
  const title=c.kind&&!(suggested?.strength>=4)?undefined:suggested;
  const trimmed=c.kind?c:relevantCut(c);
  const bonus=(c.kind?12:0)+(c.exchange?7:0)+(trimmed!==c?6:0);
  const learningAdjustment=model(trimmed.end-trimmed.start,true,trimmed.captions,trimmed.start);
  const score=Math.min(100,learningAdjustment+Math.min(96,Math.round(42+c.score*1.6+(title?.strength||0)*3+bonus)));
  const hookAccent=semanticAccent(title?.hook||c.hook||'',source.creator,title?.hookAccent||c.hookAccent);
  return {...trimmed,...title,hookAccent,score,learningAdjustment,sourceComedy:true,components:{responseSignal:true},categories:['Funny','Reaction'],
   explanation:c.dialogueContrast?'Humorselectie · '+c.kind+' · Mogelijke vraag bij de post · '+c.prompt:c.kind?'Humorselectie · '+c.kind:c.localSpeech?'Lokale spraak en reactie in de audio.':'Opbouw en reactie rond een lachmoment.',quoteKey:c.captions.map(r=>r.text).join(' ').toLowerCase()};
 }).sort((a,b)=>b.score-a.score);
}
module.exports={comedyPicks};
