'use strict';
const fs=require('node:fs');
const os=require('node:os');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const test=require('node:test');
const reader=require('../lib/local-director');
const readerCache=require('../lib/reader-cache');

function workspace(t){
 const dir=fs.mkdtempSync(join(os.tmpdir(),'clipverse-reader-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 return dir;
}
const rows=['Can I invite your whole family?','How big is the place?','I rented an entire train.','What?'].map((text,i)=>({text,start:i*3,end:i*3+2}));
const scene={first:1,pivot:3,last:4,quote:'rented an entire train'};
const story={start:0,peak:6,end:11,kind:'dialogue-story'};
const options=(cache,ask)=>({settings:{},available:async()=>'reader-A',cache,ask});

test('restart reuses only numeric verified proposals, with the same model, clock and source text',async t=>{
 const dir=workspace(t);
 let reads=0;
 const ask=async()=>{reads++;return {scenes:[scene]};};
 const run=(lines=rows,mix={})=>reader.find(lines,{...options(readerCache(dir),ask),...mix});
 for(let i=0;i<2;i++)assert.deepEqual((await run()).result,[story]);
 assert.equal(reads,1);
 const file=join(dir,'reader-index.json');
 assert.doesNotMatch(fs.readFileSync(file,'utf8'),/entire|family|reader-A|rented|invite/);
 await run(rows,{available:async()=>'reader-B'});
 await run(rows.map((r,i)=>i===1?{...r,text:'How large?'}:r));
 await run(rows.map(r=>({...r,start:r.start+1,end:r.end+1})));
 assert.equal(reads,4);
 assert.deepEqual((await run(rows,{blocked:()=>true})).result,[]);
 assert.deepEqual((await run(rows,{available:async()=>undefined})).result,[]);
 assert.deepEqual((await run(rows,{settings:{gamingMode:true}})).result,[]);
 assert.equal(reads,4);
 const data=JSON.parse(fs.readFileSync(file,'utf8'));
 data.rows[0][2]=[[0,1,2]];
 fs.writeFileSync(file,JSON.stringify(data));
 assert.deepEqual((await run()).result,[story]);
 assert.equal(reads,5);
});

test('invalid, expired, corrupt and out-of-range entries fall back to a fresh read',async t=>{
 const dir=workspace(t),id='a'.repeat(64),now=Date.now(),file=join(dir,'reader-index.json');
 const book=readerCache(dir,()=>now);
 book.set(id,[['words',1,3]]);
 assert.equal(book.get(id),undefined);
 book.set(id,[]);
 assert.deepEqual(readerCache(dir,()=>now).get(id),[]);
 assert.equal(readerCache(dir,()=>now+7*86400000).get(id),undefined);
 fs.writeFileSync(file,'{"rows":');
 assert.equal(readerCache(dir).get(id),undefined);
 let reads=0;
 for(const entry of [[[3,1,2]],[[0,1,40]],'malformed',[[0,2,2,5]]]){
  const opts=options({get:()=>entry,set:()=>{}},async()=>{reads++;return {scenes:[scene]};});
  assert.deepEqual((await reader.find(rows,opts)).result,[story]);
 }
 assert.equal(reads,4);
});
test('a read-only or removed cache never interrupts editing or writes elsewhere',async t=>{
 const dir=workspace(t),cache=readerCache(join(dir,'not-created'));
 assert.deepEqual((await reader.find(rows,options(cache,async()=>({scenes:[scene]})))).result,[story]);
 assert.deepEqual(fs.readdirSync(dir),[]);
});
