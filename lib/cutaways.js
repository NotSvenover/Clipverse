// Local, silent cutaways. Keep paths out of editable clip documents.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const clean=t=>String(t||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const contains=(text,q)=>(' '+clean(text)+' ').includes(' '+q+' ');
function library(folder,legacy=false){
 const assets=[];
 const dirs=folder?[['local',folder]]:[
  ['personal',path.join(require('node:os').homedir(),'Desktop','CLAUGH Clips','Tussenbeelden')],
  ['local',path.join(root,'data','cutaways')]
 ];
 for(const [type,base] of [...dirs,['stock',path.join(root,'assets','cutaways')]]){
  let entries;
  try{entries=fs.readdirSync(base,{withFileTypes:true})}catch{continue}
  for(const entry of entries){
   if(!entry.isFile()||!/^[a-z0-9][a-z0-9 _-]{2,60}\.mp4$/i.test(entry.name))continue;
   const name=entry.name.slice(0,-4),tag=clean(name);
   if(!legacy&&(type==='stock'||type==='local'&&tag==='funko pop'))continue;
   const tags=type==='stock'&&tag==='cookie'?['reverse oreo','reverse cookie']: [tag];
   assets.push({id:type+':'+name,tags,file:path.join(base,entry.name)});
  }
 }
 return assets;
}
function match(text,assets){
 return assets.flatMap(a=>a.tags.map(tag=>({id:a.id,tag})))
  .filter(x=>x.tag.length>=3&&contains(text,x.tag))
  .sort((a,b)=>b.tag.length-a.tag.length)[0];
}
// A label elsewhere in the sentence is not the object of the comparison.
// Match the named object immediately after the cue, and reject ambiguity
// instead of choosing between two equally plausible local clips.
const simile=/\b(?:(?:look(?:s|ed)?|sound(?:s|ed)?|built|dressed|shaped|smells?|feels?) (?:just |exactly )?like|reminds? me of|lijkt op|klinkt als)\b/i;
function reference(cue,assets,implicit=false){
 if(cue.manual||cue.laugh||cue.music||cue.sensitive||cue.privacyReview||cue.blocked||cue.uncertain||
    cue.repetitionDetected||cue.loopAdjusted||cue.timing==='estimated'||cue.quality<.5||
    cue.words?.some(w=>w.checkText||w.cutSound||w.estimated||w.uncertain||w.manual)||
    /\b(?:not|don['’]?t|doesn['’]?t|didn['’]?t|never|neither|wrong|isn['’]?t|niet|nooit|geen)\b/i.test(cue.text))return;
 if(/\b(?:i|we|you|they|would|really) like (?:a|an)\b/i.test(cue.text))return;
 const link=cue.text.match(simile)??(implicit&&cue.text.match(/\blike (?=an? )/i));
 if(!link&&!implicit)return;
 const after=link?cue.text.slice(link.index+link[0].length):cue.text;
 const target=clean(after.split(/[.!?,;:]/)[0]).replace(/^(?:a|an|the|een|de|het) /,'');
 const choices=assets.flatMap(a=>a.tags.map(tag=>({id:a.id,tag}))).filter(x=>x.tag===target&&x.tag.length>=3);
 if(choices.length!==1||/\b(?:or|versus|vs|of)\b/i.test(after))return;
 // The existing source-clock renderer uses the first mention. Never
 // allow an earlier occurrence to move the picture ahead of the joke.
 if(link&&contains(cue.text.slice(0,link.index),target))return;
 return choices[0];
}
function clearReply(c,cue,hit){
 const next=c.captions[c.captions.indexOf(cue)+1];
 if(!next||!Number.isFinite(c.start)||!(
   next.laugh||next.chapterStart||next.speaker!=null&&cue.speaker!=null&&next.speaker!==cue.speaker||
   /^(?:what|wow|no way|wait|are you|seriously|really|wat|wacht|serieus)\b/i.test(next.text)))return true;
 const {interval}=require('../public/reaction-interval').suggest({...c,cutaway:hit});
 const reply=require('../public/cut-order').position(c.segments??[c],next.start);
 return !!interval&&(!reply.inCut||interval.at+interval.length<=reply.elapsed/(c.speed??1)+.1);
}
function illustration(c,assets=library()){
 if(c.cutaway||c.kind==='Referentiegrap'||c.kind==='Absurd voorstel')return c.cutaway;
 if(c.keepOriginalEdit||c.sensitive||c.privacyReview||c.manual||c.locked||c.protected||c.locks?.inserts||
    c.keepScreen||c.preserveScreen||c.narrative?.preserveScreen||c.dialoguePlan||c.hideCutaway)return;
 for(const [i,cue] of c.captions.entries()){
  if(cue.start<c.peak-.3||cue.end>c.end-1)continue;
  const hit=reference(cue,assets);
  if(hit&&clearReply(c,cue,hit)&&!c.captions.slice(0,i).some(r=>r.start>=c.peak-.45&&contains(r.text,hit.tag)))return hit;
 }
}
function comparisons(rows,duration,assets=library()){
 const out=[];
 for(const [i,r] of rows.entries()){
  if(!r.text||r.laugh)continue;
  const hit=reference(r,assets,true);
  if(!hit)continue;
  const prev=rows[i-1],before=rows[i-2],next=rows[i+1];
  if(!next?.text||next.laugh||next.start-r.end>1.3||r.chapterEnd||next.chapterStart||
     next.sensitive||next.privacyReview||next.blocked||next.uncertain||next.manual)continue;
  const topic=hit.tag;
  let first,stop,hook,subject,accent;
  // A comparison followed by an explanation and a return to the same image.
  if(/\b(?:built|dressed|shaped|look|looks|sound|sounds) like\b/i.test(r.text)&&prev?.text?.endsWith('?')&&r.start-prev.end<1){
   const echo=rows.slice(i+2,i+6).find(x=>x.start-r.start<10&&contains(x.text,topic));
   if(!echo)continue;
   first=prev;stop=echo;
   const reply=rows[rows.indexOf(echo)+1];
   if(reply?.text&&reply.start-echo.end<.7&&reply.end-echo.end<2&&/^(well|yeah|okay|fair)\b/i.test(reply.text))stop=reply;
   const q=clean(prev.text).split(' ').at(-1);
   if(!/^[a-z]{3,18}$/.test(q))continue;
   subject=q;hook=q==='talent'?'They asked for a talent and got a roast':'That '+q+' question got personal';
   accent=q==='talent'?'talent,roast':q;
  }else if(/\blike (?:a|an)\b/i.test(r.text)&&next.text.endsWith('?')&&rows[i+2]?.text&&
    rows[i+2].end-next.end<3&&/\b(?:my|because|mine|i am|i.m)\b/i.test(rows[i+2].text)){
   first=prev?.text&&prev.end-prev.start<=1.2&&r.start-prev.end<.35?prev:r;
   stop=rows[i+2];subject=topic;
   hook=/\bmiddle\b/i.test(next.text)?'Who picked this seating order?':'That comparison needed an explanation';
   accent=hook.includes('seating')?'seating,order':'comparison';
  }else if(before?.text&&prev?.text&&r.start-before.start<5&&
     /\b(?:why|how|what)\b/i.test(prev.text)&&clean(before.text).split(' ').filter(w=>w.length>2&&contains(prev.text,w)).length>=3&&
     /(?:serious|kidding|really|for real|no way)/i.test(next.text)){
   first=before;stop=next;subject=clean(prev.text).split(' ').find(w=>['why','how','what'].includes(w));
   hook='They found his lookalike \u{1F480}';accent='lookalike';
  }else continue;
  const start=Math.max(0,first.start-.12),end=Math.min(duration,stop.end+.88,rows[rows.indexOf(stop)+1]?.start??duration);
  const captions=rows.slice(rows.indexOf(first),rows.indexOf(stop)+1).filter(x=>x.text&&!x.laugh);
  if(end-start<5||end-start>20||r.start-start<.5||end-r.end<1.3||
     !clearReply({captions,start,end,peak:r.start},r,hit))continue;
  out.push({start,end,captions,peak:r.start,kind:'Beeldvergelijking',subject,hook,hookAccent:accent,
   turnEvidence:r.text,replyEvidence:stop.text,shareReason:'Een uitgesproken vergelijking krijgt kort een letterlijk beeld, gevolgd door de reactie.',
   strength:26,cutaway:hit});
 }
 return out;
}
async function groupShot(source,c,insert,signal){
 if(!insert||insert.at<1.6||c.start<2||!c.inputMedia||!c.captions.some(x=>/\b(?:in the middle|between you|sitting next to|front row|seating)\b/i.test(x.text)))return;
 const from=Math.max(0,c.start-7),fps=3;
 const samples=await require('./faces').track(source,c.inputMedia,from,c.start,signal,true,fps);
 const group=f=>{
  const faces=f.faces.filter(v=>v.h>.07);
  return [0.3,0.5,0.7].every(x=>faces.some(v=>Math.abs(v.x-x)<.095));
 };
 // Only use a stable stretch immediately preceding this exchange.
 let run=0;
 for(let i=(samples?.length||0)-1;i>=0;i--){
  run=group(samples[i])?run+1:0;
  if(run>=5)return {file:source,seek:from+i/fps,at:0,length:1.28};
 }
}
function placement(c,assets){
 if(!c.cutaway||c.hideCutaway||c.layout!=='blur'||c.outputRatio&&c.outputRatio!=='9:16')return;
 const {interval}=c.reactionPlan??require('../public/reaction-interval').suggest(c);
 if(!interval)return;
 const file=interval.web?require('./reaction-search').resolve(c.cutaway.id):
  (assets??library(undefined,true)).find(a=>a.id===c.cutaway.id&&a.tags.includes(c.cutaway.tag))?.file;
 if(file)return {...interval,file};
}
// Phone players may zoom a 9:16 frame to fill a taller screen. Keep embedded
// reaction text inside that crop and left of the action buttons.
function reactionBox(c,zone){
 if(!/\b(?:words?|text|caption|says|reads|writing|written)\b/i.test(c.cutaway?.description||''))return;
 const even=n=>2*Math.ceil(n/2);
 const left=even(Math.max(112,zone.left)),right=even(Math.max(248,zone.right));
 return {left,width:1080-left-right};
}
module.exports={reactionBox,library,match,comparisons,placement,groupShot,illustration};
