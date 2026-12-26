'use strict';
const {cluster,discover}=require('./archive-discovery');
const {collect,segments}=require('./archive-media');
const archive=require('./archive');

function heading(t,host){
 const title=String(t||'').replace(/https?:\S+|#\S+|@\S+/gi,'').replace(/[<>{}\\]/g,'').trim().replace(/\s+/g,' ');
 if(title.length>=9&&title.length<=58&&title.split(' ').length>=2&&!/(.)\1{4}|follow me|subscribe|discord|\.com/i.test(title))return title;
 return '';
}
async function scan(name,used,count,signal,latestOnly=false,params={},services={}){
 const opts=archive.request({...params,source:name,count,latestOnly});
 return discover(opts.targets[0],opts,used,signal,services);
}
function rank(picks,anchor,offset,bias=[0,0]){
 if(!anchor)return picks;
 if(anchor.scan){
  // Use viewer clips for discovery only. A silent reveal or a much later
  // response can qualify independently of popularity or anchor overlap.
  return picks.filter(p=>p.peak+offset>=anchor.start&&p.peak+offset<anchor.end)
   .map(p=>({...p,explanation:(p.explanation||'')+' Twitch · '+(anchor.mode==='quick'?'steekproef':'archiefcontrole')+'.'}));
 }
 return picks.flatMap(p=>{
  const peak=p.peak+offset,start=p.start+offset,end=p.end+offset;
  if(peak<anchor.start||peak>anchor.end||peak-start<2||end-peak<2)return [];
  const overlap=(Math.min(end,anchor.end)-Math.max(start,anchor.start))/(end-start);
  const base=Math.round(.7*p.score+15*overlap+10*Number(!!p.components.responseSignal)+5*Math.min(1,anchor.votes/3));
  const adjustment=bias[Number(!!p.components.responseSignal)];
  const score=Math.min(100,Math.max(0,base+adjustment));
  return [{...p,score,adjustment,explanation:p.explanation+' Twitch: '+anchor.views+' views, '+anchor.votes+' overlappende clip(s).'}];
 }).sort((a,b)=>b.score-a.score);
}
function summary(a){
 const stages=[
  [a.signals,'geen duidelijke piek'],[a.cuts,'geen passende knip met aanloop en afloop'],
  [a.clear,'uitgesloten fragment of onscherp beeld'],[a.stories,'onvoldoende actie of onaf verhaal'],
  [a.proposals,'score te laag'],[a.gameplay+a.reactions,'onvoldoende gameplay of reactie'],
  [a.matched,'piek buiten kijkersclip']
 ];
 const reason=stages.find(([n])=>!n)?.[1];
 return [a.seconds+' s getest',a.signals+' pieksignalen',a.cuts+' knippen',a.clear+' na beeld- en inhoudscontrole',
  a.stories+' na verhaalcontrole',a.proposals+' voorstellen',a.gameplay+' gameplay',a.reactions+' reacties',a.matched+' binnen tijdvak',reason].filter(Boolean).join(' · ');
}
function review(c){
 return !(c.layout==='track'||c.layout==='camera'&&c.camera)||c.warnings.some(w=>/zonder duidelijke afloop|cameraranden|zwart vlak|dubbele tekst|watermerk|platformtekst|clipgrens|stilstaand beeld|zwarte beelden|aaneengesloten stilte/i.test(w));
}
// Adjust only comparable moments after several independently rated exports.
function preference(history){
 const groups=[[],[]];
 for(const c of history){
  if(!c.radar||c.trashedAt||!c.export)continue;
  const r=c.results;
  const v=r?.views>=100?(r.completion-50)/12+Math.min(1,20*r.comments/r.views):
   c.review==='approved'?2:c.review==='rejected'?-2:null;
  if(v!=null)groups[Number(!!c.components?.responseSignal)].push(v);
 }
 return groups.map(g=>g.length<3?0:Math.round(Math.max(-4,Math.min(4,g.reduce((a,b)=>a+b,0)/g.length))));
}
function focus(camera,ratio,zoom){
 const w=Math.min(1,1080/848/ratio)/zoom;
 if(!camera||w>=.99)return .5;
 const left=camera.x+camera.w/2<.5;
 const edge=left?camera.x+camera.w:1-camera.x;
 const shift=Math.min(.70,Math.max(.5,(edge+.015)/(1-w)));
 return left?shift:1-shift;
}
// An incomplete long cue cannot lend its final words to the opening.
function opening(captions,start,end){
 const stop=Math.min(end,start+3);
 return captions.flatMap(c=>{
  if(c.end<=start||c.start>=stop)return [];
  if(c.start>=start&&c.end<=stop)return [c];
  const words=c.words?.filter(w=>w.start>=start&&w.end<=stop);
  return words?.length?[{...c,start:words[0].start,end:words.at(-1).end,text:words.map(w=>w.text).join(' ')}]:[];
 });
}
function headline(captions,start,end,viewer,host){
 const first=opening(captions,start,end);
 const text=first.map(c=>c.text).join(' ').replace(/\s+/g,' ').trim();
 const context=heading(viewer,host);
 if(/\bwhy (?:are )?(?:you guys|they|you|everyone) laughing\b/i.test(text))return 'Why are they laughing?';
 if(/\bdid that count\b/i.test(text))return 'Did that count?';
 if(/\b(?:hit|on|off|check|see on) the scale\b/i.test(text))return 'Time to weigh in';
 if(/\b(?:looking|look|watch)\b/i.test(text)&&/\b(?:car accident|car crash|traffic)\b/i.test(context))return 'Watch the road';
 // A short question can borrow its subject from the source, never its outcome.
 if(/\bis (?:it|this|that) (?:any )?good\b/i.test(text)){
  const topic=context.match(/\b(ai|game|update|movie|song|skin|controller|map|build|car|mic)\b/i)?.[1];
  if(topic)return 'Is the '+(topic.toLowerCase()==='ai'?'AI':topic.toLowerCase())+' any good?';
 }
 if(/\bthere['’]s a (?:new )?setting\b/i.test(text))return 'That one setting';
 if(/\b(?:leak|address|doxx?|phone number)\b/i.test(text))return '';
 const name=text.match(/\bwho(?:['’]s| is)(?: (?:the|tf|hell|fuck))* ([A-Z][a-z]{2,14})\b/i);
 if(name&&/^[A-Z]/.test(name[1]))return 'Who’s '+name[1]+'?';
 if(/\blet me lock in\b/i.test(text)&&/\bchess\b/i.test(context))return 'Just let him play chess';
 const proposal=fromSpeech(first,start,end,host);
 if(proposal&&proposal.length<=36&&proposal.split(/\s+/).length<=7&&
    !/^(?:okay|dude|like|and|but|so|uh|um)\b|#|https:|\.mp4/i.test(proposal))return proposal;
 if(!captions.length&&/^1\s*v(?:s)?\s*[2-6]$/i.test(String(viewer||'').trim())&&host)
  return host+' in a 1v'+viewer.trim().at(-1);
 return '';
}
function fromSpeech(captions,start,end,host=''){
 const text=captions.filter(c=>c.start<end&&c.end>start).map(c=>c.text).join(' ').replace(/\s+/g,' ');
 const setup=text.match(/(?:^|[.!?]\s+)((?:she|he|they|I) (?:thinks?|thought|expects?|expected|assumes?|assumed|believes?|believed) [^.!?,]{4,29})[.!?,]/i);
 if(setup&&!/fuck|shit|https|\b(\w+)\s+\1\b/i.test(setup[1]))return setup[1][0].toUpperCase()+setup[1].slice(1)+'…';
 const kills=text.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|\d{1,2}) (kills?|eliminations?|headshots?|goals?)\b/i);
 if(kills){
  const n=Number(kills[1])||'zero one two three four five six seven eight nine ten'.split(' ').indexOf(kills[1].toLowerCase());
  const context=/\bmatch point\b/i.test(text)?' on match point':/\bovertime\b/i.test(text)?' in overtime':'';
  if(context)return n+' '+kills[2].toLowerCase()+context;
 }
 const rating=text.match(/\b(?:the |these |those )([a-z]{3,15})[,.: ]+(\d(?:\.\d)?)\b/i);
 if(rating&&/\bratings?\b/i.test(text)&&Number(rating[2])<=10)
  return 'How would you rate the '+rating[1].toLowerCase()+'?';
 const placement=text.match(/\btop (two|three|five|ten|[1-9]\d?)\b/i);
 if(placement&&/\b(?:team|squad|kills?|fight)\b/i.test(text))return 'Can they make top '+placement[1].toLowerCase()+'?';
 const clues=/\b(?:clutch|match point|overtime|win|won|boss|ace|kills?|goal|lost|loses|save|fails?|missed|knocked|broke|rage|scared|screams?|guessed|guesses|reacts|finds out|bet|beats|finally|first time|scale|challenge|round|damage|seconds?|survives?|record|caught|crashes|pulls off|almost|last|only|never|how did|no way)\b/i;
 const candidates=text.split(/(?<=[?!.])\s+/).filter(t=>t.length>=10&&t.length<=48&&clues.test(t)&&
  !/^(?:like |so |and |but |uh )|\.{2}|(.)\1{4}|fuck|shit/i.test(t)&&new Set(t.toLowerCase().split(' ')).size>=3);
 const score=t=>Number(/\d/.test(t))*3+Number(/\?|!/.test(t))*2+Number(t.toLowerCase().includes(host.toLowerCase()))*2-Math.abs(t.length-25)/15;
 const chosen=candidates.sort((a,b)=>score(b)-score(a))[0];
 if(!chosen){
  const question=text.split(/(?<=[?!.])\s+/).find(t=>/^(?:why did|how (?:did|is|can)|what just happened|did (?:he|she|you)|are you serious|who (?:just|did))\b.{2,32}\?$/i.test(t));
  if(question)return question;
  const quote=text.split(/(?<=[?!.])\s+/).filter(t=>t.length>=12&&t.length<=40&&/[?!]$/.test(t)&&
   /\b(?:really|actually|crazy|believe|insane|impossible|happened|serious|ever|what|where|why|wait|stop|look|watch|help|please|behind|run|died|dead|out|got|hit|killed|right now)\b/i.test(t)&&
   !/fuck|shit|\.\.|(.)\1{3}/i.test(t)&&new Set(t.toLowerCase().split(' ')).size>=4);
  const complete=captions.find(c=>c.start>=start&&c.end<=end&&c.quality!==null&&!(c.quality<.8)&&
   /^(?:I thought|I almost|I just|I can’t believe|I can't believe|You just|He just|She just|We just|That was)\b.{6,32}[.!?]$/i.test(c.text.trim())&&
   !/fuck|shit|\b(\w+)\s+\1\b|\.\./i.test(c.text));
  const prediction=text.match(/\bI knew (?:that )?(?:the )?([A-Z][a-z]+(?: [A-Z][a-z]+)?) (?:were|was) going to (blow it|win|lose|miss)\b/);
  if(prediction)return 'I knew '+(/s$/.test(prediction[1])?'the ':'')+prediction[1]+' would '+prediction[2];
  const direct=text.split(/(?<=[.!?])\s+/).find(line=>line.length>=15&&line.length<=40&&/[?!]$/.test(line)&&
   !/fuck|shit|https|\.\.|(.)\1{3}/i.test(line)&&new Set(line.toLowerCase().split(' ')).size>=4);
  return quote[0]||complete?.text.trim().replace(/\.$/,'')||direct||'';
 }
 const line=chosen.replace(/\.$/,'');
 return line[0].toUpperCase()+line.slice(1);
}
module.exports={opening,summary,segments,headline,preference,focus,scan,collect,cluster,rank,heading,review};
