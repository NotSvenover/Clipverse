'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const files=require('./desktop-library');

// Receipts are read from local records. Never pass a request path here.
function receipt(root,file){
 const rel=file?.relative;
 if(!root||typeof rel!=='string'||!/^[a-f0-9]{64}$/.test(file.sha256)||
  !Number.isSafeInteger(file.size)||file.size<=0||!rel.toLowerCase().endsWith('.mp4')||
  rel.split('/').some(s=>!s||s.startsWith('.')||/[\\:]/.test(s)))return;
 const full=path.resolve(root,rel);
 if(!files.localPath(full)||path.relative(root,full).split(path.sep).join('/')!==rel)return;
 return {root,full,rel,size:file.size,sha256:file.sha256};
}

// Reuse a digest for byte-range seeks only while the same local file and
// the authoritative receipt remain unchanged. No I/O during list rendering.
function player(){
 const cache=new Set();
 return async function play(req,res,resolve){
  res.set('Cache-Control','private, no-store');
  const gone=()=>res.status(404).json({error:'De gecontroleerde kopie is niet meer beschikbaar.'});
  try{
   const item=resolve();
   if(!item)return gone();
   const stat=await fs.lstat(item.full,{bigint:true});
   if(!stat.isFile()||stat.size!==BigInt(item.size)||path.relative(item.full,await fs.realpath(item.full)))return gone();
   const key=[item.full,item.sha256,stat.size,stat.dev,stat.ino,stat.ctimeNs,stat.mtimeNs].join('|');
   if(!cache.has(key)){
    const checked=await files.inspect(item.full,item);
    if(!checked.mp4)return gone();
    if(cache.size>=64)cache.delete(cache.values().next().value);
    cache.add(key);
   }
   if(req.destroyed||res.headersSent)return;
   const now=resolve();
   if(now?.full!==item.full||now.sha256!==item.sha256||now.size!==item.size)return gone();
   res.type('video/mp4').sendFile(item.rel,{root:item.root,dotfiles:'deny',cacheControl:false},err=>{
    if(!err||res.headersSent||req.destroyed)return;
    if(err.status===416)return res.status(416).set('Content-Range','bytes */'+item.size).end();
    gone();
   });
  }catch{if(!res.headersSent&&!req.destroyed)return gone()}
 };
}
module.exports={receipt,player};
