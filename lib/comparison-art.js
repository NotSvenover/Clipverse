'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {createHash,randomUUID}=require('node:crypto');
const {graphic}=require('../public/layers');
const bytes=4*graphic.side**2,kind='comparison-art';
const digest=data=>createHash('sha256').update(data).digest('hex');
// Never resolve paths supplied by the editor. Verify the exact pixels that
// were credited, including when a previously saved version is restored.
function read(id,get){
 if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))return null;
 try{
  const record=get?.(kind+':'+id,kind);
  if(!record||record.trashedAt||!path.isAbsolute(record.file))return null;
  const stat=fs.lstatSync(record.file);
  if(!stat.isFile()||stat.size!==bytes)return null;
  const pixels=fs.readFileSync(record.file);
  return digest(pixels)===id?pixels:null;
 }catch{return null;}
}
function register(app,{get,save,DATA,disk}){
 // Only small, fixed-size RGBA tiles cross the local API. The original
 // filenames, image metadata and compressed files stay in the browser.
 app.post('/api/comparison-art',async(req,res)=>{
  const rgba=req.body?.rgba;
  const pixels=typeof rgba==='string'&&rgba.length===Math.ceil(bytes/3)*4?Buffer.from(rgba,'base64'):null;
  if(pixels?.length!==bytes||!pixels.some((v,i)=>i%4===3&&v))return res.status(400).json({error:'Kies een zichtbaar beeld.'});
  const id=await store(pixels,{get,save,DATA,disk});
  res.status(201).json({id});
 });
 app.get('/api/comparison-art/:id',(req,res)=>{
  const pixels=read(req.params.id,get);
  if(!pixels)return res.sendStatus(404);
  res.set('Cache-Control','no-store').type('application/octet-stream').send(pixels);
 });
}
async function store(pixels,{get,save,DATA,disk}){
  if(pixels.length!==bytes)throw Error('Onverwacht beeldformaat.');
  const id=digest(pixels);
  if(!read(id,get)){
   const file=path.join(DATA,'uploads',randomUUID()+'.rgba');
   disk.check(bytes);
   await fs.promises.writeFile(file,pixels,{flag:'wx'});
   try{save(kind,{id:kind+':'+id,file});}
   catch(error){await fs.promises.rm(file,{force:true});throw error;}
  }
  return id;
}
function prepare(row,get,scratch){
 if(!scratch||!graphic.ready(row))return null;
 const pixels=graphic.pixels(read(row.left.assetId,get),read(row.right.assetId,get),row.reverse);
 if(!pixels)return null;
 const file=path.resolve(scratch.dir,'comparison-'+randomUUID()+'.rgba');
 scratch.files.push(file);
 fs.writeFileSync(file,pixels,{flag:'wx'});
 return file;
}
module.exports={register,prepare,read,store};
