'use strict';
const {montageCaptions,safeZone,captionPlacement,timedWords}=require('./short-captions');
const {runs,playbackDuration}=require('../public/cut-order');
const {graphic,limits,inputCount}=require('../public/layers');
const art=require('./comparison-art');

// Closed vocabulary. No arbitrary transcript strings, URLs or labels go to SVG.
const colors={red:'#fa454d',green:'#26d675',blue:'#3994ff',black:'#242333',white:'#f8fbff',yellow:'#ffd62a',
 orange:'#ff762a',purple:'#9664ff',pink:'#ff6bb3',rood:'#fa454d',groen:'#26d675',blauw:'#3994ff',
 zwart:'#242333',wit:'#f8fbff',geel:'#ffd62a',oranje:'#ff762a',paars:'#9664ff',roze:'#ff6bb3'};
const names={eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,
 nineteen:19,twenty:20,veertien:14,vijftien:15,zestien:16,zeventien:17,achttien:18,negentien:19,twintig:20};
function tokens(cue){
 const rows=cue.words?.length?cue.words:[cue];
 return rows.flatMap(row=>String(row.text||'').toLowerCase().split(/\s+/).filter(Boolean).map(s=>({
  value:s.replace(/^[“"'(]+|[”"'),.!?:;]+$/gu,'').replace(/^iphone-?/,'iphone').replace(/,(\d{3})$/,'$1'),
  stop:/[?!;]$/.test(s)||s.endsWith('.')&&!['vs.','v.'].includes(s),
  // Without word times, wait for the full spoken line before showing both choices.
  start:cue.words?.length?row.start:row.end,end:row.end
 })));
}
function subject(list,i,prior){
 const at=k=>list[k]?.value||'';
 if(['the','de','een','a','an'].includes(at(i)))i++;
 let v=at(i),kind,label;
 if(v==='i'&&at(i+1)==='phone'){i++;v='iphone';}
 if(v==='iphone'||/^iphone\d{1,2}$/.test(v)||prior==='phone'&&/^\d{1,2}$/.test(v)){
  if(v==='iphone')v=at(++i);
  const n=Number(names[v]||v.replace('iphone',''));
  if(!Number.isInteger(n)||n<1||n>99)return;
  kind='phone';label=String(n);
 }else if(prior==='phone'&&Object.hasOwn(names,v)){
  kind='phone';label=String(names[v]);
 }else if(Object.hasOwn(colors,v)){
  kind='color';label=colors[v];
 }else if(/^(?:[2-9]x[ls]|x{0,3}[ls]|medium|large|small|extra-large)$/.test(v)){
  kind='size';label=({small:'S',large:'L',medium:'M','extra-large':'XL'})[v]||v.toUpperCase();
 }else if(/^[$€]?\d{1,5}k?$/.test(v)){
  let currency=/^[$€]/.test(v)?v[0]:'';
  if(/^(dollars?|bucks?|euros?)$/.test(at(i+1))){
   const unit=at(++i).startsWith('e')?'€':'$';
   if(currency&&currency!==unit)return;
   currency=unit;
  }
  if(!currency)return;
  kind='price';label=currency+v.replace(/^[$€]/,'').toUpperCase();
 }else return;
 return {kind,label,last:i};
}
function match(list){
 for(let i=0;i<list.length-2;i++){
  const left=subject(list,i);
  if(!left)continue;
  const j=left.last+1,link=list[j]?.value;
  let next=j+1;
  if(['compared','versus','vs','v','tegen','or','of'].includes(link)){
   if(link==='compared'&&!['to','with'].includes(list[next++]?.value))continue;
  }else if(['to','naar'].includes(link)){
   if(!['from','van','upgrade','upgraded','switch','switched'].includes(list[i-1]?.value)&&left.kind!=='phone')continue;
  }else continue;
  const right=subject(list,next,left.kind);
  if(!right||left.kind!==right.kind||left.label===right.label)continue;
  if(left.kind==='size'&&/^[LS]$/.test(left.label)&&/^[LS]$/.test(right.label))continue;
  const end=list[right.last],after=list[right.last+1]?.value;
  if(['pro','plus','max','mini','million','thousand','billion','or','of','versus','vs'].includes(after))return;
  if(end.start-list[i].start>4||list.slice(i,right.last).some((t,k)=>t.stop||list[i+k+1].start-t.end>.75))continue;
  return {left,right,at:end.start,until:end.end,reason:['to','naar'].includes(link)?'before_after':'spoken_comparison'};
 }
}
const invalid=/\b(?:not|isn['’]?t|don['’]?t|never|neither|wrong|actually meant|fake|niet|geen|nooit|bedoelde)\b/i;
function unreliable(c){
 return c.manual||c.sensitive||c.privacyReview||c.blocked||c.laugh||c.music||c.uncertain||
  c.quality<.5||c.loopAdjusted||c.repetitionDetected||c.translated||c.timing==='estimated'||invalid.test(c.text)||
  (c.words?.length?!timedWords(c)||c.words.some(w=>w.estimated||w.manual||w.checkText||w.cutSound||w.uncertain):
   c.end-c.start>4);
}
function find(clip){
 const layers=clip.layers||[];
 if(clip.locks?.inserts||clip.privacyReview||clip.sensitive||clip.cutaway&&!clip.hideCutaway||
    clip.outputRatio&&clip.outputRatio!=='9:16'||clip.gameTop&&clip.layout==='camera'||
    layers.some(l=>['comparison','replay','insert'].includes(l.kind))||
    layers.length>=limits.layers||inputCount(layers)>=limits.inputs||!clip.captions?.length)return;
 const total=playbackDuration(clip),speed=clip.speed||1;
 let base=0;
 for(const part of runs(clip.segments?.length?clip.segments:[clip])){
  const cues=montageCaptions({...clip,segments:[part]});
  let words=[];
  const end=base+(part.end-part.start)/speed;
  for(const [index,cue] of cues.entries()){
   if(unreliable(cue)){words=[];continue;}
   const prev=cues[index-1],next=cues[index+1];
   if(prev&&(cue.chapterStart||prev.chapterEnd||prev.gapAfter||prev.end>cue.start+.001||
      prev.speaker!=null&&cue.speaker!=null&&prev.speaker!==cue.speaker))words=[];
   words.push(...tokens(cue));
   const pair=match(words);
   words=words.slice(-12);
   if(!pair||pair.at<cue.start-.001)continue;
   words=[];
   if(pair.left.kind==='size'&&/\b(?:small|medium|large)\b/i.test(cue.text)&&
      !/\b(?:shirt|hoodie|jacket|clothes|sweater|pants|trui|jas|broek)\b/i.test(cue.text))continue;
   // A model suffix, third option or correction in a nearby cue can
   // change what those labels mean. A quick reply deserves a clear frame.
   if(next&&next.start-cue.end<.5&&
      /^(?:pro|plus|max|mini|million|thousand|billion|or|of|versus|vs|sorry|i meant|ik bedoel)\b/i.test(next.text))continue;
   const at=base+pair.at/speed;
   const until=next&&(next.laugh||next.chapterStart||cue.chapterEnd||/[?!]$/.test(cue.text)||
    next.speaker!=null&&cue.speaker!=null&&next.speaker!==cue.speaker||
    /^(?:wow|wait|no way|what|really|seriously|wacht|wat|serieus)\b/i.test(next.text))?
    base+next.start/speed:end;
   const duration=Math.min(2.4,Math.max(1.55,(pair.until-pair.at)/speed+.85),total-at,end-at,until-at);
   if(duration<1||layers.some(l=>l.enabled!==false&&l.kind!=='sound'&&l.at<at+duration&&l.at+l.duration>at))continue;
   const zone=safeZone(clip),pad=(clip.captionSize||100)+(clip.captionOutline??8)+16;
   const cy=Math.min(1920-zone.bottom-pad+12,clip.captionBottom?1920-clip.captionBottom:captionPlacement(clip).automatic);
   for(const y of [.74,.62,.56,.8]){
    const row={kind:'comparison',id:'spoken-pair',enabled:true,at,duration,editorial_reason:pair.reason,x:.5,y,size:.18,reverse:false};
    const box=graphic.shelf(row,1080,1920,zone);
    if(!box||box.h<150||!clip.hideCaptions&&box.y<cy+pad&&box.y+box.h>cy-pad)continue;
    if(clip.hookEnabled!==false&&clip.hook&&(clip.titleY||0)+180>=box.y)continue;
    return {row,pair};
   }
  }
  base=end;
 }
}

// Original schematic illustrations, never a purported photograph of a device.
async function illustrate({kind,label},right,storage){
 const accent=right?'#ff643f':'#6d63ed';
 const text=(y,n)=>'<text x="160" y="'+y+'" font-family="Arial" font-weight="900" font-size="'+n+
  '" text-anchor="middle" fill="white" stroke="#151321" stroke-width="8" paint-order="stroke">'+label+'</text>';
 let shape;
 if(kind==='phone')shape='<rect x="76" y="12" width="168" height="296" rx="32" fill="#141420" stroke="white" stroke-width="9"/>'+
  '<rect x="86" y="22" width="148" height="276" rx="23" fill="url(#g)"/><rect x="128" y="31" width="64" height="17" rx="9" fill="#141420"/>'+text(194,100);
 else if(kind==='color')shape='<circle cx="160" cy="160" r="118" fill="'+label+'" stroke="#161522" stroke-width="21"/>'+
  '<circle cx="160" cy="160" r="118" fill="none" stroke="white" stroke-width="10"/>';
 else if(kind==='size')shape='<path d="M108 32 Q160 99 212 32 L305 86 262 160 245 149 245 286 75 286 75 149 58 160 15 86Z" fill="url(#g)" stroke="white" stroke-width="10" stroke-linejoin="round"/>'+text(184,Math.min(84,230/label.length));
 else shape='<rect x="10" y="74" width="300" height="172" rx="32" fill="url(#g)" stroke="white" stroke-width="10"/>'+text(184,Math.min(92,390/label.length));
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320"><defs><linearGradient id="g" x2="0.5" y2="1"><stop stop-color="'+accent+'"/><stop offset="1" stop-color="#18142b"/></linearGradient></defs>'+shape+'</svg>';
 const pixels=await require('sharp')(Buffer.from(svg)).ensureAlpha().raw().toBuffer();
 return {assetId:await art.store(pixels,storage),credit:'Clipverse | '+kind+' '+label,identity:true,relevant:true,cleared:true};
}
async function add(clip,storage){
 const choice=find(clip);
 if(!choice)return false;
 const {row,pair}=choice;
 row.left=await illustrate(pair.left,false,storage);
 row.right=await illustrate(pair.right,true,storage);
 if(!graphic.ready(row))return false;
 clip.layers=require('./layers').options({layers:[...clip.layers||[],row]}).layers;
 return true;
}
module.exports={find,add};
