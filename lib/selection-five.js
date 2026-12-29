'use strict';
const normalize=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const tokens=s=>normalize(s).split(' ').filter(x=>x.length>2&&!/^(the|and|for|this|that|with|live|his|her|you|your|from|clips|funny|stream|twitch|shorts|video)$/.test(x));
const hour=3600000;
function topics(items,manual,now=Date.now()){
 const top=new Map();
 for(const x of items||[]){
  const age=(now-Date.parse(x.published))/hour;
  if(x.category!=='Streams'||x.retained||!(age>=0&&age<=48)||!x.creator||!x.title)continue;
  const speed=x.growthPerHour>0?x.growthPerHour:Math.max(0,x.views||0)/Math.max(1,age);
  if(speed<50)continue;
  const item={creator:x.creator,title:x.title.slice(0,120),rate:Math.round(speed),measured:x.growthPerHour>0,priority:speed/(1+age/8)};
  if((top.get(x.creator)?.priority||0)<item.priority)top.set(x.creator,item);
 }
 return [...(manual?.until>now?manual.terms:[]).map(title=>({title,manual:true})),...[...top.values()].sort((a,b)=>b.priority-a.priority).slice(0,15)];
}
function features(p){
 const lines=(p.captions||[]).filter(l=>l.end>p.start&&l.start<p.end);
 const intro=lines.filter(l=>l.start<p.start+2);
 const open=intro.map(l=>l.text).join(' ');
 const immediate=!!p.visualLead||intro.length>0&&intro[0].start-p.start<=.85&&!/^(?:um+|uh+|hey guys|welcome back|so yeah)\b/i.test(open.trim());
 const challenge=/\?|\b(?:bet|guess|dare|why|who|what|how|choose|pick|would you|prove|try not|can you)\b/i.test(open);
 const text=lines.map(l=>l.text).join(' ');
 const contrast=/\b(?:but|actually|no way|wait|instead|never|not|you said|lied|wrong|disappeared|broke|what the|can't)\b/i.test(text);
 const relatable=/\b(?:friend|mom|dad|brother|girlfriend|boyfriend|school|cookie|food|pay|money|job|haircut|birthday|dating|family)\b/i.test(text);
 const reaction=!!(p.replyEvidence||p.laughEnd||p.laughCut||p.components?.laughter||p.components?.responseSignal||p.storyArc||p.comedyReason);
 return {opening:immediate?(challenge?3:1):-3,conversation:Math.min(4,Number(challenge)+Number(contrast)+Number(relatable)+Number(!!p.shareReason)),reaction,
  reason:challenge?'Vraag of uitdaging':relatable?'Herkenbare situatie':contrast?'Onverwachte draai':'Reactie',strong:immediate&&reaction};
}
function trimOpening(p){
 const lines=p.captions||[];
 if(p.segments?.length||p.visualLead||lines.length<3||!Number.isFinite(p.peak))return p;
 const first=lines[0],skip=/^(?:uh+|um+|okay guys|alright guys|hey guys|welcome back|so yeah)[.!?, ]*$/i.test(first.text.trim());
 const next=lines[skip?1:0];
 if(next.start-p.start<.85||next.start-p.start>3||next.start>=p.peak-.6||p.end-next.start<5)return p;
 return {...p,start:next.start-.12,captions:skip?lines.slice(1):lines,openingTrimmed:true};
}
// Camera movement plus a loud answer also happens during normal meet-and-greets.
function livePayoff(p){
 const lines=(p.captions||[]).filter(l=>l.end>p.start&&l.start<p.end);
 const text=lines.map(l=>l.text).join(' ');
 if(/\b(?:mods? spam|sold (?:it )?out|promo code|link in (?:the )?chat)\b/i.test(text))return false;
 if(p.screenReaction){
  const {anchor,response,camera,screen,rise,support}=p.screenReaction;
  // Only a measured player + host response can qualify without dialogue.
  // "Just dropped" is also used to announce a new song or trailer.
  return !!(camera&&(rise||support)&&['inset','portrait','change'].includes(screen)&&
   p.viewerEvidence?.payoff&&p.viewerEvidence.context&&p.components?.responseSignal&&
   anchor>=p.start&&anchor<p.start+3&&response===p.peak&&anchor<response&&response<p.end&&
   lines.some(l=>l.start===anchor)&&lines.some(l=>l.start===response));
 }
 if(/\bjust dropped\b/i.test(text))return false;
 if(p.turnEvidence&&p.replyEvidence&&p.shareReason)return true;
 const setup=lines.filter(l=>l.start<p.start+5).map(l=>l.text).join(' ');
 if(p.storyArc&&/\b(?:play me|bet you|guess|challenge|i dare|if (?:you|i|he) (?:win|lose|fall)|beat me|try not to|without (?:laughing|looking))\b/i.test(setup))return true;
 if(p.laughCut||p.comedyReason==='Opmerking met directe tegenreactie')return true;
 const laugh=p.comedyReason==='Gelach vlak na een uitspraak'||p.laughEnd>p.peak||p.liveLaugh;
 const turn=lines.findIndex((l,i)=>i>0&&l.start>=p.peak-4&&l.start<=p.peak+4&&
  /\b(?:you just said|what (?:the hell|do you mean)|you.re lying|no way|are you serious|you broke|i never said|why would you|what did you just|you can.t be serious)\b/i.test(l.text));
 if(turn>0&&lines[turn].end<=p.end+.1&&(laugh||lines.slice(turn+1).some(l=>l.start-lines[turn].end<3&&l.end<=p.end+.1&&tokens(l.text).length>=1&&normalize(l.text).split(' ').length>=2)))return true;
 // Preserve real laughter after a setup, including visual gags without a spoken comeback.
 return !!laugh&&lines.some(l=>l.start<p.peak&&tokens(l.text).length>=3)&&
  !/\b(?:have a (?:great|good) (?:day|rest)|nice to meet you|can i get a selfie)\b/i.test(text);
}
function rank(picks,source,topics,{live=false,votes=[]}={}){
 // One live editorial vote per source and story type. Platform counters
 // are observational only. Eligibility, exclusions and matched groups are
 // evaluated upstream by evidence.selector for the chosen platform.
 const direct=new Map();
 const {quality}=require('./editorial-preferences');
 if(live)for(const v of votes){
  const key=v.sourceId||v.id;
  const verdict=quality(v);
  if(!key||!v.kind||!verdict)continue;
  const group=direct.get(v.kind)||new Map();
  const choice=verdict==='keep'?1:-1;
  group.set(key,group.has(key)&&group.get(key)!==choice?0:choice);
  direct.set(v.kind,group);
 }
 const result=[];
 for(const raw of picks){
  const p=trimOpening(raw);
  const f=features(p),words=new Set(tokens([source.creator,p.hook,...(p.captions||[]).map(c=>c.text)].join(' ')));
  const match=topics.find(t=>{
   const term=[...new Set(tokens(t.title))];
   if(t.manual)return term.length&&term.every(w=>words.has(w));
   return term.filter(w=>words.has(w)).length>=2;
  });
  const kind=p.kind||p.review4?.kind||p.comedyReason||f.reason;
  const preference=direct.has(kind)?Math.max(-3,Math.min(3,[...direct.get(kind).values()].reduce((s,v)=>s+v,0))):0;
  const audience=require('./audience-story').assess(p);
  if(audience.advice)continue;
  const lift=audience.bonus+f.opening+f.conversation+(match?2:0)+preference;
  const score=Math.min(99,Math.round(p.score+lift));
  if(!Number.isFinite(score)||p.sensitive||p.unresolved||p.end-p.start<4||p.end-p.peak<.55)continue;
  if(live&&!livePayoff(p))continue;
  if(!f.strong||score<(live?62:66))continue;
  result.push({...p,kind,score,selection5:{...f,audience,topic:match?.title,preference},explanation:[p.explanation,f.reason,match?.title].filter(Boolean).join(' · ')});
 }
 // Preserve the main score. Prefer a complete mid-length exchange on ties.
 const tie=p=>Number(p.end-p.start>=25&&p.end-p.start<=45)+Number(p.selection5.audience.resolved);
 return result.sort((a,b)=>b.score-a.score||tie(b)-tie(a));
}
module.exports={topics,features,rank,trimOpening};
