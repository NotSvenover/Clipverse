'use strict';
// A narrated reversal and a short interview can carry the same story. Keep
// the entire exchange in order. A later demonstration is optional and must
// have both a verifiable connection and its own complete spoken context.
const {bounds,validated}=require('../public/cut-order');
const narrated=require('./narrated-arc');
// Same complete-story tier used for the interview and by viewer-check.
const storyScore=89;
const block=/\b(?:up next|next (?:round|question|challenge|video|sponsor)|subscribe|sponsored?|promo code|password|phone number|my address|home address|credit card|doxx?|not true|false claim|allegedly|rumou?r|just kidding|made (?:it|that) up|actually (?:no|not)|correction)\b/i;
const disputed=/\bfake\b/i;
const change=/^(?:(?:and|but|so) )?(?:(?:what|how) about (?:now|today|afterwards)|what (?:happened (?:next|then|after that)|changed|about (?:you|them) now)|and now|now what|do (?:you|they) still [^?]{3,48})\s*\?$/i;
const before=/\b(?:used to|hated|lost|failed|stopped|banned|broke|couldn.t|wouldn.t|rejected|refused|fired|kicked|complained|fought|bothered|scared|ignored|never|was|were|didn.t)\b/i;
const after=/\b(?:now|finally|never|no more|no longer|no|none|not|nothing|anymore|don.t|doesn.t|can.t|we (?:got|have|bought|won|own)|i (?:got|have|bought|won|own))\b/i;
const pivot=/\b(?:so|until|instead|but|ended up|turned (?:it|out)|in return|that.s (?:why|when)|which is why|after that|eventually|once|ever since)\b/i;
const demonstration=/\b(?:showed|revealed|shows|unveiled|showing|gave (?:them|us|his|her) (?:a )?(?:tour|look)|walked (?:us|them) through)\b/i;
const personal=/\b(?:i|i.ve|i.m|my|me|ours?|we|we.ve|us|mine)\b/i;
const stop=new Set(('this that what when where which whose after about would never could should into were they their them those these have people much wanted very there here then with back again know just only look being since been first every around before stream showed together some where from lives itself starts others still like also time because finally something once home everyone watch already thing what says actually started now today later turned talking went right entire just over also most been himself used said always decided became after them another eventually next enough before all last show video probably now every person year then whenever anymore nothing part happens doing does').split(' '));
const nouns=s=>[...new Set((s.toLowerCase().match(/[a-z]{4,}/g)||[]).filter(w=>!stop.has(w)).map(w=>w.replace(/ies$/,'y').replace(/(?<!s)s$/,'')))];
const shared=(text,keys)=>nouns(text).some(w=>keys.includes(w));
const sentence=s=>/[.!]["'”’]?$/.test(s.trim())&&!/[.]{2,}$/.test(s.trim());
const eligible=row=>row&&Number.isFinite(row.start)&&row.start>=0&&Number.isFinite(row.end)&&row.end>row.start&&
 row.text?.trim()&&!row.manual&&!row.laugh&&!row.blocked&&!row.loopAdjusted&&!row.repetitionDetected&&
 (!row.language||row.language==='en')&&!block.test(row.text)&&!(row.quality<.5);
const safe=row=>eligible(row)&&!disputed.test(row.text);
const joins=(a,b)=>a&&b&&!a.chapterEnd&&!b.chapterStart&&b.start>=a.end-.01&&b.start-a.end<.9;
const coherent=rows=>rows.every((r,i)=>safe(r)&&(!i||joins(rows[i-1],r)));
const textOf=rows=>rows.map(r=>r.text).join(' ');
const dependent=/^(?:and|so|but|it|he|she|they|we|then|also|now|that)\b/i;
const consequence=/^(?:so|therefore|consequently|as a result|in response|which is why|that['’]s why|for that reason),?\s+(?:(?:once|when|after|before)\s+)?(?:they|he|she)\b/i;
const reference=/\b(?:it|they|he|she|them|him|her|his|their)\b/i;
const terminal=/[?!.…]["'”’)]?$/;
// Across sentences a repeated action ("opened", "bought") is not a subject.
const topics=text=>nouns(text).filter(w=>!before.test(w)&&!pivot.test(w)&&
 !/(?:ed|ing)$/.test(w)&&!/^(?:made|bought|built|took|sold|kept|found|brought)$/.test(w));
const phrase=text=>text.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const closeSpeech=(a,b)=>joins(a,b)&&(b.words?.[0]?.start??b.start)-(a.words?.at(-1)?.end??a.end)<.9;
// Caption rows are display units. Reconstruct only the sentences immediately
// before the interview, without ever editing the source cues or their words.
function narration(rows,end){
 if(!safe(rows[end-1])||!sentence(rows[end-1].text))return;
 let begin=end-1;
 while(begin>0&&!terminal.test(rows[begin-1].text?.trim()||'')){
  if(end-begin>=4||!safe(rows[begin-1])||!joins(rows[begin-1],rows[begin]))return;
  begin--;
 }
 return {begin,text:textOf(rows.slice(begin,end)),start:rows[begin].start};
}
function connectedNarration(rows){
 const speakers=new Set(rows.map(r=>r.speaker).filter(s=>s!=null));
 const seen=new Set();
 return speakers.size<=1&&rows.every((r,i)=>{
  const key=phrase(r.text);
  if(!key||seen.has(key))return false;
  seen.add(key);
  return !i||closeSpeech(rows[i-1],r);
 });
}
// Require the subject of the conflict in the cause itself. A connective
// alone cannot tie two topics together, nor can a repeated sentence.
function setupFor(rows,end,links){
 const result=narration(rows,end);
 if(!result)return;
 let cause=result;
 if(!pivot.test(result.text)||!before.test(result.text)||!shared(result.text,links)){
  if(!consequence.test(result.text))return;
  cause=narration(rows,result.begin);
  if(!cause||!before.test(cause.text)||!shared(cause.text,links))return;
  const old=nouns(cause.text),added=nouns(result.text.replace(consequence,''));
  if(!shared(result.text,topics(cause.text))||!added.some(w=>!old.includes(w)))return;
 }
 const setup={...cause,text:textOf(rows.slice(cause.begin,end)),end:rows[end-1].end};
 if(!reference.test(setup.text)||!connectedNarration(rows.slice(cause.begin,end)))return;
 const context={setup,link:links.filter(w=>nouns(cause.text).includes(w))};
 const previous=narration(rows,cause.begin);
 if(!previous)return context;
 let head=previous;
 if(dependent.test(previous.text)){
  head=narration(rows,previous.begin);
  if(!head||!shared(head.text,topics(previous.text)))return context;
 }
 const simple=cause===result&&head===previous;
 const opening=simple&&head.begin===0&&head.start<.3&&/\b(?:his|her|he|she|they|them)\b/i.test(head.text);
 if(dependent.test(head.text)||!/\b[A-Z][a-z]{2,}\b/.test(head.text)||!connectedNarration(rows.slice(head.begin,end)))return context;
 if(!opening&&!shared(previous.text,simple?nouns(setup.text):topics(setup.text)))return context;
 const lead={...head,text:textOf(rows.slice(head.begin,cause.begin)),end:rows[cause.begin-1].end};
 return {...context,lead};
}
function scan(rows,options={}){
 const {offset=0}=options;
 const found=[];
 for(let i=2;i+1<rows.length;i++){
  const q=rows[i];
  if(!q.text||!change.test(q.text.trim()))continue;
  const [line,,answer]=rows.slice(i-1,i+2);
  if(![line,q,answer].every(safe)||!closeSpeech(line,q)||!closeSpeech(q,answer)||!sentence(line.text)||!sentence(answer.text)||
     !before.test(line.text)||!after.test(answer.text)||!personal.test(line.text+' '+answer.text)||
     answer.end-line.start>13||line.end-line.start>6||answer.end-answer.start<.42||
     q.speaker!=null&&(q.speaker===answer.speaker||q.speaker===line.speaker))continue;
  // The concrete thing in the answer has to occur in both the conflict
  // and its narrated cause. A generic "not anymore" can't carry this.
  const links=nouns(line.text).filter(w=>nouns(answer.text).includes(w));
  if(!links.length||!closeSpeech(rows[i-2],line))continue;
  const context=setupFor(rows,i-1,links);
  if(!context)continue;
  const {setup,link}=context;
  const lead=context.lead&&(options.episodes||answer.end-context.lead.start<=42)?context.lead:undefined;
  const first=lead||setup;
  if(!lead&&dependent.test(setup.text))continue;
  if(!lead&&!/\b[A-Z][a-z]{2,}\s+[A-Z][a-z]{2,}\b/.test(setup.text))continue;
  if(answer.end-first.start<7||!options.episodes&&answer.end-first.start>45)continue;
  const next=rows[i+2];
  if(next&&joins(answer,next)&&(phrase(next.text||'')===phrase(answer.text)||
     /^(?:but|i mean|because|just kidding|that.s not|except|actually|unless|or)\b/i.test(next.text)))continue;
  const beat=(row,role)=>({role,start:row.start+offset,end:row.end+offset});
  const beats=[...(lead?[beat(lead,'setup')]:[]),beat(setup,'stakes'),beat(line,'turn'),beat(q,'question'),beat(answer,'response')];
  const share='Het verschil tussen toen en nu';
  const report={link,setting:lead?nouns(lead.text):[],cause:nouns(setup.text).filter(w=>!link.includes(w))};
  found.push({start:first.start,end:answer.end,peak:answer.start,kind:share,shareReason:share,score:storyScore,storyArc:true,
   turnEvidence:q.text,replyEvidence:answer.text,checkBeforeUse:true,components:{responseSignal:true,laughter:false},
   viewerEvidence:{context:first.text,curiosity:q.text,payoff:answer.text,story:true,share},
   narrative:{beats,report,gaps:[],warnings:['Controleer de bron van de bewering en de volledige reactie.'],leadLimit:0,preserveScreen:true},
   explanation:'De vraag en het antwoord keren terug naar het probleem uit de aanloop.'});
 }
 return found.concat(narrated(rows,options,{eligible,disputed,joins,closeSpeech,phrase,topics,storyScore}));
}

// One bounded second listen. If more than one passage fits, do not guess.
function probe(candidate,rows){
 const info=candidate.narrative?.report;
 if(!info?.setting?.length||!info.cause?.length)return;
 const setting=info.setting.filter(w=>!info.cause.includes(w));
 if(!setting.length)return;
 let match;
 for(let i=1;i<rows.length-1;i++){
  const row=rows[i];
  if(row.start<candidate.end+6||!demonstration.test(row.text)||!shared(row.text,setting))continue;
  const index=rows.slice(i+1,i+5).findIndex(r=>safe(r)&&r.end-row.start<=14&&sentence(r.text)&&
    personal.test(r.text)&&shared(r.text,info.cause));
  if(index<0)continue;
  const endIndex=i+1+index;
  if(!coherent(rows.slice(i,endIndex+1)))continue;
  const start=Math.max(rows[i-1].start,row.start-6);
  let end=rows[endIndex].end;
  for(let k=endIndex+1;k<rows.length&&k<=endIndex+3;k++){
   if(!joins(rows[k-1],rows[k])||rows[k].end-start>26)break;
   end=rows[k].end;
   if(end-rows[endIndex].end>=4&&sentence(rows[k].text))break;
  }
  if(end-start>26||match)return;
  match={start,end,near:row.start,until:rows[endIndex].end};
 }
 return match;
}
const time=x=>Math.round(x*1000)/1000;
const seconds=(row,by)=>({...row,start:time(row.start+by),end:time(row.end+by)});
function measured(r){
 return safe(r)&&r.timing==='aligned'&&r.words?.length===r.text.trim().split(/\s+/).length&&
  r.words.every((w,i)=>w.start>=(r.words[i-1]?.end??r.start)-.001&&w.end>w.start&&w.end<=r.end+.001);
}
// A direct quote must corroborate BOTH links, not just repeat the narrator.
// The date / introduction travels with it. Never break the interview apart.
function insert(clip,probe,rows){
 const info=clip.narrative?.report;
 if(!info||clip.segments?.length||!probe||probe.start<clip.end||!clip.captions?.every(measured))return;
 const setting=info.setting.filter(w=>!info.cause.includes(w));
 const picks=[];
 for(let i=0;i<rows.length;i++){
  const cue=rows[i];
  if(!measured(cue)||!demonstration.test(cue.text)||!sentence(cue.text)||!shared(cue.text,setting)||
     Math.abs(cue.start+probe.start-probe.near)>1.3||/^(?:and|but|then|so)\b/i.test(cue.text))continue;
  for(let j=i+1;j<=i+4&&j<rows.length;j++){
   const r=rows[j];
   if(!measured(r)||!joins(rows[j-1],r)||r.end-cue.start>15||r.text.includes('?'))break;
   if(!sentence(r.text)||!personal.test(r.text)||!shared(r.text,info.cause)||Math.abs(r.end+probe.start-probe.until)>.85)continue;
   const quote=textOf(rows.slice(i+1,j+1));
   if(!shared(quote,setting)||/\b(?:not|never|hardly|don.t|isn.t|wasn.t|fake|rumou?r|could|if|probably|maybe|supposedly)\b/i.test(quote))continue;
   if(rows[j+1]&&joins(r,rows[j+1])&&/^(?:but|because|except|unless|actually|or|just kidding|that.s not)\b/i.test(rows[j+1].text))continue;
   picks.push(rows.slice(i,j+1));
  }
 }
 if(picks.length!==1)return;
 const extra=picks[0].map(c=>({...seconds(c,probe.start),words:c.words.map(w=>seconds(w,probe.start))}));
 const insert={start:extra[0].start,end:extra.at(-1).end};
 const [intro,line,question,answer]=clip.captions.slice(-4);
 if(!intro||!change.test(question.text.trim())||!shared(line.text,info.link)||!shared(answer.text,info.link)||
    !sentence(intro.text)||Math.abs(intro.end-line.start)>.12||insert.end>probe.end+.001||insert.start<probe.start||
    insert.end-insert.start<2||insert.end-insert.start+clip.end-clip.start>60)return;
 const parts=[{start:clip.start,end:line.start},insert,{start:line.start,end:clip.end}];
 const range=bounds(parts),segments=validated(parts,range.start,range.end);
 if(!segments)return;
 return {...clip,...range,segments,captions:[...clip.captions,...extra],
  narrative:{...clip.narrative,report:{...info,illustration:insert},
   beats:[...clip.narrative.beats,{...insert,role:'illustration'}]},
  warnings:[...(clip.warnings||[]),'Later bronbeeld vóór het interview geplaatst. Controleer volgorde, inhoud en overgangen.']};
}
// A related scene is only an option. Prefer the unbroken exchange unless
// the witness supplies a missing reason or consequence before the turn.
// Check both the discovery transcript and the independent second listen.
const relation=/\b(?:because|to (?:avoid|keep|prevent|make sure|protect|stop)|so (?:that |we |i |they )|otherwise|as a result|which meant|that.s why|in order to)\b/i;
const reset=/\b(?:(?:in |since |during )?(?:19|20)\d\d|(?:days?|weeks?|months?|years?) (?:earlier|later|ago)|flashback|back then|meanwhile)\b/i;
const filler=new Set(('also could really myself yours together trying makes needed going later wanted because otherwise never reason finally remember welcome meant during already someone without probably').split(' '));
function continuity(candidate,window,extra){
 const {beats,report}=candidate.narrative;
 const turn=beats.find(b=>b.role==='turn'),reply=beats.find(b=>b.role==='response');
 const span=time(window.until-window.near);
 const keep=reason=>({mode:'continuous',reason,seconds:span});
 if(!turn||!reply||!Number.isFinite(span)||span<=0||!extra?.length)return keep('unverified');
 const quote=textOf(extra.slice(1));
 if(shared(quote,report.link))return keep('early-answer');
 if(reset.test(textOf(extra))&&span>reply.end-turn.start)return keep('time-jump');
 const known=new Set([...report.cause,...report.setting,...report.link]);
 // Generic greetings or dates in the narration don't count. The new
 // detail and its link to the premise must occur in the same statement.
 const detail=extra.slice(1).some(row=>{
  if(!personal.test(row.text)||!shared(row.text,report.cause))return false;
  const reason=relation.exec(row.text);
  if(!reason)return false;
  const cause=row.text.slice(reason.index+reason[0].length).split(/[.!?]/,1)[0];
  return nouns(cause).some(w=>!known.has(w)&&!filler.has(w));
 });
 if(!detail)return keep('no-new-detail');
 return {mode:'check',reason:'new-detail',seconds:span};
}
function compare(clip,window,verified){
 const edit=insert(clip,window,verified);
 if(!edit)return;
 const piece=edit.narrative.report.illustration;
 const extra=edit.captions.slice(clip.captions.length);
 const decision=continuity(clip,{near:piece.start,until:piece.end},extra);
 if(decision.mode!=='check')return;
 edit.narrative.continuity={...decision,mode:'extended'};
 return edit;
}
// Run only once after the complete transcript is available. The selector
// must never trigger any additional work for an ordinary clip or stream.
function plan(candidates,readRows){
 const reports=candidates.filter(c=>c.narrative?.report);
 if(!reports.length)return;
 const rows=readRows();
 for(const candidate of reports){
  const search=probe(candidate,rows);
  if(!search)continue;
  const section=rows.filter(row=>row.start>=search.near&&row.end<=search.until);
  const decision=continuity(candidate,search,section);
  candidate.narrative={...candidate.narrative,search,continuity:decision};
  if(decision.mode==='continuous'){
   candidate.explanation='De vraag en het antwoord volgen direct op de aanleiding. '+({
    'early-answer':'Het extra fragment loopt vooruit op het antwoord.',
    'time-jump':'Een extra tijdsprong zou het gesprek onderbreken.',
    'no-new-detail':'Het andere fragment legt geen nieuw verband met de aanleiding.'
   }[decision.reason]||'De extra scène kon niet worden bevestigd.');
  }
 }
}
// The complete persisted transcript uses source time, including at a window
// boundary. A clipped caption list alone cannot certify the next utterance.
function withNext(candidate,rows,interruptions=[]){
 if(!candidate?.narrative?.narrated||!Array.isArray(rows)||candidate.manual||candidate.segments?.length)return candidate;
 const end=candidate.end,eps=1e-6;
 const index=rows.findIndex(c=>c.start>=end-eps);
 if(index<1)return candidate;
 const last=rows[index-1],next=rows[index];
 const locked=c=>c.manual||c.blocked||c.loopAdjusted||c.repetitionDetected||c.laugh||c.words?.some(w=>w.manual||w.blocked);
 if(!(Math.abs(last.end-end)<=eps)||last.chapterEnd||next.chapterStart||locked(last)||locked(next)||
    !(next.end>next.start)||next.start<last.end-eps||
    interruptions?.some(b=>b.confirmed&&require('./interruptions').overlap(b,{start:last.start,end:next.start+.001})))return candidate;
 return {...candidate,narrative:{...candidate.narrative,nextCueStart:next.start}};
}
module.exports={scan,probe,insert,plan,compare,continuity,withNext};
