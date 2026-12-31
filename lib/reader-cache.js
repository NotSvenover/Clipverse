'use strict';
// A whole warm cache is smaller than a single decoded video frame. Use a
// separate replaceable file, never the project database or a raw prompt.
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const maxAge=7*86400000,limit=320;
const numbers=v=>Array.isArray(v)&&v.length<=80&&v.every(ids=>Array.isArray(ids)&&ids.length===3&&
 ids.every(i=>Number.isSafeInteger(i)&&i>=0&&i<1000)&&ids[0]<ids[1]&&ids[1]<=ids[2]);
const validKey=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id);
const checksum=rows=>createHash('sha256').update(JSON.stringify(rows)).digest('hex');
function readerCache(DATA,now=Date.now){
 const file=path.join(DATA,'reader-index.json'),entries=new Map();
 const fresh=ts=>Number.isSafeInteger(ts)&&ts<=now()&&ts>now()-maxAge;
 try{
  const meta=fs.lstatSync(file);
  if(meta.isFile()&&meta.size<=524288){
   const {rows,hash}=JSON.parse(fs.readFileSync(file,'utf8'));
   if(Array.isArray(rows)&&rows.length<=limit&&checksum(rows)===hash){
    for(const [id,ts,data] of rows){
     if(validKey(id)&&fresh(ts)&&numbers(data))entries.set(id,{ts,data});
    }
   }
  }
 }catch{entries.clear();}
 return {
  get(id){
   const item=entries.get(id);
   if(item&&fresh(item.ts))return item.data;
   entries.delete(id);
  },
  set(id,data){
   if(!validKey(id)||!numbers(data))return;
   entries.delete(id);
   entries.set(id,{ts:now(),data});
   for(const [id,row] of entries)if(entries.size>limit||!fresh(row.ts))entries.delete(id);
   const rows=Array.from(entries,([key,{ts,data}])=>[key,ts,data]);
   const partial=file+'.'+randomUUID()+'.part';
   try{
    fs.writeFileSync(partial,JSON.stringify({rows,hash:checksum(rows)}),{flag:'wx',mode:0o600});
    fs.renameSync(partial,file);
   }catch{
    try{fs.unlinkSync(partial);}catch{}
   }
  }
 };
}
module.exports=readerCache;
