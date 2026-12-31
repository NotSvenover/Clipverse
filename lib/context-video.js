'use strict';
// Preserve only a clean, muted crop. Storing a normal replay here would
// force retention of everything between a post and a much later reaction.
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const motion=require('../public/context-motion');
const {span}=require('../public/layers');
const kind='context-video',maxBytes=3*1024*1024;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const valid=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id);
function read(id,get){
 if(!valid(id))return;
 const rec=get?.(kind+':'+id,kind);
 if(!rec||rec.trashedAt||rec.id!==kind+':'+id||rec.media?.audio!==false||
    !(rec.media.duration>0&&rec.media.duration<=2.6)||!path.isAbsolute(rec.file||'')||path.basename(rec.file)!==id+'.mp4')return;
 try{
  const stat=fs.lstatSync(rec.file);
  if(stat.isFile()&&stat.size<=maxBytes&&hash(fs.readFileSync(rec.file))===id)return rec;
 }catch{}
}
function register(app,{get}){
 app.get('/api/context-video/:asset',(req,res)=>{
  const rec=read(req.params.asset,get);
  if(!rec)return res.sendStatus(404);
  res.set('Cache-Control','private, no-store').sendFile(rec.file);
 });
}
async function store(source,location,rect,badge,clipId,{get,save,DATA,disk},signal){
 const media=require('./media');
 const dir=path.join(DATA,kind),temp=path.join(dir,randomUUID()+'.mp4');
 disk.check(maxBytes);
 await fs.promises.mkdir(dir,{recursive:true});
 const {width:w,height:h,left:x,top:y}=rect;
 const target=badge==='repost'?'390:496':'432:432';
 const D=location.end-location.start;
 try{
  await media.run(['-v','error','-ss',String(location.start),'-i',source.file,
   '-map','0:V:0','-an','-sn','-dn','-map_metadata','-1','-map_chapters','-1','-t',D.toFixed(5),
   '-vf','crop='+[w,h,x,y].join(':')+',scale='+target+':flags=lanczos,setsar=1,fps='+Math.min(60,source.media.fps||30),
   '-pix_fmt','yuv420p','-c:v','libx264','-preset','veryfast','-crf','15','-maxrate','7M','-bufsize','2M',
   '-movflags','+faststart',temp],undefined,undefined,undefined,signal);
  const info=await media.probe(temp,signal);
  if(info.audio||Math.abs(info.duration-D)>.08||[info.width,info.height].join(':')!==target||
     (await fs.promises.stat(temp)).size>maxBytes)throw Error('Controle van het korte bronbeeld mislukt.');
  const id=hash(await fs.promises.readFile(temp));
  signal?.throwIfAborted();
  if(read(id,get))return id;
  const file=path.join(dir,id+'.mp4');
  const rec={id:kind+':'+id,owner:clipId,sourceId:source.id,offset:location.start,rect,file,
   media:{width:info.width,height:info.height,duration:info.duration,audio:false,fps:info.fps}};
  // A concurrent render may have written the identical asset first.
  try{fs.copyFileSync(temp,file,fs.constants.COPYFILE_EXCL);}
  catch(e){if(e.code!=='EEXIST'||!fs.lstatSync(file).isFile()||hash(fs.readFileSync(file))!==id)throw e;}
  save(kind,rec);
  return id;
 }finally{await fs.promises.rm(temp,{force:true});}
}

// Version history owns the excerpt even when today's edit hides it.
function purgeable(ids,{db,all,DATA}){
 const used=new Set(),released=new Set(),removed=new Set(ids);
 const assets=all(kind);
 if(!assets.length)return [];
 const note=(id,asset)=>(removed.has(id)?released:used).add(asset);
 for(const c of all('clip'))for(const layer of c.layers||[]){
  if(layer.kind==='detail')note(c.id,kind+':'+layer.assetId);
 }
 for(const v of db.prepare("SELECT clip,asset FROM editor_insert_sources WHERE asset LIKE 'context-video:%'").iterate()){
  note(v.clip,v.asset);
 }
 return assets.filter(r=>{
  const id=r.id.slice(kind.length+1);
  return (removed.has(r.owner)||released.has(r.id))&&!used.has(r.id)&&valid(id)&&r.file===path.join(DATA,kind,id+'.mp4')&&
   (!fs.existsSync(r.file)||fs.lstatSync(r.file).isFile());
 });
}
async function bake(row,rec,fps,dst,signal){
 const {createCanvas,ImageData}=require('@napi-rs/canvas');
 const sharp=require('sharp');
 const w=row.badge==='repost'?300:354,h=row.badge==='repost'?382:354;
 const size=w*h*4,count=Math.ceil(row.duration*fps);
 if(row.seek+row.duration>rec.media.duration+.08||rec.media.width!== (row.badge==='repost'?390:432))
  throw Error('Houd het momentbeeld binnen het bewaarde fragment.');
 const {data}=await require('./media').run(['-v','error','-ss',String(row.seek),'-i',rec.file,'-an',
  '-vf','fps='+fps+':start_time=0,scale='+w+':'+h+',tpad=stop_mode=clone:stop_duration=0.1',
  '-frames:v',String(count),'-pix_fmt','rgba','-f','rawvideo','-'],undefined,size*count,undefined,signal);
 if(data.length!==size*count)throw Error('Het momentbeeld is onvolledig.');
 const overlay=createCanvas(motion.width,motion.height),ctx=overlay.getContext('2d');
 const src=createCanvas(w,h),pixels=src.getContext('2d');
 const raw={width:motion.width,height:motion.height,channels:4};
 const handle=await fs.promises.open(dst,'wx');
 try{
  for(let i=0;i<count;i++){
   signal?.throwIfAborted();
   pixels.putImageData(new ImageData(new Uint8ClampedArray(data.buffer,data.byteOffset+i*size,size),w,h),0,0);
   ctx.clearRect(0,0,motion.width,motion.height);
   motion.paint(ctx,src,i/fps,row);
   // A lossless intermediate discarded after export. Avoid spending most
   // of the render time on maximum compression of temporary frames.
   const frame=ctx.getImageData(0,0,raw.width,raw.height);
   await handle.writeFile(await sharp(frame.data,{raw}).png({compressionLevel:1,adaptiveFiltering:true}).toBuffer());
  }
 }finally{await handle.close();}
}
async function prepare(clip,input,get,scratch,signal){
 if(!clip.layers?.some(r=>r.kind==='detail'&&r.enabled!==false))return;
 scratch.details=new Map();
 const fps=Math.max(24,Math.min(60,Math.round(clip.outputFps||input.fps||30)));
 scratch.settings=require('./layers').options(clip);
 for(const raw of scratch.settings.layers){
  if(raw.kind!=='detail'||!raw.enabled)continue;
  const row=span(raw,clip.end-clip.start);
  if(!row.duration)continue;
  const rec=read(row.assetId,get);
  if(!rec)throw Error('Het bewaarde momentbeeld ontbreekt of is beschadigd. Herstel het of zet de laag uit.');
  const file=path.join(scratch.dir,randomUUID()+'.pngs');
  scratch.files.push(file);
  await bake(row,rec,fps,file,signal);
  scratch.details.set(row.id,{file,fps});
 }
}
module.exports={read,register,store,purgeable,prepare};
