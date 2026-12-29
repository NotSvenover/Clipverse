'use strict';
const fs=require('node:fs/promises');
const {runs}=require('../public/cut-order');
const ms=t=>Math.round(t*1000)/1000;
const decimal=n=>String(n).replace('.',',');
const missing=summary=>({evidence:'missing',summary});
const frames=n=>n===1?'1 frame':n+' frames';

// Reuse the same 270 x 480 grayscale frames already decoded for overlay review.
// A bit records only that one horizontal band has some contrast. It cannot
// establish that text is present, legible, correctly spelled or synchronized.
function contrastBands(data){
 const rows=270*20,frame=24*rows,masks=[];
 for(let i=0;i+frame<=data.length;i+=frame){
  let mask=0;
  for(let b=0;b<24;b++){
   const start=i+b*rows;
   let low=255,high=0;
   for(let j=start;j<start+rows;j++){
    const p=data[j];
    if(p<low)low=p;
    if(p>high)high=p;
    if(high-low>18){mask|=1<<b;break}
   }
  }
  masks.push(mask);
 }
 return masks;
}

// This intermediate result stays in memory. Persist only inspect()'s compact
// report. Anchor diagnostics to the filter so metadata cannot supply readings.
function measure({info,log,overlay,step,darkPanels}){
 try{
  const {duration}=info;
  const black=[],frozen=[],quiet=[];
  let freeze,meanDb=null,peakDb=null;
  for(const line of log.split(/\r?\n/)){
   let m;
   if((m=/^\[blackdetect @ [\da-fx]+\] black_start:([\d.e+-]+) black_end:([\d.e+-]+)/i.exec(line))){
    if(+m[2]>+m[1])black.push([+m[1],+m[2]]);
   }else if((m=/^\[freezedetect @ [\da-fx]+\] lavfi\.freezedetect\.freeze_(start|end): ([\d.e+-]+)/i.exec(line))){
    if(m[1]==='start')freeze=+m[2];
    else if(+m[2]>freeze){frozen.push([freeze,+m[2]]);freeze=undefined}
   }else if((m=/^\[silencedetect @ [\da-fx]+\] silence_end: ([\d.e+-]+) \| silence_duration: ([\d.e+-]+)/i.exec(line))){
    if(+m[1]>0&&+m[2]>=1.5)quiet.push([Math.max(0,+m[1]-Number(m[2])),Math.min(duration,+m[1])]);
   }else if((m=/^\[Parsed_volumedetect_\d+ @ [\da-fx]+\] (mean|max)_volume: (-?\d+(?:\.\d+)?) dB\s*$/i.exec(line))){
    if(m[1]==='mean')meanDb=+m[2];
    else peakDb=+m[2]||0;
   }
  }
  if(freeze>=0&&freeze<duration)frozen.push([freeze,duration]);
  const clocks=[[],[]];
  for(const m of log.matchAll(/^\[Parsed_(a?)showinfo_\d+ @ [\da-fx]+\] n:\s*\d+\s+pts:\s*-?\d+\s+pts_time:([\d.e+-]+)\s/gim)){
   if(Number.isFinite(+m[2]))clocks[m[1]?1:0].push(+m[2]);
  }
  return {black,frozen,quiet,meanDb,peakDb,clocks,darkPanels,step,masks:contrastBands(overlay)};
 }catch{return null}
}

function mediaChecks(result,info,scan,flag){
 const {black,frozen,quiet,meanDb,peakDb,clocks:[picture,sound],darkPanels,masks}=scan;
 const {width,height,duration,fps}=info;
 const count=masks.length;
 const fpsText=fps?' · '+decimal(fps)+' fps':'';
 result.video={evidence:'measured',width,height,fps,duration,framesSampled:count,
  black:black.length,freezes:frozen.length,darkPanels:darkPanels.length,
  summary:width+' × '+height+fpsText+' · '+decimal(duration)+' s · steekproef van '+frames(count)};
 if(!picture.length||!count)flag('video','picture-missing','missing','Beeldmeting onvolledig. Bekijk de hele MP4.');
 if(black.length)flag('video','black','measured','Controleer de zwarte beelden.',black[0][0],true);
 if(frozen.length)flag('video','freeze','measured','Controleer het stilstaande beeld.',frozen[0][0],true);
 for(const top of darkPanels)flag('video',top===12?'top-panel':'bottom-panel','measured',
  'Controleer het zwarte vlak '+(top===12?'boven':'onder')+' in beeld.',undefined,true);
 if(!info.audio){
  result.audio={evidence:'measured',present:false,summary:'De MP4 heeft geen audiospoor.'};
  return;
 }
 if(!sound.length||!Number.isFinite(meanDb)||!Number.isFinite(peakDb)){
  result.audio=missing('Geluidsniveau niet gemeten.');
  flag('audio','audio-missing','missing','Beluister de MP4. De audiometing is onvolledig.');
  return;
 }
 // These are decoded sample levels, not LUFS, true peak or proof of speech.
 result.audio={evidence:'measured',present:true,meanDb,peakDb,quiet:quiet.length,
  summary:'Piek '+decimal(peakDb)+' dBFS · gemiddeld '+decimal(meanDb)+' dBFS'};
 if(peakDb>=0)flag('audio','peak','measured','Luister bij de pieken naar mogelijke vervorming.',undefined,true);
 if(peakDb<=-43)flag('audio','low-level','measured','De hele mix is erg zacht of stil. Controleer het volume.');
 else if(quiet.length){
  const [a,b]=quiet.reduce((x,y)=>x[1]-x[0]>=y[1]-y[0]?x:y);
  if(b-a>=2.5)flag('audio','quiet','measured','Beluister de lange stilte.',a,true);
 }
 if(picture.length&&(Math.abs(picture[0]-sound[0])>.15||Math.abs(picture.at(-1)-sound.at(-1))>.15))
  flag('audio','av-clock','measured','Controleer de aansluiting van geluid en beeld aan de randen.',undefined,true);
}

// Only the generated speech styles count. A hook, explicit layer, animated
// shadow or the telephone badge ('Caption,Call') is not a subtitle.
function time(t){
 const [h,m,s]=t.split(':').map(Number);
 return 3600*h+60*m+s;
}
function cuesFrom(ass){
 if(!/^\[Events\]\s*$/m.test(ass))return null;
 const cues=[];
 for(const line of ass.split(/\r?\n/)){
  const match=/^Dialogue: \d+,([^,]+),([^,]+),(Caption|Default),,0,0,0,,(.+)$/.exec(line);
  if(!match)continue;
  const [,a,b,style,text]=match;
  const start=time(a),end=time(b);
  if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start)return null;
  const pos=/\\pos\(\d+,(\d+)\)/.exec(text);
  // Legacy Default rows use MarginV 300 on the 1920-high script.
  const y=pos?Number(pos[1]):style==='Default'?1620:null;
  cues.push({start,end,y});
 }
 return cues.sort((a,b)=>a.start-b.start);
}

function subtitleChecks(result,clip,info,scan,cues,flag){
 if(!cues){
  result.subtitles=missing('Tijdcodes van de ondertitels ontbreken.');
  flag('subtitles','ass-missing','missing','Controleer de ondertitels in de MP4. De tijdcodes zijn niet uitgelezen.');
  return;
 }
 const {duration,fps}=info;
 const disabled=clip.hideCaptions||clip.preset==='original'&&clip.layout!=='headline';
 const expected=!disabled&&clip.captions?.some(c=>c.start<clip.end&&c.end>clip.start&&c.text?.trim());
 if(!cues.length){
  result.subtitles={evidence:disabled?'disabled':'inferred',events:0,
   summary:disabled?'Ondertitels staan uit.':'Geen ondertitels in het renderbestand.'};
  if(expected)flag('subtitles','no-captions','inferred','Er is tekst, maar het ondertitelbestand bevat geen zinnen. Controleer de timing.');
  return;
 }
 let samples=0,flat=0,firstFlat;
 const margin=Math.max(.06,1/(fps||10));
 if(scan){
  const {masks,step}=scan;
  let index=0;
  // FFmpeg's fps samples are approximate. Skip cue transitions and short
  // flashes. Repeated absence of contrast is a prompt, never a pass/fail.
  for(let i=0;i<masks.length;i++){
   const t=(i+.5)*step;
   while(index<cues.length&&cues[index].end<=t)index++;
   const cue=cues[index];
   if(!cue||cue.y==null||t-margin<cue.start||t+margin>cue.end)continue;
   samples++;
   const center=Math.floor(cue.y/80);
   let contrast=false;
   for(let b=Math.max(0,center-4);b<=Math.min(23,center+2);b++)if(masks[i]&(1<<b))contrast=true;
   if(!contrast){flat++;firstFlat??=t}
  }
 }
 const events=cues.length===1?'1 tekstmoment':cues.length+' tekstmomenten';
 const contrast=samples?'contrast gemeten in '+frames(samples):'geen bruikbare beelden voor de contrastmeting';
 result.subtitles={evidence:'inferred',events:cues.length,samples,flat,
  summary:events+' · '+contrast+'. Controleer zelf de tekst en timing.'};
 // The encoder already received the cut, speed-adjusted captions. Use
 // their own clock and keep private speech out of the inspection report.
 if(!disabled&&!clip.checkedSpeech){
  const checks=[];
  for(const row of clip.captions||[]){
   if(row.manual||row.end<=clip.start||row.start>=clip.end)continue;
   const word=row.words?.find(w=>w.checkText&&!w.manual&&w.end>clip.start&&w.start<clip.end);
   if(!word&&!row.checkText&&!row.repetitionDetected&&!row.loopAdjusted)continue;
   const t=ms(Math.max(0,(word||row).start-clip.start));
   if(Number.isFinite(t)&&t<duration&&t-(checks.at(-1)??-Infinity)>=.7)checks.push(t);
  }
  if(checks.length){
   result.subtitles.listen=checks;
   flag('subtitles','speech-check','inferred',checks.length===1?'Beluister het onzekere woord.':
    'Beluister de onzekere spraak op '+checks.length+' plekken.',checks[0]);
  }
 }
 if(!samples)result.status='partial';
 if(flat>=2)flag('subtitles','low-contrast','inferred','Nauwelijks contrast op de plek van de ondertitels. Controleer of de tekst zichtbaar is.',firstFlat);
 const late=cues.find(c=>c.start>=duration||c.end>duration+margin);
 if(late)flag('subtitles','caption-tail','inferred','De laatste ondertitels lopen buiten de MP4. Controleer het einde.',Math.min(late.start,duration));
 if(scan)for(const [a,b] of scan.quiet){
  const overlap=cues.find(c=>Math.min(c.end,b)-Math.max(c.start,a)>.75);
  if(overlap){
   flag('subtitles','caption-quiet','inferred','Ondertiteling tijdens stilte. Controleer het geluid en de timing.',Math.max(a,overlap.start));
   break;
  }
 }
}

function cutChecks(result,segments,speed,captions,info,scan,flag){
 const {duration,fps}=info;
 const parts=runs(segments);
 const joins=[];
 let elapsed=0,wordCut;
 for(const [i,p] of parts.entries()){
  const start=elapsed;
  elapsed+=(p.end-p.start)/speed;
  if(i)joins.push(ms(start));
  if(wordCut!=null||!captions)continue;
  // Source words must be checked before the montage removes clipped words.
  // Never persist their text or source clock. A cut marker in one intact
  // playback run is deliberately ignored.
  for(const edge of [p.start,p.end]){
   if(captions.some(c=>c.start<edge&&c.end>edge&&c.words?.some(w=>!w.estimated&&w.start<edge-.04&&w.end>edge+.04))){
    wordCut=edge===p.start?start:elapsed;
    break;
   }
  }
 }
 const drift=ms(duration-elapsed);
 result.cuts={evidence:'inferred',joins,drift,
  summary:(joins.length===1?'1 overgang':joins.length+' overgangen')+' · duurverschil '+decimal(drift)+' s. Controleer zelf de samenhang.'};
 if(Math.abs(drift)>Math.max(.12,1/(fps||10)+.04))
  flag('cuts','duration','inferred','De MP4 wijkt af van de geplande duur. Controleer de laatste knip.',duration);
 if(wordCut!=null)flag('cuts','word-cut','inferred','Mogelijk valt de knip midden in een woord. Beluister de overgang.',wordCut);
 if(scan)for(const [kind,ranges,label] of [['black',scan.black,'zwart beeld'],['freeze',scan.frozen,'stilstaand beeld'],['quiet',scan.quiet,'stilte']]){
  const hit=joins.find(t=>ranges.some(([a,b])=>a<=t+.04&&b>=t-.04));
  if(hit!=null)flag('cuts','join-'+kind,'inferred','Controleer de overgang bij '+label+'.',hit);
 }
}

async function inspect({clip,quality,assFile,sourceSegments,speed=1,sourceCaptions,signal}){
 signal?.throwIfAborted();
 const result={revision:clip.revision,status:'measured',issues:[],warnings:[]};
 const {info,measurements:scan}=quality??{};
 function flag(area,code,evidence,message,at,existing=false){
  if(evidence==='missing')result.status='partial';
  const position=Number.isFinite(at)&&Number.isFinite(info?.duration)?ms(Math.max(0,Math.min(info.duration,at))):undefined;
  result.issues.push({area,code,evidence,message,...(position==null?{}:{at:position})});
  if(!existing)result.warnings.push((position==null?'':decimal(position)+' s · ')+message);
 }
 try{
  if(!scan)throw Error();
  mediaChecks(result,info,scan,flag);
 }catch{
  result.video=missing('Beeldmeting ontbreekt.');
  result.audio=missing('Audiometing ontbreekt.');
  flag('video','scan-missing','missing','Controleer zelf beeld en geluid. De extra MP4-meting is onvolledig.');
 }
 let cues;
 try{
  if((await fs.stat(assFile)).size<=4*1024*1024)cues=cuesFrom(await fs.readFile(assFile,{encoding:'utf8',signal}));
 }catch{signal?.throwIfAborted()}
 try{
  subtitleChecks(result,clip,info,scan,cues,flag);
 }catch{
  result.subtitles=missing('Controle van de ondertitels onvolledig.');
  flag('subtitles','subtitle-missing','missing','Controleer zelf de tekst en timing.');
 }
 try{
  const parts=sourceSegments??[{start:clip.start,end:clip.end}];
  if(!parts.length||!(speed>0&&Number.isFinite(speed))||parts.some(p=>!Number.isFinite(p.start)||!Number.isFinite(p.end)||p.start>=p.end))throw Error();
  cutChecks(result,parts,speed,sourceCaptions,info,scan,flag);
 }catch{
  result.cuts=missing('Geen betrouwbare knipgegevens.');
  flag('cuts','cuts-missing','missing','Controleer zelf de knippen en het einde van de MP4.');
 }
 signal?.throwIfAborted();
 return result;
}

module.exports={measure,inspect};
