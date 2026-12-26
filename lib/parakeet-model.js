'use strict';
// See docs/local-speech.md for provenance, licence and the offline installer.
// Never run a model based on the name or on a digest supplied by a project.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const revision='14bad591109f9512ad41f964d38c55b3c5d4a67e';
const directory=path.resolve(__dirname,'../data/models/parakeet-v3-'+revision.slice(0,8));
const assets={
 "config.json": [
  221,
  "eaab520009b972fb278a2ecdadb80661031aac7d14cda8b23b6a89eefe1ddd1c"
 ],
 "decoder_joint-model.int8.onnx": [
  23543873,
  "4a4a463225c6fb65618ce2d26b4a38e825a372a170b7dcbc1cd23a3e6d6dc5b0"
 ],
 "encoder-model.int8.onnx": [
  636386400,
  "9aae7296cc0207f48dab8f983a8a359ec21cf7bdc224d0e70af1a817681cc441"
 ],
 "nemo128.onnx": [
  138778,
  "52a876971ab68a567d3654ae5790234601146ca2808381204e00fdc5b99a3c07"
 ],
 "vocab.txt": [
  93939,
  "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d"
 ]
};

function present(dir=directory){
 try{
  return fs.lstatSync(dir).isDirectory()&&Object.entries(assets).every(([name,[size]])=>{
   const info=fs.lstatSync(path.join(dir,name));
   return info.isFile()&&size===info.size;
  });
 }catch{return false}
}
async function verified(dir,name,signal){
 if(!Object.hasOwn(assets,name))throw Error('Onbekend spraakbestand.');
 const file=path.join(dir,name),[size,want]=assets[name];
 signal?.throwIfAborted();
 const info=await fs.promises.lstat(file);
 if(!info.isFile()||info.size!==size)throw Error('Ongeldig spraakbestand '+name);
 const hash=crypto.createHash('sha256');
 // Feed the very same verified bytes to ORT. Use bounded chunks to give
 // cancellation and the studio's UI time to run on slow disks.
 const data=Buffer.allocUnsafeSlow(size);
 let at=0;
 for await(const b of fs.createReadStream(file,{highWaterMark:1024*1024,signal})){
  if(at+b.length>size)throw Error('Spraakbestand gewijzigd.');
  b.copy(data,at);
  hash.update(b);
  at+=b.length;
 }
 signal?.throwIfAborted();
 if(at!==size||hash.digest('hex')!==want)throw Error('Spraakbestand afgekeurd '+name);
 return data;
}
async function install(source,dir=directory){
 const f=fs.promises;
 if(!present(source))throw Error('De vijf vereiste modelbestanden ontbreken of hebben een andere grootte.');
 if(present(dir)){
  for(const name of Object.keys(assets))await verified(dir,name);
  return false;
 }
 // A failed copy must never replace a partial installation or remove data
 // outside our own newly allocated staging directory.
 if(fs.existsSync(dir))throw Error('Bestaande modelmap is onvolledig en blijft ongewijzigd.');
 const parent=path.dirname(dir);
 await f.mkdir(parent,{recursive:true});
 if(!(await f.lstat(parent)).isDirectory())throw Error('Gebruik een lokale modelmap.');
 const temp=await f.mkdtemp(path.join(parent,'.install-parakeet-'));
 try{
  for(const name of Object.keys(assets)){
   await f.copyFile(path.join(source,name),path.join(temp,name),fs.constants.COPYFILE_EXCL);
   await verified(temp,name);
  }
  if(fs.existsSync(dir))throw Error('Modelmap is intussen aangemaakt.');
  await f.rename(temp,dir);
  return true;
 }finally{
  if(path.dirname(temp)===parent&&path.basename(temp).startsWith('.install-parakeet-')){
   for(const name of Object.keys(assets))await f.unlink(path.join(temp,name)).catch(()=>{});
   await f.rmdir(temp).catch(()=>{});
  }
 }
}
module.exports={revision,directory,present,verified,install};
