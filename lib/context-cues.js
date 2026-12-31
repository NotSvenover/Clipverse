'use strict';
// A cutaway illustrates a particular request or subject. It is never proof
// that another person actually shared the post. All times here are seconds.
const {timedWords}=require('./short-captions');
const {runs}=require('../public/cut-order');
const clean=text=>String(text||'').toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const {unsafe}=require('./source-evidence');
const denied=/\b(?:never|not|dont|didnt|wont|cant|wouldnt|isnt|wasnt|shouldnt|no one|nobody|fake|wrong|lied|joking|rumou?r|sponsored|ad break)\b/;
const meal=/\b(?:eat|ate|eating|fries|bun|lunch|dinner|hamburger|cheeseburger|mcdonalds|wendys|kitchen|grill|cheese|order|bread|meal|food review|recipe|cooking|sandwich|beef|sell|bought|buy)\b/;
const nonName=/^(?:the|them|their|his|her|him|you|your|our|my|yourself|myself|this|that|some|every|someone|everyone|something|these|those|me|and|from|into|back|dog|cat|pets|for|who|chat|kids|children|people|them|baby|bro|dude|buddy|girl|boy|guys|boys|girls|one|two|what|here|there|his|just|first|only|himself|stream|animal)$/;
const objectNames={cat:15,kitten:15,dog:16,puppy:16,skateboard:36,basketball:32,bicycle:1};
const postWords=/\b(?:tik ?tok|tiktoks)\b/;
const request=/\b(?:get [a-z0-9]{2,20} to|(?:can|could|would|will) (?:you|he|she|[a-z0-9]{3,18})(?: please)?|i need you to|please|asking [a-z]+ to|have [a-z]+|make [a-z]+) repost (?:this|it|(?:my|our|the|this)(?: new(?:est)?| latest)? tik ?tok)\b/;
const obstruction=/\b(?:private|password|address|phone number|dm|dms|login|sign in|credit card|email|messages|deleted|sponsored)\b/;
const clock=row=>Number.isFinite(row?.start)&&Number.isFinite(row.end)&&row.start>=0&&row.end>row.start;

function target(words,i,line){
 const word=words[i].word;
 if(word==='repost'&&request.test(line)&&!obstruction.test(line)&&
    !/\b(?:instagram|tweet|twitter|facebook|youtube|discord|snapchat|someone elses|somebody elses)\b/.test(line))return {type:'post'};
 if(meal.test(line))return;
 const prev=words.slice(Math.max(0,i-5),i).map(w=>w.word).join(' ');
 if(Object.hasOwn(objectNames,word)&&/\b(?:show you|meet|look at|see|watch|check out|feed) (?:my|our|the)(?: new)?$/.test(prev))
  return {type:'object',name:word,cls:objectNames[word]};
 if(/^[a-z]{3,16}$/.test(word)&&!nonName.test(word)&&/\b(?:feed|fed|walk|check on|pet|brush)$/.test(prev))
  return {type:'pet',name:word};
}

// Place the badge on an actual aligned word inside one uninterrupted shot.
// Never concatenate the tail and head of two unrelated sentences after a cut.
function cues(clip){
 const out=[],parts=clip.segments?.length?clip.segments:[clip];
 if(unsafe(clip)||parts.some(p=>unsafe(p)||!clock(p))||(clip.speed||1)!==1)return out;
 let elapsed=0;
 for(const part of runs(parts)){
  for(const row of clip.captions||[]){
   if(!clock(row)||unsafe(row,row.timing==='aligned')||row.music||row.translated||row.timing==='estimated'||
      row.timing==='manual'||row.end<=part.start||row.start>=part.end)continue;
   const source=timedWords(row);
   if(!source||source.some(w=>unsafe(w)))continue;
   const words=source.filter(w=>w.start>=part.start&&w.end<=part.end).map(w=>({...w,word:clean(w.text)}));
   const line=words.map(w=>w.word).join(' ');
   if(denied.test(clean(row.text))||!line)continue;
   for(const [i,w] of words.entries()){
    if(w.estimated||w.confidence<.55)continue;
    const match=target(words,i,line);
    if(!match)continue;
    const before=match.type==='post'?.77:.54;
    const from=Math.max(part.start,w.start-before),duration=Math.min(part.end-from,match.type==='post'?1.98:1.9);
    const at=elapsed+from-part.start,hit=w.start-from;
    if(hit<.27||duration<1.32||duration-hit<.62||at+duration>360)continue;
    out.push({...match,at,duration,hit,from,wordAt:w.start,explicit:postWords.test(line)});
   }
  }
  elapsed+=part.end-part.start;
 }
 return out.sort((a,b)=>a.at-b.at);
}

function index(rows){
 return (Array.isArray(rows)?rows:[]).filter(clock).map(r=>({start:r.start,end:r.end,text:clean(r.text),
  blocked:!!(unsafe(r)||r.music||r.translated||r.confidence<.55||obstruction.test(clean(r.text)))})).sort((a,b)=>a.start-b.start);
}

function anchors(rows,cue,clip,blocked=()=>false){
 const post=cue.type==='post',named=cue.type==='pet';
 const local=rows.filter(s=>Math.abs(s.start-cue.wordAt)<=(post?2100:720));
 // 'repost this' needs a bridge to the same conversation about the post.
 if(post&&!cue.explicit&&!local.some(s=>!s.blocked&&Math.abs(s.start-cue.wordAt)<105&&postWords.test(s.text)))return [];
 if(post&&local.some(s=>Math.abs(s.start-cue.wordAt)<12&&/\b(?:instagram|twitter|facebook|tweet|snapchat)\b/.test(s.text)))return [];
 if(!post&&!/^[a-z]{3,16}$/.test(cue.name))return [];
 const name=new RegExp('\\b'+cue.name+'\\b');
 const direct=new RegExp('^(?:(?:hi|hey|hello|yo|good|good boy|good girl|come here|look at|how are you) )?'+cue.name+'(?: |$)|\\b'+cue.name+'$');
 const pets=/\b(?:petting|scratch|scratched|scratching|smelling|feel good|purring|purr|meow|barking|paw|tail|good boy|good girl|cat|dog|kitten|puppy|belly rub)\b/;
 const sampled=clip.segments?.length?clip.segments:[clip];
 const picks=[];
 for(const s of local){
  if(s.blocked||denied.test(s.text))continue;
  let rank,cls=cue.cls;
  if(post){
   if(s.start>=cue.wordAt||!postWords.test(s.text))continue;
   const showing=/\b(?:this tik ?tok right here|look at (?:this|my|our) tik ?tok|here is my tik ?tok|watch my tik ?tok|my latest tik ?tok|just posted (?:my|a) tik ?tok)\b/.test(s.text);
   const campaign=/\b(?:i|im|we|were)\b.*\b(?:trying|attempting|made|making)\b.*\b(?:most viewed|most viral)\b/.test(s.text);
   if(!showing&&!campaign)continue;
   const adjacent=local.filter(q=>Math.abs(s.start-q.start)<22&&!q.blocked);
   if(!adjacent.some(q=>/\brepost\b/.test(q.text)&&!denied.test(q.text)))continue;
   if(adjacent.some(q=>/\b(?:his|her|your|their|another|different|other) tik ?tok\b/.test(q.text)))continue;
   rank=(showing?5:3)+(/world record/.test(s.text)?1:0);
  }else if(named){
   const address=direct.test(s.text),check=/^(?:are )?you (?:okay|ok|good) (?:buddy|boy|girl|buddy boy)$/.test(s.text);
   if(!address&&!check||meal.test(s.text))continue;
   const nearby=local.filter(q=>Math.abs(s.start-q.start)<35&&!q.blocked);
   if(nearby.some(q=>meal.test(q.text))||!nearby.some(q=>pets.test(q.text))||
       !nearby.some(q=>direct.test(q.text)&&Math.abs(s.start-q.start)<13)||
       nearby.filter(q=>name.test(q.text)).length<2)continue;
   const cat=nearby.some(q=>/\b(?:cat|kitten|meow|purr)\b/.test(q.text));
   const dog=nearby.some(q=>/\b(?:dog|puppy|barking)\b/.test(q.text));
   if(cat&&dog)continue;
   cls=cat?15:dog?16:undefined;
   rank=(check?6:address&&pets.test(s.text)?4:2)+Number(nearby.some(q=>/\b(?:scratch|scratched|purr|paw|meow)\b/.test(q.text)));
  }else{
   if(!name.test(s.text)||!/\b(?:here is|heres|look at|meet|watch|this is|look how|show you)\b/.test(s.text)||meal.test(s.text))continue;
   rank=4;
  }
  const start=Math.max(0,s.start+(post?.1:-.04)),end=start+cue.duration;
  if(sampled.some(p=>start<p.end+.4&&end>p.start-.4)||blocked({start,end})||
     local.some(q=>q.blocked&&q.start<end+.6&&q.end>start-.6))continue;
  picks.push({start,end,rank,cls});
 }
 const result=[];
 for(const item of picks.sort((a,b)=>b.rank-a.rank||Math.abs(a.start-cue.wordAt)-Math.abs(b.start-cue.wordAt))){
  if(result.every(prev=>Math.abs(prev.start-item.start)>3))result.push(item);
  if(result.length===3)break;
 }
 return result;
}
module.exports={cues,index,anchors};
