// The canvas and the encoder share the same half-open time intervals and layout.
(()=>{
 'use strict';
 const limits={layers:24,inputs:8};
 const kinds={text:'Tekst',replay:'Herhaling',insert:'Reactiebeeld',detail:'Momentbeeld',comparison:'Vergelijking',sound:'Geluid',effect:'Beeldeffect',transition:'Overgang'};
 function layerName(row){
  if(!row.freeze)return kinds[row.kind];
  return row.editorial_reason==='source_confirmation'?'Bevestigingsvenster':'Chatbericht';
 }
 // The layer occupies finished seconds. Its source clock runs independently.
 const speeds=[.5,.75,1,1.25,1.5,2];
 const rateOf=row=>row.kind==='replay'&&speeds.includes(row.rate)?row.rate:1;
 const sourceTime=(row,elapsed)=>round(row.seek+(row.freeze?0:Math.max(0,elapsed)*rateOf(row)));
 const sourceLength=row=>row.freeze ? .12 : round(row.duration*rateOf(row));
 const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
 const round=n=>+n.toFixed(5);
 // One square per subject and one transparent square between them. The
 // browser and encoder consume the same straight-alpha pixels and positions.
 const side=320;
 const reasons={spoken_comparison:'Gesproken vergelijking',before_after:'Voor en na',identify_subjects:'Personen of voorwerpen onderscheiden'};
 function ready(row){
  return row.enabled===true&&Object.hasOwn(reasons,row.editorial_reason)&&row.left?.assetId!==row.right?.assetId&&
   [row.left,row.right].every(p=>p&&/^[a-f0-9]{64}$/.test(p.assetId)&&typeof p.credit==='string'&&
    p.credit.trim()&&p.credit.length<=160&&p.identity===true&&p.relevant===true&&p.cleared===true);
 }
 function shelf(row,w,h,zone){
  const up=n=>2*Math.ceil(n/2),down=n=>2*Math.floor(n/2);
  const left=up(w*zone.left/1080),right=down(w*(1-zone.right/1080));
  const top=up(h*Math.max(.55,zone.top/1920)),bottom=down(h*Math.min(.8,1-zone.bottom/1920));
  const unit=down(Math.min(w*row.size,(right-left)/3,bottom-top));
  if(!(unit>=2))return null;
  const x=clamp(down(w*row.x-unit*1.5+1),left,right-3*unit);
  const y=clamp(down(h*row.y-unit/2+1),top,bottom-unit);
  return {x,y,w:3*unit,h:unit};
 }
 function comparisonPixels(left,right,reverse){
  const bytes=side*side*4,out=new Uint8ClampedArray(bytes*3);
  if(left?.length!==bytes||right?.length!==bytes)return null;
  for(let i=0;i<bytes;i+=side*4){
   out.set(left.subarray(i,i+side*4),3*i);
   out.set(right.subarray(i,i+side*4),3*i+side*8);
  }
  // Rasterize a shallow arc and arrowhead once, never on a playback tick.
  function stroke(x,y,r,color){
   for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){
    if(dx*dx+dy*dy>r*r)continue;
    const offset=4*((y+dy)*side*3+side+(reverse?side-1-x-dx:x+dx));
    out.set(color,offset);
   }
  }
  for(const [radius,color] of [[13,[5,6,9,230]],[8,[255,255,255,255]]]){
   for(let x=45;x<=275;x++)stroke(x,Math.round(92+52*((x-160)/115)**2),radius,color);
   for(let d=0;d<=54;d++){
    stroke(275-d,144+Math.round(.09*d),radius,color);
    stroke(275-Math.round(.09*d),144-d,radius,color);
   }
  }
  return out;
 }
 const graphic={side,reasons,ready,shelf,pixels:comparisonPixels};
 const inputCount=layers=>layers.filter(r=>r.enabled&&(r.seek!==undefined||r.kind==='comparison')).length;
 // Use source speech on the finished clock, independent of subtitle visibility.
 // Bridge breaths so the song doesn't pump between words. Bound the number
 // of ramps for long edits and the Windows encoder command line.
 const attack=.12,tailSeconds=.42,depth=.75;
 function voiceWindows(doc,total,hasAudio,source=doc.sourceAudio){
  if(!hasAudio||source?.mute||source?.volume===0)return [];
  const offset=source?.offset||0,speed=doc.speed||1;
  if(Math.abs(offset)>=total)return [];
  const windows=[];
  let elapsed=0;
  for(const part of doc.segments?.length?doc.segments:[doc]){
   for(const cue of doc.captions||[]){
    if(cue.music||cue.silence||cue.end<=part.start||cue.start>=part.end)continue;
    const a=offset+(elapsed+Math.max(cue.start,part.start)-part.start)/speed;
    const b=offset+(elapsed+Math.min(cue.end,part.end)-part.start)/speed;
    if(b>a&&b>0&&a<total)windows.push([round(Math.max(0,a)),round(Math.min(total,b))]);
   }
   elapsed+=part.end-part.start;
  }
  // An untranscribed recording may still contain speech. Prefer a low bed.
  if(!windows.length)return [[Math.max(0,offset),total+Math.min(0,offset)]];
  const merged=[];
  for(const pair of windows.sort((a,b)=>a[0]-b[0])){
   const last=merged.at(-1);
   if(last&&pair[0]-last[1]<=attack+tailSeconds+.12)last[1]=Math.max(last[1],pair[1]);
   else merged.push(pair);
  }
  while(merged.length>32){
   let i=1;
   for(let j=2;j<merged.length;j++)if(merged[j][0]-merged[j-1][1]<merged[i][0]-merged[i-1][1])i=j;
   merged[i-1][1]=merged[i][1];merged.splice(i,1);
  }
  return merged;
 }
 function voiceGain(windows,t){
  for(const [a,b] of windows){
   if(t<a-attack)break;
   if(t<b+tailSeconds)return 1-depth*clamp(Math.min(1+(t-a)/attack,1+(b-t)/tailSeconds),0,1);
  }
  return 1;
 }
 const ducking={attack,release:tailSeconds,depth,windows:voiceWindows,gain:voiceGain};
 function span(row,total){
  const duration=round(clamp(total-row.at,0,row.duration));
  return {...row,duration,fadeIn:Math.min(duration,row.fadeIn||0),fadeOut:Math.min(duration,row.fadeOut||0)};
 }
 function box(row,w,h,sw,sh){
  const even=n=>2*Math.round(n/2);
  const factor=Math.min(w*row.size/sw,h*row.size/sh);
  const width=Math.max(2,even(sw*factor)),height=Math.max(2,even(sh*factor));
  return {x:even((w-width)*row.x),y:even((h-height)*row.y),w:width,h:height};
 }
 function previewBox(row,w,h,sw,sh,output){
  if(!output)return box(row,w,h,sw,sh);
  const rect=box(row,output.w,output.h,sw,sh);
  return {x:rect.x*w/output.w,y:rect.y*h/output.h,w:rect.w*w/output.w,h:rect.h*h/output.h};
 }
 function gain(row,elapsed){
  const t=round(elapsed-row.at);
  if(t<0||t>=row.duration)return 0;
  return (row.fadeIn?Math.min(1,t/row.fadeIn):1)*(row.fadeOut?Math.min(1,(row.duration-t)/row.fadeOut):1);
 }
 function opacity(row,elapsed){
  const t=round(elapsed-row.at)/row.duration;
  if(t<0||t>=1)return 0;
  return row.style==='in'?1-t:row.style==='out'?t:1-Math.abs(2*t-1);
 }
 // Project finished time back onto the editor's source ruler. A single
 // continuous layer can appear on both sides of a removed source interval.
 function bars(doc,from,to){
  if(!(to>from))return [];
  const speed=doc.speed||1,result=[];
  let elapsed=0;
  for(const segment of doc.segments){
   for(const row of doc.layers||[]){
    const start=Math.max(from,segment.start,segment.start+row.at*speed-elapsed);
    const end=Math.min(to,segment.end,segment.start+(row.at+row.duration)*speed-elapsed);
    if(end-start<.00001)continue;
    result.push({row,start:round(start),end:round(end)});
   }
   elapsed+=segment.end-segment.start;
  }
  const lanes=[];
  for(const item of result.sort((a,b)=>a.start-b.start)){
   const available=lanes.findIndex(end=>end<=item.start);
   item.lane=available<0?lanes.length:available;
   lanes[item.lane]=item.end;
  }
  return result;
 }
 if(typeof module!=='undefined'&&module.exports){
  module.exports={limits,layerName,speeds,sourceTime,sourceLength,box,previewBox,span,gain,opacity,bars,graphic,inputCount,ducking};
  return;
 }
 const editor=window.cvEditor;
 if(!editor)return;
 const {canvas,video}=editor;
 const stage=document.querySelector('#previewStage'),master=document.querySelector('#previewVolume');
 const root=document.createElement('details');
 root.id='cvLayers';
 root.innerHTML=[
  '<summary>Lagen en geluid <span id="cvLayerCount"></span></summary>',
  '<div class="layerStack">',
  '<small id="cvLayerSafety" role="status" class="warn"></small>',
  '<small>Tijden volgen je montage. De opname blijft intact.</small>',
  '<div class="layerBar"><label>Nieuwe laag<select id="cvLayerKind">',
  '<option value="replay">Herhaling</option><option value="text">Tekst</option><option value="insert">Reactiebeeld</option>',
  '<option value="comparison">Vergelijking met pijl</option>',
  '<option value="sound">Geluid</option><option value="effect">Beeldeffect</option>',
  '<option value="transition">Overgang</option></select></label>',
  '<button type="button" id="cvLayerAdd">Toevoegen</button></div>',
  '<button type="button" id="cvLayerHear" hidden>Geluid vergelijken</button>',
  '<fieldset id="cvLayerPicker" hidden>',
  '<legend>Kies eigen materiaal</legend><label>Lokale bibliotheek<select id="cvLayerLibrary"></select></label>',
  '<label>Of kies een bestand<input type="file" id="cvLayerFile"></label>',
  '<label>Maker of bron<input type="text" maxlength="160" id="cvLayerCredit" placeholder="Bijv. eigen opname"></label>',
  '<label class="inline"><input type="checkbox" id="cvLayerRights"> Ik mag dit materiaal gebruiken.</label>',
  '<div class="layerBar"><button type="button" id="cvLayerConfirm">Gebruiken</button>',
  '<button type="button" id="cvLayerCancel">Annuleren</button></div></fieldset>',
  '<fieldset id="cvLayerLegacy" hidden><legend>Automatisch tussenbeeld</legend>',
  '<small id="cvLayerReactionTime" role="status"></small>',
  '<small>Laat de tijd leeg voor de automatische keuze. Controleer het resultaat en de rechten vóór gebruik.</small>',
  '<div class="layerPair"><label>Start (s)<input type="number" id="cvLayerAutoAt" min="0" max="360" step="any" placeholder="Auto"></label>',
  '<label>Max. duur (s)<input type="number" id="cvLayerAutoLimit" min="0.04" max="360" step="any" placeholder="Auto"></label></div>',
  '<label class="inline"><input type="checkbox" id="cvLayerHideGroup"> Extra groepsbeeld uit</label>',
  '<button type="button" id="cvLayerReplace">Vervangen door eigen beeld</button></fieldset>',
  '<div id="cvLayerRows" aria-label="Montagelagen"></div>',
  '<div id="cvLayerEdit"></div><small role="status" id="cvLayerMessage"></small>',
  '<small>De controlepreview toont de definitieve timing, mix en uitsnede.</small></div>'
 ].join('');
 const by=id=>root.querySelector('#cvLayer'+id);
 const audioControls=document.querySelector('[data-setting="normalizeAudio"]')?.closest('details');
 if(audioControls)audioControls.before(root);
 else document.querySelector('#studioSettings').append(root);
 for(const key of ['hideCutaway','cutawayExtra']){
  const control=document.querySelector('[data-setting="'+key+'"]')?.closest('label');
  if(control)by('Legacy').append(control);
 }
 const styles={effect:{gray:'Zwart-wit',dim:'Donkerder',contrast:'Meer contrast'},
  transition:{black:'Via zwart',white:'Via wit',in:'Van zwart naar beeld',out:'Van beeld naar zwart'}};
 const message=text=>{by('Message').textContent=text||'';};
 const duration=doc=>doc.segments.reduce((n,p)=>n+(p.end-p.start),0)/(doc.speed||1);
 const clock=doc=>round(elapsedAt(sourcePosition(),doc.segments)/(doc.speed||1));
 const selectedLayer=doc=>doc.layers?.find(row=>row.id===selection);
 const videoAsset=id=>state?.sources?.find(item=>item.id===id);
 const sourceDefaults=doc=>({volume:1,mute:false,offset:0,fadeIn:doc.preset==='original'?0:.045,fadeOut:doc.preset==='original'?0:.09});
 let currentId,selection,preview,drag,picker,signature,tracks=[],busy=false,sourcePanel;
 const editingRow=(doc,row=selectedLayer(doc))=>row??doc.sourceAudio??sourceDefaults(doc);
 const editable=(doc,row)=>!doc.locks?.[row&&row.kind!=='sound'?'inserts':'audio'];
 function positioned(row,changes){
  return row.alignImageEdge&&changes.y!==undefined?{...changes,alignImageEdge:false}:changes;
 }
 function apply(doc,id,changes){
  const row=doc.layers?.find(item=>item.id===id);
  if(row){
   Object.assign(row,positioned(row,changes));
   if(row.crop===undefined)delete row.crop;
  }
  else if(!id)doc.sourceAudio={...editingRow(doc,null),...changes};
 }
 function change(update,id=selection){
  const doc=editor.activeDraft(),row=doc.layers?.find(item=>item.id===id);
  if(!editable(doc,row)){message('Ontgrendel eerst deze laag.');return;}
  preview=null;message('');
  editor.editDoc(copy=>apply(copy,id,update));
 }
 function node(tag,text,parent){
  const el=document.createElement(tag);
  if(text!=null)el.textContent=text;
  if(parent)parent.append(el);
  return el;
 }
 function action(label,fn,parent){
  const button=node('button',label,parent);
  button.type='button';button.onclick=fn;return button;
 }
 function jump(row){
  const doc=editor.activeDraft(),total=duration(doc);
  const plan=row.kind==='text'&&clipverseCaptions.contextTiming(row,total);
  // Select an opaque frame so the text is immediately legible and draggable.
  const offset=row.kind==='detail'?Math.min(row.hit+.14,row.duration*.65):Math.min(.1,row.duration/2);
  const t=Math.min(total-.001,plan?.enter?plan.from+plan.enter/100:row.at+offset);
  editor.seek(sourceAt(Math.max(0,t)*(doc.speed||1),doc.segments));
 }
 function select(id,seek=false){
  window.cvWorkbench?.select('layers');
  selection=id;preview=null;message('');closePicker();root.open=true;
  const row=selectedLayer(editor.activeDraft());
  render();
  if(seek&&row)jump(row);
  editor.drawFrame();
 }
 function reveal(){
  root.open=true;
  const panel=root.closest('.inspector');
  if(panel)panel.scrollTop+=root.getBoundingClientRect().top-panel.getBoundingClientRect().top-12;
 }
 const markers=document.querySelector('#markerTrack'),lane=node('div');
 lane.id='cvLayerTrack';lane.hidden=true;
 markers?.before(lane);
 const shortcut=action('Lagen en geluid',()=>{
  window.cvWorkbench?.select('layers');reveal();root.querySelector('summary').focus();
 });
 shortcut.disabled=true;
 document.querySelector('#sourceBounds')?.before(shortcut);
 let ruler,move;
 function timeline(doc,from,to){
  ruler={doc,from,to};
  const parts=bars(doc,from,to);
  lane.hidden=!parts.length;
  lane.replaceChildren();
  lane.style.height=30*(1+Math.max(-1,...parts.map(item=>item.lane)))+'px';
  for(const part of parts){
   const {row,start,end}=part;
   const label=layerName(row)+(rateOf(row)!==1?' '+row.rate+'×':'')+' · '+row.at.toFixed(2)+' s';
   const button=action(label,()=>{select(row.id);editor.seek(start);reveal();},lane);
   button.dataset.id=row.id;button.dataset.kind=row.kind;button.dataset.start=start;
   button.dataset.enabled=String(row.enabled);
   button.title=label+' · Sleep om de start te verplaatsen';
   button.setAttribute('aria-pressed',String(selection===row.id));
   Object.assign(button.style,{left:100*(start-from)/(to-from)+'%',width:100*(end-start)/(to-from)+'%',top:30*part.lane+2+'px'});
  }
 }
 function rulerTime(event){
  const rect=lane.getBoundingClientRect(),{doc,from,to}=ruler;
  const t=from+clamp((event.clientX-rect.left)/rect.width,0,1)*(to-from);
  return elapsedAt(t,doc.segments)/(doc.speed||1);
 }
 lane.onpointerdown=event=>{
  const target=event.target.closest('button');
  if(!target||event.button!==0||move)return;
  event.stopPropagation();
  const doc=editor.activeDraft(),row=doc.layers.find(item=>item.id===target.dataset.id);
  if(!row||!editable(doc,row))return;
  event.preventDefault();video.pause();
  move={row,doc,time:rulerTime(event),x:event.clientX,id:event.pointerId,start:+target.dataset.start};
  lane.setPointerCapture(event.pointerId);
 };
 lane.onpointermove=event=>{
  if(!move||move.id!==event.pointerId||move.doc!==editor.activeDraft()||Math.abs(event.clientX-move.x)<2&&move.next===undefined)return;
  const {doc,row}=move;
  move.next=round(clamp(row.at+rulerTime(event)-move.time,0,Math.max(0,duration(doc)-.04)));
  timeline({...doc,layers:doc.layers.map(item=>item===row?{...row,at:move.next}:item)},ruler.from,ruler.to);
 };
 lane.onpointerup=event=>{
  if(!move||move.id!==event.pointerId)return;
  const {doc,row,next,start}=move;move=null;
  if(doc!==editor.activeDraft())return;
  select(row.id);
  if(next!==undefined){change({at:next});jump(selectedLayer(editor.activeDraft()));}
  else editor.seek(start);
  reveal();
 };
 lane.onpointercancel=lane.onlostpointercapture=()=>{
  if(!move)return;
  move=null;timeline(editor.activeDraft(),ruler.from,ruler.to);
 };
 function removeLayer(id){
  const doc=editor.activeDraft(),item=doc?.layers?.find(row=>row.id===id);
  if(!item||!editable(doc,item))return;
  selection=null;closePicker();message('');
  editor.editDoc(next=>{next.layers=next.layers.filter(row=>row.id!==id);});
  by('Kind').focus({preventScroll:true});
 }
 function layerKey(event){
  if(event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey||event.target.closest('input,textarea,select,[contenteditable]'))return;
  const button=event.target.closest('button');
  const id=button?.dataset.id||button?.dataset.layerId;
  const onCanvas=event.target===canvas&&!outline.hidden;
  if(event.key==='Delete'&&(id||onCanvas||root.contains(event.target))){
   event.preventDefault();
   if(!event.repeat)removeLayer(onCanvas?selection:id);
  }else if(id&&lane.contains(button)&&['ArrowLeft','ArrowRight'].includes(event.key)){
   event.preventDefault();
   const doc=editor.activeDraft(),row=doc.layers.find(item=>item.id===id);
   if(!row||!editable(doc,row))return;
   const step=event.shiftKey?.25:1/(doc.outputFps||editor.srcInfo()?.fps||30);
   selection=id;change({at:round(clamp(row.at+(event.key==='ArrowLeft'?-step:step),0,Math.max(0,duration(doc)-.04)))});
   const focus=[...lane.children].find(el=>el.dataset.id===id)??by('Kind');
   focus.focus({preventScroll:true});
  }
 }
 for(const el of [root,canvas,lane])el.addEventListener('keydown',layerKey,true);
 function assetFor(row){
  if(row.kind==='detail')return {audio:false,duration:row.available??row.duration};
  if(row.kind==='replay')return editor.srcInfo();
  if(row.kind==='insert')return videoAsset(row.assetId)?.media;
  if(row.kind==='sound')return tracks.find(it=>it.id===row.assetId);
 }
 function cropLayer(row){
  const media=assetFor(row),id=row.id,owner=currentId;
  const asset=row.kind==='insert'&&videoAsset(row.assetId);
  const url=asset?'/api/sources/'+encodeURIComponent(asset.id)+'/video':video.getAttribute('src');
  if(!url||!media||!window.cvLayerCrop)return message('De bron is nog niet beschikbaar.');
  const key=v=>JSON.stringify([v.kind,v.id,v.assetId,v.seek,v.rate,v.duration,v.at,v.crop]);
  const start=key(row),size=[media.width,media.height];
  if(trial)endTrial(false);
  video.pause();
  const to=row.freeze?row.seek+sourceLength(row):sourceTime(row,row.duration);
  const t=clock(editor.activeDraft())-row.at;
  const at=sourceTime(row,t>=0&&t<row.duration?t:Math.min(.1,row.duration/2));
  try{
   window.cvLayerCrop.open({media,crop:row.crop,url,from:row.seek,to,at,kind:row.kind,
    load:asset&&typeof playSource==='function'?(v,status)=>playSource(v,asset,status):undefined,
    apply(crop){
     const doc=editor.activeDraft(),now=doc&&selectedLayer(doc),raw=now&&assetFor(now);
     if(!now||owner!==editor.currentClip()?.id||!editable(doc,now)||key(now)!==start||
        raw?.width!==size[0]||raw?.height!==size[1])
      throw Error('De laag is gewijzigd. Sluit dit venster en open de uitsnede opnieuw.');
     if(JSON.stringify(now.crop)===JSON.stringify(crop))return;
     change({crop},id);
     if(t<0||t>=now.duration)jump(now);
     requestAnimationFrame(()=>by('Edit').querySelector('[data-layer-field="crop"]')?.focus({preventScroll:true}));
    }
   });
  }catch(e){message(e.message);}
 }
 function canAdd(kind,doc,replace=false){
  const layers=doc.layers||[],audio=kind==='sound',usesMedia=['sound','insert','replay','comparison','detail'].includes(kind);
  if(doc.locks?.[audio?'audio':'inserts'])throw Error('Ontgrendel eerst '+(audio?'geluid':'tussenbeelden')+'.');
  if(!replace&&layers.length>=limits.layers)throw Error('Er zijn al '+limits.layers+' lagen.');
  if(!replace&&usesMedia&&inputCount(layers)>=limits.inputs)
   throw Error('Zet eerst een ander beeld- of geluidsfragment uit.');
 }
 function add(kind,asset,oldId,replaceSuggestion=false){
  const doc=editor.activeDraft(),old=doc.layers?.find(row=>row.id===oldId);
  if(oldId&&!old)throw Error('De vorige laag is gewijzigd. Kies deze opnieuw.');
  canAdd(kind,doc,Boolean(old));
  const total=duration(doc);
  if(total<.04)throw Error('Verleng eerst de montage.');
  const at=old?.at??clamp(replaceSuggestion?doc.cutawayStart??clock(doc):clock(doc),0,total-.04);
  const durationHint=old?.duration??(kind==='transition'?.4:kind==='text'?3:kind==='sound'?asset.duration:1.2);
  const row={...old,id:old?.id??crypto.randomUUID(),kind,enabled:old?.enabled??true,at:round(at),
   duration:round(Math.min(durationHint,old?durationHint:total-at,asset?.duration??Infinity))};
  if(old&&old.assetId!==asset?.id)delete row.crop;
  if(kind==='text')Object.assign(row,{label:'',text:'Jouw tekst',keepClear:true,motion:'smooth',x:.5,y:.22,size:.62,tint:clipverseCaptions.titleInks(doc.titleTint,doc).accent});
  else if(kind==='comparison'){
   const y=doc.captionBottom?1920-doc.captionBottom:clipverseCaptions.captionPlacement(doc).automatic;
   Object.assign(row,{left:{},right:{},reverse:false,editorial_reason:'spoken_comparison',
    x:round((doc.captionX||540)/1080),y:clamp(Math.round(y/19.2)/100,.55,.8),size:.22});
  }else if(styles[kind])row.style=Object.keys(styles[kind])[0];
  else{
   const sound=kind==='sound';
   if(sound)row.duck=old?.duck??true;
   Object.assign(row,{mute:old?.mute??!sound,volume:old?.volume??(sound?.35:1),fadeIn:old?.fadeIn??0,fadeOut:old?.fadeOut??0,seek:0});
   if(!sound)Object.assign(row,{size:old?.size??.6,x:old?.x??.5,y:old?.y??.5});
   if(kind==='replay'){
    const end=editor.srcInfo().duration;
    row.duration=round(Math.min(row.duration,end));
    row.seek=round(clamp(sourcePosition()-row.duration,0,end-row.duration));
   }else Object.assign(row,{assetId:asset.id,credit:asset.credit,cleared:true});
  }
  if(row.duration<.04)throw Error('Kies minstens 0,04 seconden.');
  selection=row.id;closePicker();message('');
  editor.editDoc(d=>{
   d.layers??=[];
   if(replaceSuggestion)d.hideCutaway=true;
   if(old)d.layers[d.layers.findIndex(r=>r.id===old.id)]=row;
   else d.layers.push(row);
  });
  jump(row);
 }
 function closePicker(){
  picker=null;
  by('Picker').hidden=true;by('File').value='';by('Credit').value='';by('Credit').dataset.auto='';by('Rights').checked=false;
 }
 async function pick(kind,oldId,replaceSuggestion=false){
  canAdd(kind,editor.activeDraft(),Boolean(oldId));
  if(!['insert','sound'].includes(kind)){add(kind);return;}
  closePicker();message('');
  const request=picker={kind,oldId,clip:currentId,replaceSuggestion};
  const sound=kind==='sound';
  by('Picker').hidden=false;
  by('File').accept=sound?'audio/*,.wav,.m4a,.flac,.ogg,.mp3,.aac':'video/*';
  by('Library').replaceChildren(new Option('Kies een bestand',''));
  by('Confirm').textContent=oldId||replaceSuggestion?'Vervangen':'Toevoegen';
  by('Confirm').disabled=true;
  try{
   if(sound){
    const [library,sounds]=await Promise.all([api('/api/cinematic/music'),api('/api/sounds').catch(()=>null)]);
    if(request!==picker)return;
    tracks=library;
    const good=sounds?.items.filter(row=>sounds.ratings[row.id]==='good')||[];
    if(good.length){
     const group=document.createElement('optgroup');
     group.label='Goedgekeurde geluidseffecten';
     for(const row of good){
      const option=new Option(row.id.slice(1)+' · '+row.name,'sfx:'+row.id);
      option.dataset.credit=row.artist+' · '+(row.source||row.original);
      group.append(option);
     }
     by('Library').append(group);
    }
   }
   if(request!==picker)return;
   const assets=sound?tracks.filter(t=>!t.effectId):(state.sources||[]).filter(s=>!s.temporary&&!s.trashedAt&&!s.missing&&s.media?.duration);
   for(const asset of assets)by('Library').add(new Option(asset.name||asset.title,asset.id));
  }catch{if(request===picker)message('Bibliotheek niet geladen. Je kunt een lokaal bestand kiezen.');}
  finally{if(request===picker)by('Confirm').disabled=false;}
 }
 by('Add').onclick=()=>pick(by('Kind').value).catch(e=>message(e.message));
 by('Replace').onclick=()=>{by('Kind').value='insert';pick('insert',null,true).catch(e=>message(e.message));};
 for(const [id,key] of [['AutoAt','cutawayStart'],['AutoLimit','cutawayLimit']]){
  const input=by(id);
  input.onchange=()=>{
   if(input.checkValidity())editor.editDoc(d=>{d[key]=input.value===''?null:+input.value;});
   else{input.reportValidity();input.value=editor.activeDraft()[key]??'';}
  };
 }
 by('HideGroup').onchange=()=>editor.editDoc(d=>{d.hideGroupShot=by('HideGroup').checked;});
 by('Kind').onchange=closePicker;
 by('Cancel').onclick=closePicker;
 function autoCredit(){
  const input=by('Credit'),credit=by('Library').selectedOptions[0]?.dataset.credit||'';
  if(credit||input.dataset.auto){input.value=credit;by('Rights').checked=false;}
  input.dataset.auto=credit;
 }
 by('File').onchange=()=>{by('Library').value='';autoCredit()};
 by('Library').onchange=()=>{by('File').value='';autoCredit()};
 by('Confirm').onclick=async()=>{
  if(!picker||busy)return;
  const request=picker,{kind,oldId}=request,sound=kind==='sound',credit=by('Credit').value.trim();
  const file=by('File').files[0];
  if(!by('Rights').checked||!credit)return message('Vermeld de bron en bevestig het gebruiksrecht.');
  let id=by('Library').value;
  if(!id&&!file)return message('Kies een lokaal bestand.');
  try{
   busy=true;by('Picker').disabled=by('Add').disabled=by('Kind').disabled=true;
   if(sound&&id.startsWith('sfx:')&&!file){
    const item=await api('/api/sounds/'+id.slice(4)+'/track',{method:'POST'});
    if(request!==picker||currentId!==request.clip)return;
    id=item.id;
    if(!tracks.some(t=>t.id===id))tracks.unshift(item);
   }else if(file){
    message('Bestand lokaal controleren…');
    const body=new FormData();
    body.append(sound?'music':'video',file);
    if(sound)body.append('use','effect');
    else{body.append('authorized','yes');body.append('reuse','yes');}
    const item=await api(sound?'/api/cinematic/music':'/api/sources',{method:'POST',body});
    id=item.id;
    if(sound)tracks.unshift(item);else await refresh();
   }
   if(request!==picker||currentId!==request.clip)return;
   const asset=sound?tracks.find(t=>t.id===id):videoAsset(id)?.media;
   if(!asset?.duration)throw Error('Bestand ontbreekt. Open de bibliotheek opnieuw.');
   add(kind,{id,credit,duration:asset.duration},oldId,request.replaceSuggestion);
  }catch(e){if(picker===request)message(e.message);}
  finally{busy=false;by('Picker').disabled=by('Add').disabled=by('Kind').disabled=false;}
 };
 async function importPicture(file){
  if(!file||!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>8*1024**2)
   throw Error('Kies een PNG, JPEG of WebP tot 8 MiB.');
  const image=await createImageBitmap(file);
  try{
   const tile=node('canvas');tile.width=tile.height=side;
   const ctx=tile.getContext('2d',{willReadFrequently:true});
   // Fit the painted area, so unequal transparent margins do not make
   // one cutout look much smaller. Preserve each image's aspect ratio.
   const scale=side/Math.max(image.width,image.height);
   ctx.drawImage(image,0,0,image.width*scale,image.height*scale);
   const alpha=ctx.getImageData(0,0,side,side).data;
   let x0=side,y0=side,x1=0,y1=0;
   for(let y=0;y<side;y++)for(let x=0;x<side;x++){
    if(alpha[4*(y*side+x)+3]<8)continue;
    x0=Math.min(x,x0);x1=Math.max(x+1,x1);y0=Math.min(y,y0);y1=Math.max(y+1,y1);
   }
   if(x1<=x0||y1<=y0)throw Error('Kies een zichtbaar beeld.');
   const w=x1-x0,h=y1-y0,f=side/Math.max(w,h);
   ctx.clearRect(0,0,side,side);
   ctx.drawImage(image,x0/scale,y0/scale,w/scale,h/scale,(side-w*f)/2,(side-h*f)/2,w*f,h*f);
   const pixels=ctx.getImageData(0,0,side,side).data;
   let binary='';
   for(let i=0;i<pixels.length;i+=16384)binary+=String.fromCharCode(...pixels.subarray(i,i+16384));
   return await post('/api/comparison-art',{rgba:btoa(binary)});
  }finally{image.close();}
 }
 function pictureFields(fields,row,key,title){
  const part=row[key]||{},group=node('fieldset',null,fields);
  node('legend',title,group);
  const input=node('input',null,node('label',part.assetId?'Beeld vervangen':'Afbeelding kiezen',group));
  input.type='file';input.accept='image/png,image/jpeg,image/webp';input.dataset.layerField=key;
  const set=update=>{
   const doc=editor.activeDraft(),now=doc&&selectedLayer(doc);
   if(!now||now.id!==row.id||now[key]?.assetId!==part.assetId)return;
   change({[key]:{...now[key],...update}},row.id);
  };
  input.onchange=async()=>{
   if(!input.files.length)return;
   const owner=currentId;
   group.disabled=true;
   try{
    const {id}=await importPicture(input.files[0]);
    if(owner===currentId&&input.isConnected){
     artwork.clear();
     set({assetId:id,credit:'',identity:false,cleared:false,relevant:false});
    }
   }catch(error){if(input.isConnected)message(error.message);}
   finally{group.disabled=false;input.value='';}
  };
  if(!part.assetId)return;
  const credit=node('input',null,node('label','Maker of bron',group));
  credit.type='text';credit.maxLength=160;credit.value=part.credit||'';credit.dataset.layerField=key+'Credit';
  credit.onchange=()=>set({credit:credit.value.trim()});
  for(const [name,label] of [['identity','Ik heb gecontroleerd wie of wat dit is.'],['relevant','Dit beeld hoort bij de gesproken vergelijking.'],['cleared','Ik mag dit beeld gebruiken.']]){
   const wrap=node('label',null,group);wrap.className='inline';
   const check=node('input',null,wrap);check.type='checkbox';check.checked=part[name]===true;
   check.dataset.layerField=key+name;check.onchange=()=>set({[name]:check.checked});wrap.append(label);
  }
 }
 function controls(doc,row,total,panel=by('Edit')){
  const data=editingRow(doc,row);
  const id=row?.id??null;
  panel.replaceChildren();
  const heading=node('div',null,panel);heading.className='layerBar';
  node('strong',row?layerName(row):'Oorspronkelijk geluid',heading);
  const fields=node('fieldset',null,panel);
  fields.disabled=!editable(doc,row);
  if(fields.disabled)node('small','Vergrendeld in versiebeheer.',panel);
  function number(parent,key,name,min,max,range=false){
   const label=node('label',name,parent);
   const input=node('input',null,label),out=node('output',null,label);
   const percent=range?100:1;
   input.type=range?'range':'number';input.dataset.layerField=key;
   input.step=range?'1':'any';input.min=min*percent;input.max=max*percent;
   input.value=round(data[key]*percent);input.required=true;
   const update=()=>{out.textContent=range?input.value+'%':'';};
   update();
   input.oninput=()=>{
    update();input.setCustomValidity('');
    if(!range)return;
    preview={id,changes:{[key]:+input.value/percent}};
    editor.drawFrame();
   };
   input.onchange=()=>{
    if(!input.checkValidity()){
     input.reportValidity();input.value=round(data[key]*percent);
     preview=null;editor.drawFrame();return;
    }
    const value=round(+input.value/percent),asset=row&&assetFor(row);
    if(asset&&['duration','seek'].includes(key)&&sourceTime({...row,[key]:value},key==='duration'?value:row.duration)>asset.duration+.002){
     input.value=data[key];message('Het bestand duurt '+asset.duration.toFixed(2)+' s. Verkort de laag of kies een eerder begin.');return;
    }
    change({[key]:value},id);
    if(key==='at'||key==='seek')jump(selectedLayer(editor.activeDraft()));
   };
   return input;
  }
  function toggle(parent,key,name){
   const label=node('label',null,parent);label.className='inline';
   const input=node('input',null,label);input.type='checkbox';input.dataset.layerField=key;
   label.append(name);input.checked=data[key];
   input.onchange=()=>{
    if(key==='enabled'&&input.checked&&(row.seek!==undefined||row.kind==='comparison')){
     try{canAdd(row.kind,{...doc,layers:doc.layers.filter(l=>l.id!==row.id)});}
     catch(e){input.checked=false;message(e.message);return;}
    }
    change({[key]:input.checked},id);
   };
  }
  function pair(){
   const block=node('div',null,fields);block.className='layerPair';return block;
  }
  if(row){
   toggle(fields,'enabled','Laag aan');
   const timing=pair();
   number(timing,'at','Start (s)',0,360);
   number(timing,'duration','Duur (s)',.04,row.kind==='detail'?(row.available??row.duration)-row.seek:360);
   if(row.at+row.duration>total+.002)node('small','Buiten de montage. Je tijden blijven bewaard.',fields);
   const positions=pair();
   action('Ga naar laag',()=>jump(row),positions);
   action('Start hier',()=>change({at:Math.max(0,Math.min(clock(doc),round(total-.04)))}),positions);
   if(styles[row.kind]){
    const label=node('label','Stijl',fields),select=node('select',null,label);
    for(const [key,name] of Object.entries(styles[row.kind]))select.add(new Option(name,key));
    select.value=row.style;select.dataset.layerField='style';
    select.onchange=()=>change({style:select.value});
   }else if(row.kind==='detail'){
    node('small','Kort fragment uit dezelfde opname. De stem loopt door. Sleep het beeld of de hoek om de plek en grootte te veranderen.',fields);
    const motion=node('select',null,node('label','Animatie',fields));
    for(const [key,name] of [['smooth','Zacht in en uit'],['none','Geen animatie']])motion.add(new Option(name,key));
    motion.dataset.layerField='motion';
    motion.value=row.motion??'smooth';
    motion.onchange=()=>change({motion:motion.value},id);
    if(row.badge!=='plain'&&row.motion!=='none')number(fields,'hit','Accent na start (s)',0,2.5);
    number(fields,'size','Grootte',.1,1,true);
    const position=pair();
    number(position,'x','Links / rechts',0,1,true);
    number(position,'y','Boven / onder',0,1,true);
   }else if(row.kind==='comparison'){
    node('small','Kies twee verschillende beelden. Ze verschijnen samen zodra beide bronnen en alle bevestigingen zijn ingevuld.',fields);
    const reason=node('select',null,node('label','Doel van de vergelijking',fields));
    for(const [value,title] of Object.entries(reasons))reason.add(new Option(title,value));
    reason.value=row.editorial_reason||'';reason.dataset.layerField='editorial_reason';
    reason.onchange=()=>change({editorial_reason:reason.value},id);
    pictureFields(fields,row,'left','Links');
    pictureFields(fields,row,'right','Rechts');
    if(row.left?.assetId&&row.left.assetId===row.right?.assetId)node('small','Kies twee verschillende beelden.',fields);
    toggle(fields,'reverse','Pijl naar links');
    node('small','Lijn de pijl uit met het gesproken woord. Houd gezicht, handen en belangrijke details vrij.',fields);
    number(fields,'size','Grootte per beeld',.1,.3,true);
    const position=pair();
    number(position,'x','Links / rechts',0,1,true);
    number(position,'y','Hoogte in beeld',.55,.8,true);
   }else if(row.kind==='text'){
    node('small','Geef één detail extra uitleg. Sleep de tekst in beeld en houd de ondertitels vrij.',fields);
    const motion=node('select',null,node('label','Animatie',fields));
    for(const [key,name] of [['smooth','Rustig omhoog'],['fade','Alleen vervagen'],['none','Geen']])
     motion.add(new Option(name,key));
    motion.dataset.layerField='motion';
    motion.value=row.motion??'none';
    motion.onchange=()=>change({motion:motion.value},id);
    node('small','‘Ga naar laag’ toont de tekst op volle sterkte. Speel iets eerder af om de animatie te zien.',fields);
    if(row.headline&&row.claughAccent!==undefined)toggle(fields,'claughAccent','Alleen kernwoorden kleuren');
    const accent=row.headline&&row.claughAccent===true;
    const color=row.tint||(accent?clipverseCaptions.titleColor('claugh'):clipverseCaptions.titleInks(doc.titleTint,doc).accent);
    for(const [key,name,limit] of [['label','Kopje (optioneel)',40],['text','Tekst',56],['tint',accent?'Accentkleur':'Tekstkleur',6]]){
     const label=node('label',name,fields),input=node('input',null,label),tint=key==='tint';
     input.type=tint?'color':'text';input.dataset.layerField=key;
     input.value=tint?'#'+color:row[key];
     if(!tint)input.maxLength=limit;
     const read=()=>tint?input.value.slice(1).toUpperCase():input.value.trim().replace(/\s+/gu,' ');
     const valid=()=>tint||!(key==='text'&&!read()||/[\\{}\p{Cc}\p{Cf}\p{Extended_Pictographic}]/u.test(input.value));
     input.oninput=()=>{
      if(!valid()){message('Gebruik gewone tekst zonder emoji of opmaakcodes.');return;}
      message('');preview={id,changes:{[key]:read()}};editor.drawFrame();
     };
     input.onchange=()=>{
      if(!valid()){input.value=row[key];preview=null;editor.drawFrame();return;}
      preview=null;change({[key]:read()},id);
     };
     input.onkeydown=e=>{
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();input.value=tint?'#'+color:row[key];preview=null;message('');editor.drawFrame();}
      if(!tint&&e.key==='Enter'){e.preventDefault();input.blur();}
     };
    }
    number(fields,'size','Grootte',.1,1,true);
    if(clipverseCaptions.contextTopFor(doc)>clipverseCaptions.safeZone(doc).top)
     toggle(fields,'keepClear','Onder de zoekbalk');
    const position=pair();
    number(position,'x','Links / rechts',0,1,true);
    number(position,'y','Boven / onder',0,1,true);
    if(row.alignImageEdge===false)action('Terug op de bovenrand',()=>change({alignImageEdge:true},id),fields);
   }else{
    if(row.assetId){
     const credit=node('label','Maker of bron',fields),input=node('input',null,credit);
     input.type='text';input.maxLength=160;input.value=row.credit;input.dataset.layerField='credit';
     input.onchange=()=>{
      if(input.value.trim())change({credit:input.value.trim()});
      else{input.value=row.credit;message('Vermeld wie dit materiaal maakte.');}
     };
     action('Bestand vervangen',()=>pick(row.kind,row.id).catch(e=>message(e.message)),fields);
    }
    number(fields,'seek','Vanaf bron (s)',0,604800);
    if(row.freeze)node('small',layerName(row)+' uit één beeld van de opname. Pas de uitsnede, positie of duur aan.',fields);
    else if(row.kind==='replay'){
     const choice=node('label','Snelheid herhaling',fields),speed=node('select',null,choice);
     speed.dataset.layerField='rate';
     for(const value of speeds)speed.add(new Option(value===1?'Normaal':String(value).replace('.',',')+'×',value));
     speed.value=String(rateOf(row));
     speed.onchange=()=>{
      const next={...row,rate:Number(speed.value)};
      if(sourceTime(next,next.duration)>assetFor(row).duration+.002){
       speed.value=String(rateOf(row));
       message('Het fragment eindigt te vroeg. Kies een eerder begin of maak de herhaling korter.');return;
      }
      change({rate:next.rate},id);
     };
     node('small',sourceLength(row).toLocaleString('nl-NL',{maximumFractionDigits:3})+' s uit de bron. De montageduur blijft gelijk.',fields);
    }
    if(row.kind!=='sound'){
     const cut=action(row.crop?'Uitsnede aanpassen':'Beeld bijsnijden',()=>cropLayer(row),fields);
     cut.dataset.layerField='crop';
     cut.disabled=!window.cvLayerCrop?.sizeOK(assetFor(row));
     if(row.crop){
      const size=pair();
      node('small',row.crop.width+' × '+row.crop.height+' px',size);
      if(!row.freeze)action('Volledig beeld',()=>change({crop:undefined},id),size);
     }
     node('small','Sleep het beeld in de preview. Sleep de hoek om te schalen.',fields);
     number(fields,'size','Grootte',.1,1,true);
     const position=pair();
     number(position,'x','Links / rechts',0,1,true);
     number(position,'y','Boven / onder',0,1,true);
    }
   }
  }else{
   const hasAudio=editor.srcInfo()?.audio;
   node('small',hasAudio?'Stemmen, muziek en spelgeluid die al gemengd zijn, veranderen samen.':'Deze opname heeft geen audiospoor.',fields);
   if(!hasAudio)return;
   number(fields,'offset','Geluid verschuiven (s)',-30,30);
  }
  if(!row||row.seek!==undefined&&row.kind!=='detail'){
   if(row?.freeze)node('small','Het oorspronkelijke geluid loopt door.',fields);
   else if(row&&row.kind!=='sound'&&assetFor(row)?.audio===false)node('small','Dit bestand heeft geen geluid.',fields);
   else{
    toggle(fields,'mute','Geluid uit');
    if(row?.kind==='sound')toggle(fields,'duck','Automatisch zachter bij spraak');
    number(fields,'volume','Volume',0,1,true);
   }
   const fades=pair();
   number(fades,'fadeIn','Fade in (s)',0,30);
   number(fades,'fadeOut','Fade uit (s)',0,30);
   if(row&&row.kind!=='sound')node('small','De fades gelden voor beeld en geluid.',fields);
  }
  if(!row){
   action('Brongeluid herstellen',()=>editor.editDoc(copy=>{copy.sourceAudio=null;}),fields);
   return;
  }
  // Text is composited over the picture. Only reorder peers in that plane.
  const i=doc.layers.indexOf(row);
  const peer=(r)=>(r.kind==='text')===(row.kind==='text');
  const before=doc.layers.findLastIndex((r,k)=>k<i&&peer(r));
  const after=doc.layers.findIndex((r,k)=>k>i&&peer(r));
  const move=to=>editor.editDoc(copy=>{
   [copy.layers[i],copy.layers[to]]=[copy.layers[to],copy.layers[i]];
  });
  const ordering=pair();
  action('Naar achteren',()=>move(before),ordering).disabled=before<0;
  action('Naar voren',()=>move(after),ordering).disabled=after<0;
  const actions=pair();
  action('Dupliceren',()=>{
   try{canAdd(row.kind,doc);}catch(e){message(e.message);return;}
   const copy={...row,id:crypto.randomUUID()};
   if(copy.at+2*copy.duration<=total)copy.at=round(copy.at+copy.duration);
   selection=copy.id;editor.editDoc(next=>next.layers.splice(i+1,0,copy));jump(copy);
  },actions);
  action('Verwijderen',()=>removeLayer(row.id),actions);
 }
 function render(){
  const doc=editor.activeDraft(),clip=editor.currentClip();
  shortcut.disabled=!doc||!clip;
  if(!doc||!clip){stop(true);lane.hidden=true;return;}
  if(currentId!==clip.id){
   artwork.clear();
   currentId=clip.id;selection=null;signature=null;preview=null;drag=null;closePicker();stop(true);message('');
  }
  if(trial&&doc!==trial.doc)endTrial(false);
  const layers=doc.layers||[],total=duration(doc),row=selectedLayer(doc)??(sourcePanel?layers[0]:null);
  selection=row?.id??null;
  const auto=clip.cutaway?window.cvReaction.inspect({...doc,peak:clip.peak,cutaway:clip.cutaway}):{};
  const key=JSON.stringify([currentId,selection,layers,doc.locks,doc.sourceAudio,total,clip.cutaway?.id,doc.preset,
   doc.cutawayStart,doc.cutawayLimit,doc.hideGroupShot,auto]);
  if(signature===key)return;
  signature=key;
  const soundNames=listenPanel&&listSounds(doc);
  for(const button of lane.children)button.setAttribute('aria-pressed',String(button.dataset.id===selection));
  const rows=by('Rows'),active=document.activeElement;
  const focused=active?.dataset?.layerField;
  const owner=sourcePanel?.contains(active)?sourcePanel:by('Edit');
  rows.replaceChildren();
  by('Count').textContent=layers.length||'';
  by('Legacy').hidden=!clip.cutaway;
  by('Legacy').disabled=Boolean(doc.locks?.inserts);
  by('ReactionTime').textContent=auto.warning??(auto.interval?
   'Tussenbeeld van '+auto.interval.at.toFixed(2)+' tot '+(auto.interval.at+auto.interval.length).toFixed(2)+' s. Controleer in de render.':'');
  by('ReactionTime').classList.toggle('warn',!!auto.warning);
  by('AutoAt').value=doc.cutawayStart??'';
  by('AutoLimit').value=doc.cutawayLimit??'';
  by('HideGroup').checked=Boolean(doc.hideGroupShot);
  if(sourcePanel)controls(doc,null,total,sourcePanel);
  else{
   const sourceButton=action(doc.sourceAudio?.mute?'Bron · stil':'Brongeluid',()=>select(null),rows);
   sourceButton.setAttribute('aria-pressed',String(!selection));
  }
  for(const item of layers){
   const title=(item.kind==='text'?item.text:soundNames?.get(item.id)||layerName(item))+(item.enabled?'':' · uit');
   const button=action(title,()=>select(item.id,true),rows);
   button.dataset.layerId=item.id;
   button.setAttribute('aria-pressed',String(selection===item.id));
   node('span',item.at.toFixed(2)+' – '+(item.at+item.duration).toFixed(2)+' s',button);
   const track=node('i',null,button),bar=node('b',null,track);
   const left=clamp(100*item.at/total,0,100);
   bar.style.left=left+'%';bar.style.width=Math.min(100-left,100*item.duration/total)+'%';
   if(item.kind==='sound')bar.className='sound';
  }
  if(row||!sourcePanel)controls(doc,row,total);
  else by('Edit').replaceChildren();
  if(focused)owner.querySelector('[data-layer-field="'+focused+'"]')?.focus({preventScroll:true});
  const selected=rows.querySelector('[aria-pressed=true]');
  if(selected&&rows.clientHeight){
   const bounds=selected.getBoundingClientRect(),list=rows.getBoundingClientRect();
   if(bounds.bottom>list.bottom)rows.scrollTop+=bounds.bottom-list.bottom;
   else if(bounds.top<list.top)rows.scrollTop-=list.top-bounds.top;
  }
 }
 // Keep decoders scoped to the currently visible clip. The main video owns the
 // playback clock; the monitor's volume slider never changes the saved mix.
 const players=new Map(),historyPlayers=new Map();
 const versions=document.querySelector('#versionPanel');
 let historyFrame=0;
 const outline=node('div',null,stage);
 outline.id='cvLayerOutline';outline.hidden=true;outline.setAttribute('aria-hidden','true');
 let hits=[];
 const monitor=()=>+master.value;
 // Auditioning is local transport state. It never writes to the draft,
 // changes a seek position or starts a second set of decoders.
 let trial=null,listenPanel;
 const hear=by('Hear');
 hear.onclick=()=>window.cvWorkbench?.select('audio');
 function showTrial(){
  const {panel,choices,back,status,step}=listenPanel;
  panel.classList.toggle('listening',!!trial);
  back.disabled=!trial;
  for(const button of choices.children){
   button.disabled=stage.dataset.mode!=='edit';
   button.setAttribute('aria-pressed',String(!!trial&&button.dataset.track===trial.id));
  }
  if(trial)step.dataset.trial='Luisterproef · '+trial.name;
  else{delete step.dataset.trial;status.textContent=stage.dataset.mode==='edit'?'Normale mix':'Kies ‘Bewerkt’ om te vergelijken.';}
 }
 function silenceExtras(){
  // Silence the previous selection before touching the new one. Order in
  // the timeline must never produce a burst of two alternatives together.
  for(const [id,p] of players)if(id!=='@source'&&id!==trial?.id){
   p.muted=true;
   p.volume=0;
  }
 }
 function endTrial(redraw=true){
  if(!trial)return;
  trial=null;
  silenceExtras();
  showTrial();
  if(redraw)editor.drawFrame();
 }
 const trialTime=seconds=>String(Math.round(seconds*100)/100).replace('.',',');
 function chooseSound(row,name,title){
  if(listenPanel.host.hidden||stage.dataset.mode!=='edit')return;
  trial={doc:editor.activeDraft(),id:row?.id||'',row,name,title};
  silenceExtras();
  showTrial();
  editor.drawFrame();
 }
 function listenStatus(elapsed,relevant){
  const {status}=listenPanel,{row,name,title}=trial;
  const player=players.get(trial.id);
  const source=editor.srcInfo()?.audio&&(video.volume>0&&!video.muted||players.get('@source')?.volume>0);
  let note=source?'Alleen brongeluid':'Geen hoorbaar brongeluid';
  if(!monitor())note='Zet het afspeelvolume hoger.';
  else if(!relevant)note='Buiten de montage.';
  else if(row){
   const offset=round(elapsed-row.at);
   if(offset<0)note=name+' begint op '+trialTime(row.at)+' s.';
   else if(offset>=row.duration)note=name+' is afgelopen.';
   else if(player?.error||player?.dataset.blocked)note='Spoor '+name+' kan niet worden afgespeeld.';
   else if(!player||player.readyState<2)note='Spoor '+name+' laden…';
   else note=(source?'Bron + spoor ':'Spoor ')+name+' · '+title;
  }
  if(status.textContent!==note)status.textContent=note;
 }
 function listSounds(doc){
  const {panel,choices,help}=listenPanel,total=duration(doc);
  const rows=(doc.layers||[]).filter(r=>r.kind==='sound'&&r.enabled&&r.volume>0&&r.at<total);
  panel.hidden=hear.hidden=rows.length<2;
  choices.replaceChildren();
  if(panel.hidden)return;
  const mixed=rows.filter(r=>!r.mute).length;
  help.textContent='Wissel tijdens het afspelen. Je export blijft gelijk.'+
   (mixed>1?' In je montage staan '+mixed+' geluidssporen aan.':'');
  const names=new Map();
  for(const [i,row] of rows.entries()){
   const name=String.fromCharCode(65+i);
   names.set(row.id,'Geluid '+name);
   const title=assetFor(row)?.name||row.credit||'Spoor '+name;
   const button=action(null,()=>chooseSound(row,name,title),choices);
   button.dataset.track=row.id;
   node('strong',name,button);
   node('span',title,button).title=title;
   node('small',row.mute?'Gedempt in mix':trialTime(row.at)+'–'+trialTime(Math.min(total,row.at+row.duration))+' s',button);
  }
  action('Alleen bron',()=>chooseSound(null,'Bron'),choices).dataset.track='';
  showTrial();
  return names;
 }
 function setupListening(host){
  const panel=node('section');panel.id='cvAudioTrial';panel.hidden=true;
  const heading=node('div',null,panel);
  node('strong','Luisterproef',heading);
  const back=action('Terug naar mix',()=>endTrial(),heading);
  const help=node('small',null,panel),choices=node('div',null,panel);
  choices.id='cvAudioChoices';choices.setAttribute('role','group');choices.setAttribute('aria-label','Geluid vergelijken');
  const status=node('small',null,panel);status.setAttribute('role','status');
  host.prepend(panel);
  listenPanel={host,panel,choices,status,help,back,step:document.querySelector('#wbStep')};
  const reset=()=>endTrial();
  new MutationObserver(()=>{if(host.hidden)reset();}).observe(host,{attributes:true,attributeFilter:['hidden']});
  host.addEventListener('input',reset,true);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&trial&&!e.defaultPrevented){e.preventDefault();reset();}});
  for(const event of ['emptied','loadstart'])video.addEventListener(event,reset);
  for(const id of ['studioProof','studioExport','openVersions','toggleClips'])
   document.getElementById(id)?.addEventListener('click',reset,true);
  const output=document.getElementById('studioExport');
  if(output)new MutationObserver(()=>{if(output.disabled)reset();}).observe(output,{attributes:true,attributeFilter:['disabled']});
 }
 function release(id,bank=players){
  const player=bank.get(id);if(!player)return;
  bank.delete(id);
  // Invalidate any pending browser-copy response before releasing the decoder.
  delete player.dataset.loadId;
  player.onerror=player.onloadeddata=player.onseeked=null;
  player.pause();player.removeAttribute('src');player.load();
 }
 function clearComparison(){
  for(const id of historyPlayers.keys())release(id,historyPlayers);
  if(historyFrame)cancelAnimationFrame(historyFrame);
  historyFrame=0;
 }
 versions?.addEventListener('close',clearComparison);
 function stop(clear=false){
  endTrial(false);
  for(const [id,p] of players)clear?release(id):p.pause();
  outline.hidden=true;hits=[];
  if(clear){video.volume=monitor();clearComparison();}
 }
 function play(id,url,type,target,rate,volume,running,comparison,asset){
  const bank=comparison?historyPlayers:players;
  let player=bank.get(id);
  if(player&&player.layerURL!==url){release(id,bank);player=null;}
  if(!player){
   player=document.createElement(type);player.playsInline=true;player.preload='auto';
   player.layerURL=url;
   bank.set(id,player);
   const active=()=>bank.get(id)===player&&stage.dataset.mode==='edit';
   player.onloadeddata=player.onseeked=()=>{
    if(!active()||!video.paused)return;
    if(!comparison){editor.drawFrame();return;}
    if(versions?.open&&!historyFrame)historyFrame=requestAnimationFrame(()=>{
     historyFrame=0;
     if(versions.open)window.dispatchEvent(new Event('cv-layer-frame'));
    });
   };
   if(asset?.media&&typeof playSource==='function'){
    // Use the source monitor's stream selection and browser compatibility
    // fallback, including recordings with cover art or extra audio tracks.
    playSource(player,asset,{set textContent(text){if(active()&&!comparison)message(text)}});
   }else{
    player.onerror=()=>{
     if(!active()||comparison)return;
     if(trial?.id===id)listenStatus(clock(trial.doc),true);
     else message('Dit bestand speelt hier niet af. Controleer het bestand en probeer de controlepreview.');
    };
    player.src=url;
   }
  }
  if(player.muted!==!volume)player.muted=!volume;
  const level=clamp(volume,0,1);
  if(player.volume!==level)player.volume=level;
  if(player.error)return player;
  if(player.readyState>=1&&!player.seeking&&(running||player.lastLayerSeek!==target)&&Math.abs(player.currentTime-target)>(running?.1:.016)){
   player.lastLayerSeek=target;
   player.currentTime=target;
  }
  if(!running||video.paused||video.seeking){if(!player.paused)player.pause();}
  else if(player.readyState>=1){
   if(player.playbackRate!==rate)player.playbackRate=rate;
   if(player.paused&&!player.dataset.blocked)player.play().catch(error=>{
    if(error.name==='AbortError'||players.get(id)!==player)return;
    player.dataset.blocked='true';
    if(trial?.id===id)listenStatus(clock(trial.doc),true);
    else message('De browser blokkeert een extra spoor. Gebruik de controlepreview.');
   });
  }
  return player;
 }
 const artwork=new Map();
 function previewArt(row){
  if(!ready(row))return;
  const key=[row.left.assetId,row.right.assetId,Boolean(row.reverse)].join('/');
  if(!artwork.has(key)){
   if(artwork.size>=limits.layers*2)artwork.delete(artwork.keys().next().value);
   const entry={};artwork.set(key,entry);
   Promise.all([row.left,row.right].map(async p=>{
    const response=await fetch('/api/comparison-art/'+p.assetId);
    return response.ok?new Uint8Array(await response.arrayBuffer()):null;
   })).then(([left,right])=>{
    if(artwork.get(key)!==entry)return;
    const pixels=comparisonPixels(left,right,row.reverse);
    if(!pixels)return;
    const image=node('canvas');image.width=side*3;image.height=side;
    image.getContext('2d').putImageData(new ImageData(pixels,image.width,image.height),0,0);
    entry.image=image;editor.drawFrame();
   }).catch(()=>{}); // Offline or absent: keep the original frame.
  }
  return artwork.get(key).image;
 }
 function markPicture(doc,row,frame,w,h){
  hits.push({row,frame});
  if(selection===row.id&&root.open&&video.paused&&editable(doc,row)){
   Object.assign(outline.style,{left:100*frame.x/w+'%',top:100*frame.y/h+'%',width:100*frame.w/w+'%',height:100*frame.h/h+'%'});
   outline.hidden=false;
  }
 }
 function draw(ctx,doc,elapsed,relevant,comparison=false){
  const total=duration(doc),rate=video.playbackRate/(doc.speed||1),scale=monitor();
  const used=new Set();
  if(!comparison){hits=[];outline.hidden=true;}
  if(!comparison&&trial&&(trial.doc!==editor.activeDraft()||listenPanel.host.hidden))endTrial(false);
  const original=preview&&!preview.id?{...editingRow(doc,null),...preview.changes}:doc.sourceAudio;
  let speech;
  if(!comparison&&relevant&&original&&editor.srcInfo()?.audio){
   const shift=original.offset||0,from=Math.max(0,shift);
   const sourceTrack=span({...original,at:from,duration:Math.max(0,total-Math.abs(shift))},total);
   const level=original.mute?0:scale*original.volume*gain(sourceTrack,elapsed);
   if(video.volume!==(shift?0:level))video.volume=shift?0:level;
   if(shift&&elapsed>=from&&elapsed<from+sourceTrack.duration&&!original.mute){
    const t=sourceAt((elapsed-shift)*(doc.speed||1),doc.segments);
    used.add('@source');
    play('@source',video.getAttribute('src'),'audio',t,video.playbackRate,level,true);
   }
  }else if(!comparison&&video.volume!==scale)video.volume=scale;
  const w=ctx.canvas.width,h=ctx.canvas.height;
  if(relevant)for(const item of doc.layers||[]){
   if(!item.enabled||item.kind==='text')continue;
   const row=span(!comparison&&item.id===preview?.id?{...item,...preview.changes}:item,total);
   const t=round(elapsed-row.at);
   if(row.duration<=0||t>=row.duration)continue;
   if(row.kind==='comparison'){
    if(t<-.5)continue;
    const image=previewArt(row);
    if(t<0||!image)continue;
    const out=window.cvPreviewLayout?.raster(doc,editor.srcInfo())||{w,h};
    const r=shelf(row,out.w,out.h,clipverseCaptions.safeZone(doc));
    if(!r)continue;
    const frame={x:r.x*w/out.w,y:r.y*h/out.h,w:r.w*w/out.w,h:r.h*h/out.h};
    ctx.drawImage(image,frame.x,frame.y,frame.w,frame.h);
    if(!comparison)markPicture(doc,row,frame,w,h);
    continue;
   }
   if(row.kind==='effect'){
    if(t<0)continue;
    ctx.save();ctx.filter={gray:'grayscale(1)',dim:'brightness(.65)',contrast:'contrast(1.3)'}[row.style];
    ctx.drawImage(ctx.canvas,0,0,w,h);ctx.restore();continue;
   }
   if(row.kind==='transition'){
    if(t<0)continue;
    ctx.save();ctx.fillStyle=row.style==='white'?'#fff':'#000';
    ctx.globalAlpha=opacity(row,elapsed);ctx.fillRect(0,0,w,h);ctx.restore();continue;
   }
   const sound=row.kind==='sound';
   // Keep in-range alternatives on the existing clock, silently. A muted
   // layer is heard only if explicitly selected for this audition.
   const chosen=trial?.id===row.id;
   const warm=trial&&players.has(row.id);
   if(t<-.5||comparison&&(t<0||sound)||sound&&(!row.volume||row.mute&&!chosen&&!warm))continue;
   const path=row.kind==='detail'?'/api/context-video/'+encodeURIComponent(row.assetId):
    row.kind==='replay'?video.getAttribute('src'):sound?'/api/cinematic/music/'+encodeURIComponent(row.assetId):
    '/api/sources/'+encodeURIComponent(row.assetId)+'/video';
   if(!path)continue;
   const alpha=gain(row,elapsed);
   used.add(row.id);
   const quiet=comparison||(trial?!sound||!chosen:row.mute);
   const focus=sound&&row.duck&&!quiet?voiceGain(speech??=voiceWindows(doc,total,editor.srcInfo()?.audio,original),elapsed):1;
   const p=play(row.id,path,sound?'audio':'video',sourceTime(row,t),clamp(rate*rateOf(row),.0625,16),quiet?0:scale*row.volume*alpha*focus,!row.freeze&&!comparison&&t>=0,comparison,
    row.kind==='insert'?videoAsset(row.assetId):null);
   if(t<0||sound||p.readyState<2||!p.videoWidth)continue;
   if(row.kind==='detail'){
    const animation=window.cvContextMotion;
    const frame=previewBox(row,w,h,animation.width,animation.height,window.cvPreviewLayout?.raster(doc,editor.srcInfo()));
    ctx.save();ctx.translate(frame.x,frame.y);
    animation.paint(ctx,p,t,row,frame.w,frame.h);
    ctx.restore();
    if(!comparison)markPicture(doc,row,frame,w,h);
    continue;
   }
   let crop;
   if(row.crop){
    const media=assetFor(row);
    if(!media)continue;
    try{crop=window.cvLayerCrop.project(row.crop,media,p.videoWidth,p.videoHeight)}
    catch(e){if(!comparison)message(e.message);continue;}
   }
   const frame=previewBox(row,w,h,crop?.w||p.videoWidth,crop?.h||p.videoHeight,window.cvPreviewLayout?.raster(doc,editor.srcInfo()));
   ctx.save();ctx.globalAlpha=alpha;
   if(row.freeze){
    const pad=w/54;
    ctx.beginPath();ctx.roundRect(frame.x-pad,frame.y-pad,frame.w+2*pad,frame.h+2*pad,pad);
    ctx.fillStyle='#0a090d';ctx.fill();
   }
   if(crop)ctx.drawImage(p,crop.sx,crop.sy,crop.sw,crop.sh,frame.x,frame.y,frame.w,frame.h);
   else ctx.drawImage(p,frame.x,frame.y,frame.w,frame.h);
   ctx.restore();
   if(!comparison)markPicture(doc,row,frame,w,h);
  }
  const bank=comparison?historyPlayers:players;
  for(const id of bank.keys())if(!used.has(id))release(id,bank);
  if(!comparison&&trial)listenStatus(elapsed,relevant);
 }
 let headlineStrip;
 function drawText(output,doc,elapsed,comparison,framing){
  const w=output.canvas.width,h=output.canvas.height,total=duration(doc);
  for(const item of doc.layers||[]){
   if(item.enabled===false||item.kind!=='text')continue;
   const row=!comparison&&item.id===preview?.id?{...item,...positioned(item,preview.changes)}:item;
   const plan=clipverseCaptions.contextTiming(row,total),pose=clipverseCaptions.contextPose(plan,elapsed);
   if(!pose)continue;
   const b=clipverseCaptions.contextBox(row,{...doc,inputMedia:editor.srcInfo(),...framing},plan);
   const offset=pose.dy*h/1920;
   const frame={x:b.x*w/1080,y:b.y*h/1920+offset,w:b.w*w/1080,h:b.h*h/1920};
   // Canvas snaps a moving text baseline to whole pixels. Paint at rest
   // and translate the whole outlined headline by a fractional distance.
   let ctx=output,origin=0;
   if(plan.headline&&pose.dy){
    const pad=Math.ceil(b.size*h/1920/2)+2;
    origin=Math.floor(b.y*h/1920)-pad;
    const height=Math.ceil(frame.h)+2*pad;
    headlineStrip??=node('canvas');
    if(headlineStrip.width!==w)headlineStrip.width=w;
    if(headlineStrip.height!==height)headlineStrip.height=height;
    ctx=headlineStrip.getContext('2d');
    ctx.clearRect(0,0,w,height);
   }
   ctx.save();
   if(ctx===output)ctx.globalAlpha*=pose.opacity;
   ctx.textAlign='center';ctx.textBaseline='alphabetic';ctx.lineJoin='round';
   const face=clipverseCaptions.titleFont('Arial Black');
   for(const l of b.lines){
    const x=l.x*w/1080,y=l.y*h/1920+(ctx===output?offset:-origin);
    ctx.font=(l.size*h/1920/face.height)+'px "Arial Black", Arial';
    ctx.lineWidth=2*l.border*h/1920;ctx.strokeStyle='#040509';ctx.fillStyle='#'+l.color;
    const m=ctx.measureText(l.assOffset?l.text:'Mg');
    const baseline=y+(l.assOffset&&Number.isFinite(m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)?
     (m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2:
     (m.fontBoundingBoxAscent-m.fontBoundingBoxDescent)/2-(l.assOffset||0)*h/1920||0);
    ctx.strokeText(l.text,x,baseline);
    if(!l.runs)ctx.fillText(l.text,x,baseline);
    else{
     const left=x-ctx.measureText(l.text).width/2;
     let prefix='';
     ctx.textAlign='left';
     for(const run of l.runs){
      ctx.fillStyle='#'+run.color;
      ctx.fillText(run.text,left+ctx.measureText(prefix).width,baseline);
      prefix+=run.text;
     }
     ctx.textAlign='center';
    }
   }
   ctx.restore();
   if(ctx!==output){
    output.save();
    output.globalAlpha*=pose.opacity;
    output.imageSmoothingEnabled=true;
    output.drawImage(headlineStrip,0,origin+offset);
    output.restore();
   }
   if(comparison)continue;
   // Keep the selected outline editable, including on the transparent first
   // frame. Unselected transparent cards must not steal a click from below.
   if(pose.opacity||selection===row.id&&root.open)hits.push({row,frame,offset});
   if(selection===row.id&&root.open&&video.paused&&editable(doc,row)){
    if(row.alignImageEdge){
     const slider=by('Edit').querySelector('[data-layer-field="y"]');
     if(slider){
      slider.value=(b.y+b.h/2)/19.2;
      slider.nextElementSibling.textContent=slider.value+'%';
     }
    }
    Object.assign(outline.style,{left:100*frame.x/w+'%',top:100*frame.y/h+'%',width:100*frame.w/w+'%',height:100*frame.h/h+'%'});
    outline.hidden=false;
   }
  }
 }
 const point=event=>{
  const bounds=canvas.getBoundingClientRect();
  const scale=Math.min(bounds.width/canvas.width,bounds.height/canvas.height);
  return {x:(event.clientX-bounds.left-(bounds.width-canvas.width*scale)/2)/scale,
   y:(event.clientY-bounds.top-(bounds.height-canvas.height*scale)/2)/scale,scale};
 };
 function pointer(event){
  if(event.type==='pointerdown'){
   if(event.button!==0||event.target!==canvas||stage.dataset.mode!=='edit'||drag)return;
   const start=point(event);
   const match=hits.findLast(({frame:p})=>start.x>=p.x&&start.x<=p.x+p.w&&start.y>=p.y&&start.y<=p.y+p.h);
   if(!match)return;
   event.preventDefault();event.stopImmediatePropagation();
   const {row,frame}=match;
   const resize=selection===row.id&&root.open&&Math.hypot(start.x-frame.x-frame.w,start.y-frame.y-frame.h)*start.scale<18;
   video.pause();select(row.id);reveal();canvas.focus({preventScroll:true});
   const doc=editor.activeDraft();if(!editable(doc,row))return;
   // A drag edits the resting anchor, never the temporary animation offset.
   drag={start,row,frame:{...frame,y:frame.y-(match.offset||0)},doc,resize,id:event.pointerId};
   canvas.setPointerCapture(event.pointerId);
   return;
  }
  if(!drag||drag.id!==event.pointerId)return;
  event.stopImmediatePropagation();
  const {start,row,frame,doc,resize}=drag;
  if(doc!==editor.activeDraft()||event.type==='pointercancel'||event.type==='lostpointercapture'){
   drag=null;preview=null;editor.drawFrame();return;
  }
  if(event.type==='pointermove'){
   const now=point(event),dx=now.x-start.x,dy=now.y-start.y;
   if(!preview&&Math.hypot(dx,dy)*start.scale<2)return;
   const rw=canvas.width-frame.w,rh=canvas.height-frame.h;
   let changes;
   if(row.kind==='comparison'){
    changes=resize?{size:round(clamp(row.size+dx/canvas.width/3,.1,.3))}:
     {x:round(clamp((frame.x+frame.w/2+dx)/canvas.width,0,1)),y:round(clamp((frame.y+frame.h/2+dy)/canvas.height,.55,.8))};
   }else if(row.kind==='text'){
    const size=round(clamp(row.size+Math.max(-1,Math.min(1,dx/frame.w+dy/frame.h)/2),.1,1));
    changes=resize?{size}:{x:round(clamp((frame.x+frame.w/2+dx)/canvas.width,0,1)),y:round(clamp((frame.y+frame.h/2+dy)/canvas.height,0,1))};
   }else if(resize){
    const horizontal=dx/frame.w,vertical=dy/frame.h;
    const delta=Math.abs(horizontal)>Math.abs(vertical)?horizontal:vertical;
    const size=round(clamp(row.size*(1+delta),.1,1));
    const width=canvas.width-frame.w*size/row.size,height=canvas.height-frame.h*size/row.size;
    changes={size,x:width>0?round(clamp(frame.x/width,0,1)):row.x,y:height>0?round(clamp(frame.y/height,0,1)):row.y};
   }else changes={x:rw?round(clamp(row.x+dx/rw,0,1)):row.x,y:rh?round(clamp(row.y+dy/rh,0,1)):row.y};
   preview={id:row.id,changes};editor.drawFrame();
  }else if(event.type==='pointerup'){
   drag=null;
   if(preview)change(preview.changes);
  }
 }
 for(const name of ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,pointer,true);
 video.addEventListener('pause',()=>{for(const element of players.values())element.pause();});
 video.addEventListener('play',()=>{for(const element of players.values())delete element.dataset.blocked;});
 master.addEventListener('input',()=>editor.drawFrame());
 root.addEventListener('toggle',()=>editor.drawFrame());
 new MutationObserver(()=>{
  if(stage.dataset.mode!=='edit')stop(true);
  if(listenPanel)showTrial();
 }).observe(stage,{attributes:true,attributeFilter:['data-mode']});
 window.addEventListener('cv-editor-paint',render);
 window.addEventListener('DOMContentLoaded',()=>{
  const audio=document.querySelector('#wb-audio');
  if(!audio||!document.querySelector('#wb-layers'))return;
  sourcePanel=node('div');sourcePanel.id='cvLayerSource';audio.prepend(sourcePanel);
  setupListening(audio);
  shortcut.remove();
  signature=null;render();
 },{once:true});
 window.addEventListener('hashchange',()=>{if(location.hash!=='#edit')stop(true);});
 window.cvLayers={draw,drawText,timeline};
 render();
})();
