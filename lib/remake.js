'use strict';
const fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const {recognize}=require('./ingest');
const {matchLocal,envelope,dialogue}=require('./remake-match');
const {corroborate,compact,cornerWarnings}=require('./remake-visual');
const {segmentsFor}=require('./editor');
const {presetSettings}=require('./short-presets');
const round=n=>Math.round(n*1000)/1000;
const limit=300;
function ensure(value,message){
 if(!value)throw Error(message);
}
function required(value,name,max=500){
 ensure(typeof value==='string'&&value.trim()&&value.trim().length<=max,'Vul '+name+' in (max. '+max+' tekens).');
 return value.trim();
}
function link(value){
 if(!value)return '';
 try{return recognize(value).url;}catch{return '';}
}
function identity(source){
 return [source.attributionUrl,source.originalUrl,source.url].map(link).filter(Boolean);
}
function stamp(source){
 ensure(source&&!source.temporary&&source.file&&fs.existsSync(source.file)&&source.media?.duration>0,
  'Kies een opgeslagen bron waarvan het videobestand nog beschikbaar is.');
 const stat=fs.statSync(source.file);
 ensure(stat.isFile()&&stat.size>0,'Het lokale bestand is leeg of ontbreekt.');
 return {bytes:stat.size,modified:stat.mtimeMs,duration:source.media.duration,sha256:source.sha256||null};
}
function asset(source,request,role){
 const isReference=role==='reference';
 ensure(request?.authorized===true,isReference?'Bevestig dat je het voorbeeld lokaal mag vergelijken.':
  'Bevestig dat je het origineel met geluid mag bewerken.');
 const signature=stamp(source);
 const supplied=request.url?link(request.url):'';
 if(request.url){
  const item=supplied&&recognize(supplied);
  if(isReference)ensure(item?.platform==='TikTok','Gebruik een geldige TikTok-link.');
  else ensure(['Twitch','YouTube','Kick'].includes(item?.platform)&&['vod','clip','video'].includes(item?.kind),
   'Gebruik een bronlink naar een opname op Twitch, YouTube of Kick.');
 }
 const links=identity(source);
 if(supplied&&links.length)ensure(links.includes(supplied),'De link hoort niet bij dit lokale bestand. Controleer de bron.');
 const radar=source.radar;
 const recorded=Number.isFinite(radar?.offset)&&Number.isFinite(radar?.start)?radar.offset-radar.start:source.liveWindow?.start;
 if(!isReference&&request.origin!=null){
  ensure(Number.isFinite(request.origin)&&request.origin>=0&&request.origin<1e7&&
   (recorded==null||Math.abs(request.origin-recorded)<.001)&&Boolean(supplied||links[0]),
   'Geef de starttijd in de gekoppelde uitzending op. Bestaande tijdcodes blijven behouden.');
 }
 const origin=recorded??(!isReference?request.origin:0)??0;
 return {id:source.id,role,name:source.name,url:supplied||links[0]||'',origin:round(origin),signature,
  originMethod:recorded!=null?'recorded':!isReference&&request.origin!=null?'entered':'file',
  scope:isReference?'local-comparison':'local-edit-with-original-audio',confirmed:true,
  credit:required(request.credit,'de bronvermelding',160),permission:required(request.permission,'de toestemming per bestand')};
}
function validatePair(ref,src,reference,source){
 ensure(ref.id!==src.id&&ref.file!==src.file&&(!ref.sha256||ref.sha256!==src.sha256)&&
  (!reference.url||reference.url!==source.url),'Kies het oorspronkelijke beeld apart van het voorbeeld.');
 ensure(!src.watermarkParent&&!src.watermark&&!src.burnedCaptions&&!src.embeddedCaptions&&!src.eraseSubtitles,
  'Deze bron bevat al tekst, een markering of een beeldreparatie. Kies schoon origineel beeld.');
 ensure(ref.media.duration>=1&&ref.media.duration<=180,'Kies een voorbeeld van 1 tot 180 seconden.');
}
function linesFor(source,localLines){
 const rows=source.transcript?.length?source.transcript:localLines(source);
 return (rows||[]).filter(row=>row&&Number.isFinite(row.start)&&Number.isFinite(row.end)&&row.start>=0&&
  row.end>row.start&&row.end<=source.media.duration&&typeof row.text==='string'&&row.text.trim()&&
  !row.loopAdjusted&&!row.repetitionDetected).sort((a,b)=>a.start-b.start);
}
function searchWindow(from,duration,refLines,sourceLines){
 if(from==null&&duration>limit){
  const hits=dialogue(refLines,sourceLines).flatMap(hit=>hit.selected.map(c=>c.offset));
  ensure(hits.length,'Geef de starttijd in het origineel. Per zoekactie vergelijken we maximaal vijf minuten.');
  ensure(Math.max(...hits)-Math.min(...hits)<limit/2,'Meerdere gesprekken lijken op het voorbeeld. Geef de starttijd in het origineel.');
  from=Math.max(0,Math.floor(Math.min(...hits))-10);
 }
 from=from??0;
 ensure(Number.isFinite(from)&&from>=0&&from<duration,'Kies een begintijd binnen de bron.');
 return {start:from,duration:Math.min(limit,duration-from)};
}
const aspect=({media})=>media.width*(media.sar||1)/media.height;
async function sample(source,{start,duration},signal,spatialRate=0){
 const {run}=require('./media');
 const input=['-ss',String(start),'-t',String(duration),'-i',source.file];
 let levels=[];
 if(source.media.audio){
  const audio=await run([...input,'-vn','-ac','1','-ar','8000','-f','s16le','pipe:1'],undefined,6*1024**2,undefined,signal);
  levels=envelope(audio.data);
 }
 if(spatialRate){
  const {data}=await run([...input,'-an','-vf','fps='+spatialRate+',scale=64:48,format=gray','-f','rawvideo','pipe:1'],
   undefined,12*1024**2,undefined,signal);
  return {levels,spatial:data,aspect:aspect(source),spatialRate,frames:compact(data,spatialRate)};
 }
 const preview=await run([...input,'-an','-vf','fps=4,scale=8:6,format=gray','-f','rawvideo','pipe:1'],
  undefined,128*1024,undefined,signal);
 return {levels,frames:preview.data};
}
// A changing band of high-contrast short strokes can be burned-in subtitles
// or e.g. a score display. This is a review prompt, never permission to erase.
function captionWarnings(data,step){
 const w=270,h=480,size=w*h,bands=[];
 for(let frame=0;frame<Math.floor(data.length/size);frame++){
  let height=0;
  for(let y=36;y<h-30;y++){
   let strokes=0,first=w,last=0;
   const base=frame*size+y*w;
   for(let x=12;x<w-12;x++){
    const p=base+x;
    if(data[p]<189||data[p-1]>87)continue;
    for(let n=1;n<=6;n++)if(data[p+n]<87){
     strokes++;first=Math.min(first,x);last=x;break;
    }
   }
   height=strokes>=8&&last-first>=48?height+1:0;
   if(height!==4)continue;
   const similar=bands.find(b=>b.frame!==frame&&Math.abs(b.y-y)<7&&
    (Math.abs(b.first-first)+Math.abs(b.last-last)>8||Math.abs(b.strokes-strokes)>=3));
   if(similar)return ['Mogelijk ingebakken tekst rond '+round(similar.frame*step)+' en '+round(frame*step)+' s. Controleer het origineel.'];
   bands.push({frame,y,strokes,first,last});
  }
 }
 return [];
}
async function marks(source,{start,duration},signal){
 const fps=Math.min(2,150/duration);
 try{
  const result=await require('./media').run(['-ss',String(start),'-t',String(duration),'-i',source.file,
   '-an','-vf','fps='+fps+',scale=270:480,format=gray','-frames:v','151','-f','rawvideo','pipe:1'],
   undefined,270*480*152,undefined,signal);
  const flags=await require('./overlay-scan').review(result.data,1/fps,signal);
  return [...flags,...captionWarnings(result.data,1/fps)];
 }catch(error){
  signal.throwIfAborted();
  if(error.code==='CLIPVERSE_STORAGE')throw error;
  return ['Automatische controle niet beschikbaar. Controleer het hele fragment op beeldmerken.'];
 }
}
function context(lines,ref){
 const events=require('./narrative').scan(lines,ref.duration);
 return {speakers:[...new Set(lines.map(s=>s.speaker).filter(s=>typeof s==='string'))].slice(0,12),
  beats:events.flatMap(event=>event.narrative.beats).slice(0,24),hasTranscript:!!lines.length};
}
function reviewDraft(report,request,source,lines){
 const decisions=request.decisions;
 ensure(report.spans.length>0&&report.spans.length<=24&&Array.isArray(decisions)&&decisions.length===report.spans.length,
  'Beoordeel elk deel van het voorbeeld. De editor ondersteunt maximaal 24 delen.');
 ensure(request.clean===true,'Controleer het origineel op ingebakken tekst, beeldmerken en zichtbare reparaties.');
 const spans=report.spans.map((span,i)=>{
  const decision=decisions[i],selected=span.choices[decision?.choice];
  ensure(Number.isInteger(decision?.choice)&&selected&&decision.confirmed===true,
   'Controleer de bron voor deel '+(i+1)+'. Zonder overeenkomst is een eigen versie niet mogelijk.');
  const note=selected.confidence!=='strong'||span.choices.length>1?required(decision.note,
   'waaraan je deel '+(i+1)+' herkent',250):'';
  return {start:span.start,end:span.end,selected,alternatives:span.choices.length,confirmed:true,note,
   ...(span.boundaryReview?{boundaryReview:span.boundaryReview}:{})};
 });
 const parts=spans.map(({selected})=>({start:selected.start,end:selected.end}));
 const {start,end}=require('../public/cut-order').bounds(parts),segments=segmentsFor(parts,start,end);
 ensure(segments&&end<=source.media.duration,'De gekozen stukken overlappen of vallen buiten de opname. Zoek opnieuw.');
 const captions=lines.filter(line=>segments.some(part=>line.end>part.start&&line.start<part.end));
 ensure(captions.length<=500,'Deze montage bevat te veel tekstregels. Gebruik een korter voorbeeld.');
 const warnings=['Controleer de aanleiding, eventuele stiltes en laatste reactie. Bekijk het resultaat ook op telefoonformaat.'];
 if(!captions.length)warnings.push('Nog geen brontekst. Maak in de editor ondertitels met de originele audio.');
 if(captions.some(c=>segments.some(p=>c.start<p.start&&c.end>p.start||c.start<p.end&&c.end>p.end)))
  warnings.push('Er loopt tekst over een knip. Verleng de bron waar nodig om uitgesproken zinnen te behouden.');
 const created=new Date().toISOString();
 return {...presetSettings('viral-streamer'),id:randomUUID(),sourceId:source.id,revision:1,created,
  title:'Eigen versie · '+source.name,preset:'viral-streamer',inputMedia:source.media,creator:source.creator,
  layout:source.media.width/source.media.height<.61?'fit':'blur',hookEnabled:false,hook:'',safeZone:'tiktok',
  normalizeAudio:false,denoise:false,eraseSubtitles:false,layers:[],segments,start,end,captions,
  export:null,review:'pending',score:null,checkBeforeUse:true,warnings,explanation:'Eigen versie met gecontroleerde brondelen',
  remake:{reportId:report.id,reference:report.reference,source:report.source,window:report.window,spans,
   context:report.context,marks:report.marks,inspection:report.inspection,cleanConfirmedAt:created,
   overlayReview:report.marks.length?required(request.overlayReview,'de uitkomst van je beeldcontrole'):'',
   contribution:required(request.contribution,'je eigen redactionele bijdrage')}};
}
function register(app,{get,save,all,enqueue,localLines,inspectSourceTracks,read=sample,inspect=marks}){
 // Only use stored files. A pasted URL is a locator, never a download request.
 const running=new Set();
 const hidden=id=>!!(id&&get('mine:'+id,'mine-visibility')?.hidden);
 function checkVisible(ref,src){
  ensure(!hidden(ref)&&!hidden(src),'Deze video staat in de prullenbak. Zet hem eerst terug bij Mijn clips of kies een andere video.');
 }
 app.post('/api/remake/match',async(req,res)=>{
  const {reference:r,source:s,from}=req.body||{};
  let ref=get(r?.id,'source');
  if(!ref&&!r?.id&&r?.url){
   const url=link(r.url);
   ensure(url&&recognize(url).platform==='TikTok','Gebruik een geldige TikTok-link.');
   const matching=all('source').filter(item=>!item.temporary&&identity(item).includes(url));
   const found=matching.filter(item=>!hidden(item.id));
   if(matching.length&&!found.length)checkVisible(matching[0].id);
   ensure(found.length===1,'Selecteer ook het lokale voorbeeld bij deze link. Er wordt niets opgehaald.');
   ref=found[0];
  }
  const src=get(s?.id,'source');
  checkVisible(ref?.id,src?.id);
  // Validate both permissions before opening any media, then recheck the
  // fingerprint after a legacy source's container clock has been inspected.
  const reference=asset(ref,r,'reference'),source=asset(src,s,'source');
  if(inspectSourceTracks){
   await inspectSourceTracks(ref);
   await inspectSourceTracks(src);
   reference.signature=stamp(ref);source.signature=stamp(src);
  }
  validatePair(ref,src,reference,source);
  const key=JSON.stringify([ref.id,src.id]);
  ensure(!running.has(key),'Deze twee bestanden worden al vergeleken.');
  const refLines=linesFor(ref,localLines),sourceLines=linesFor(src,localLines);
  const window=searchWindow(from,src.media.duration,refLines,sourceLines);
  const originalLines=sourceLines.filter(l=>l.start>=window.start&&l.end<=window.start+window.duration)
   .map(l=>({...l,start:l.start-window.start,end:l.end-window.start}));
  const controller=new AbortController();
  res.once('close',()=>controller.abort());
  running.add(key);
  try{
   const report=await enqueue(async()=>{
    checkVisible(ref.id,src.id);
    const timer=setTimeout(()=>controller.abort(),180000);
    try{
     const {signal}=controller;
     signal.throwIfAborted();
     const range={start:0,duration:ref.media.duration};
     const vertical=aspect(ref)<1&&aspect(src)>1;
     const guide={...range,lines:refLines,...await read(ref,range,signal,vertical?4:0)};
     const original={...window,lines:originalLines,...await read(src,window,signal,vertical?12:0)};
     const initial=await matchLocal(guide,original,signal);
     ensure(initial.length<=47,'Te veel losse stukken. Kies een korter voorbeeld of een nauwkeuriger zoekgebied.');
     const spans=corroborate(initial,guide,original);
     ensure(spans.length<=24,'Meer dan 24 losse stukken. Kies een korter voorbeeld of een nauwkeuriger zoekgebied.');
     const choices=spans.flatMap(span=>span.choices);
     const start=choices.length?Math.min(...choices.map(c=>c.start)):window.start;
     const inspection={start,duration:choices.length?Math.max(...choices.map(c=>c.end))-start:0};
     const warnings=choices.length?[...await inspect(src,inspection,signal),...cornerWarnings(original,inspection)]:[];
     signal.throwIfAborted();
     return {id:randomUUID(),created:new Date().toISOString(),reference,source,window,spans,marks:warnings,inspection,
      context:context(refLines,guide)};
    }finally{clearTimeout(timer);}
   });
   // A source can move to the bin while the comparison is running.
   checkVisible(ref.id,src.id);
   save('remake-review',report);
   res.json(report);
  }finally{running.delete(key);}
 });
 app.get('/api/remake/recent',(_,res)=>{
  res.json(all('remake-review').filter(r=>!r.clipId&&!hidden(r.reference.id)&&!hidden(r.source.id)).sort((a,b)=>b.created.localeCompare(a.created)).slice(0,8));
 });
 app.post('/api/remake/draft',(req,res)=>{
  const report=get(req.body?.reportId,'remake-review');
  ensure(report,'Vergelijk eerst je voorbeeld met de originele opname.');
  if(report.clipId)return res.json({id:report.clipId});
  checkVisible(report.reference.id,report.source.id);
  const ref=get(report.reference.id,'source'),src=get(report.source.id,'source');
  for(const [item,record] of [[ref,report.reference],[src,report.source]]){
   ensure(JSON.stringify(stamp(item))===JSON.stringify(record.signature),'Een bestand is gewijzigd. Vergelijk opnieuw.');
  }
  validatePair(ref,src,report.reference,report.source);
  const draft=reviewDraft(report,req.body,src,linesFor(src,localLines));
  save('clip',draft);
  save('remake-review',{...report,clipId:draft.id});
  res.status(201).json({id:draft.id});
 });
}
module.exports={register,reviewDraft,searchWindow,sample,captionWarnings};
