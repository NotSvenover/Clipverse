'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {register}=require('../lib/sound-library');
function memory(DATA,db=new Map()){
 const endpoints=new Map();
 const route=(path,fn)=>endpoints.set(path,fn);
 register({get:route,post:route},{DATA,get:id=>db.get(id),save:(_,item)=>db.set(item.id,item)});
 return (url,id,rating)=>{
  const response={code:200,status(n){this.code=n;return this},set(){return this},json(data){this.data=data}};
  endpoints.get('/api/sounds'+url)({params:{id},body:{rating}},response);
  return response;
 };
}
test('Private sound pack supports listening, persistent choices and editable layers',t=>{
 const DATA=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'clipverse-sounds-'));
 t.after(()=>fs.rmSync(DATA,{recursive:true,force:true}));
 const db=new Map();
 assert.deepEqual(memory(DATA,db)('').data.items,[]);
 const folder=path.join(DATA,'sound-library');
 fs.mkdirSync(folder);
 const bytes=Buffer.alloc(48044);
 bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);
 bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);
 bytes.writeUInt32LE(24000,24);bytes.writeUInt32LE(48000,28);bytes.writeUInt16LE(2,32);
 bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(48000,40);
 const sha=require('node:crypto').createHash('sha256').update(bytes).digest('hex');
 const file=path.join(folder,sha+'.wav'),index=path.join(folder,'index.json');
 fs.writeFileSync(file,bytes);
 const row={id:'m001',sha,name:'Ping',group:'Reacties',hint:'Vraag',artist:'Test',source:'',bars:[1]};
 fs.writeFileSync(index,JSON.stringify([{...row,id:'../server'},row,{...row,id:'m002'}]));
 const api=memory(DATA,db);
 assert.deepEqual(api('').data,{items:[row],ratings:{}});
 const use='/:id/track',vote='/:id/rating';
 assert.equal(api(use,'../server').code,409);
 assert.equal(api(vote,row.id,'invalid').code,400);
 assert.equal(api(vote,'constructor','good').code,400);
 for(const rating of [null,'bad','maybe']){
  api(vote,row.id,rating);
  assert.equal(api(use,row.id).code,409);
 }
 api(vote,row.id,'good');
 assert.equal(memory(DATA,db)('').data.ratings[row.id],'good');
 const track=api(use,row.id).data;
 assert.equal(track.file,undefined);
 assert.equal(track.id,api(use,row.id).data.id);
 assert.equal(track.duration,1);
 const layer={id:'slot',kind:'sound',assetId:track.id,cleared:true,credit:'Test',at:.4,duration:track.duration};
 assert.equal(require('../lib/layers').options({layers:[layer]}).layers[0].assetId,track.id);
 assert.equal(db.get(track.id).file,file);
 fs.writeFileSync(index,JSON.stringify([{...row,id:'m003'}]));
 assert.equal(memory(DATA,db)('').data.ratings.m003,'good');
 fs.writeFileSync(file,Buffer.alloc(6));
 assert.equal(api(use,row.id).code,409);
 api(vote,row.id,null);
 assert.deepEqual(api('').data.ratings,{});
 assert.equal(db.size,2);
});
