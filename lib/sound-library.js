'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {measureMusic}=require('./music-beats');

const votes=['good','maybe','bad',null];
const key='claugh-sound-ratings-v2';

function register(app,{get,save,DATA}){
 const dir=path.join(DATA,'sound-library');
 const fileFor=row=>path.join(dir,row.sha+'.wav');
 function load(){
  const index=path.join(dir,'index.json');
  if(!fs.existsSync(index))return [];
  try{
   const ids=new Set(),hashes=new Set();
   return JSON.parse(fs.readFileSync(index,'utf8')).filter(row=>{
    if(!/^m[0-9]{3,5}$/.test(row?.id)||!/^[a-f0-9]{64}$/.test(row.sha)||!Array.isArray(row.bars)||
       !['name','group','artist','source','hint'].every(k=>typeof row[k]==='string')||
       row.source&&!/^https:\/\//.test(row.source)||!fs.existsSync(fileFor(row))||
       ids.has(row.id)||hashes.has(row.sha))return false;
    ids.add(row.id);hashes.add(row.sha);return true;
   });
  }catch{return []}
 }
 const catalog=load(),byId=new Map(catalog.map(row=>[row.id,row]));
 // Key preferences by content so changing the order cannot transfer an approval.
 const ratings=()=>get(key,'soundRatings')?.values??{};
 app.get('/api/sounds/:id/audio',(req,res)=>{
  const row=byId.get(req.params.id);
  if(!row)return res.status(404).end();
  res.set('Cache-Control','no-store').type('audio/wav').sendFile(fileFor(row));
 });
 app.get('/api/sounds',(_req,res)=>{
  const values=ratings(),selected={};
  for(const row of catalog)if(values[row.sha])selected[row.id]=values[row.sha];
  res.set('Cache-Control','no-store').json({items:catalog,ratings:selected});
 });
 app.post('/api/sounds/:id/rating',(req,res)=>{
  const {id}=req.params,rating=req.body?.rating;
  if(!byId.has(id)||!votes.includes(rating))return res.status(400).json({error:'Onbekend geluid of oordeel.'});
  const values={...ratings()};
  const {sha}=byId.get(id);
  if(rating===null)delete values[sha];else values[sha]=rating;
  save('soundRatings',{id:key,values});
  res.json({id,rating});
 });
 // Only an explicit editor action registers a track. A vote never alters a clip.
 app.post('/api/sounds/:id/track',(req,res)=>{
  const row=byId.get(req.params.id);
  if(!row||ratings()[row.sha]!=='good')return res.status(409).json({error:'Kies eerst Goed in Geluidseffecten.'});
  const file=fileFor(row);
  const bytes=fs.readFileSync(file);
  if(crypto.createHash('sha256').update(bytes).digest('hex')!==row.sha)
   return res.status(409).json({error:'Het geluidsbestand is gewijzigd. Herstel het eerst.'});
  const id='effect-'+row.sha;
  let track=get(id,'music');
  if(!track){
   track={id,file,name:row.id.slice(1)+' · '+row.name+'.wav',effectId:row.id,
    created:new Date().toISOString(),...measureMusic(bytes.subarray(44),24000)};
   save('music',track);
  }
  const {file:omit,...item}=track;
  res.json(item);
 });
}
module.exports={register};
