'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {createHash}=require('node:crypto');
const {match,resolve}=require('../lib/dialogue-archive');

const cue=(text,start=0,end=start+.8)=>({text,start,end});
const intro=cue('Aurora versus Red Fox.',.07);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
async function fixture(t){
 const data=await fs.mkdtemp(path.join(os.tmpdir(),'cv-dialogue-'));
 t.after(()=>fs.rm(data,{recursive:true,force:true,maxRetries:3}));
 const dir=path.join(data,'dialogue-archive'),file=path.join(dir,'sample.mp4');
 await fs.mkdir(dir);
 const bytes=await fs.readFile(path.join(__dirname,'../assets/cutaways/cookie.mp4'));
 await fs.writeFile(file,bytes);
 const entry={label:'A previous race',library:'local',file:'sample.mp4',scope:'silent-review',approved:true,
  size:bytes.length,sha256:digest(bytes),entities:['Aurora','Red Fox'],links:['vs','versus','races'],
  followup:{question:'Will Red Fox race again',reply:'They race again today'},
  ranges:[{id:'race-1',seek:0,duration:.6,crop:{x:0,y:20,w:720,h:420},clean:true},
   {id:'race-2',seek:.65,duration:.6,crop:{x:20,y:10,w:640,h:460},clean:true}]};
 const manifest=path.join(data,'approved-dialogue-archive.json');
 const save=(...entries)=>fs.writeFile(manifest,JSON.stringify({version:1,entries}));
 const choose=(captions=[intro],duration=20)=>match({data,captions,duration});
 await save(entry);
 return {data,entry,file,bytes,manifest,save,choose};
}

test('only explicit spoken matches trigger the approved silent crops, including adjacent subtitle fragments',async t=>{
 const {choose,file,data,entry}=await fixture(t);
 const result=await choose([intro,cue('RED FOX vs.',9),cue('Aurora!',9.9)]);
 assert.deepEqual(result,entry.ranges.map(({id,seek,duration,crop},i)=>({
  file,id,seek,duration,crop,label:entry.label,at:i?9:0,mute:true})));
 const {at,...asset}=result[1];
 assert.deepEqual(await resolve({data,id:asset.id}),asset);
 assert.equal(await resolve({data,id:'race-3',file}),undefined);
 assert.equal(await resolve({data,id:'../sample.mp4'}),undefined);
 assert.deepEqual(await choose([intro],1),[]);
});

test('an optional callback needs both the named question and a prompt, specific reply after the original pair',async t=>{
 const {choose}=await fixture(t);
 const ask=[cue('Will Red',4),cue('Fox race again?',5)],reply=cue('They race again today.',8);
 assert.deepEqual((await choose([intro,...ask,reply])).map(r=>r.at),[0,8]);
 assert.deepEqual(await choose([...ask,reply]),[]);
 for(const rest of [[reply],[...ask,cue(reply.text,17)],[...ask,cue('Green versus Gold.',6),reply],
  [...ask,{...reply,chapterStart:true}],[...ask,cue('They raced last year.',8)]]){
  assert.equal((await choose([intro,...rest])).length,1);
 }
});

test('a later name uses its actual word time and uncertain or non-verbatim alignment is ignored',async t=>{
 const {choose}=await fixture(t);
 const row=cue('Today we have Aurora versus Red Fox.',0,3.5);
 row.words=row.text.split(' ').map((text,i)=>cue(text,i*.5,i*.5+.5));
 assert.deepEqual((await choose([row])).map(r=>r.at),[1.5]);
 row.words[3].uncertain=true;
 assert.deepEqual(await choose([row]),[]);
 row.words[3]=cue('Another',1.5,2);
 assert.deepEqual(await choose([row]),[]);
});

test('partial names, unrelated topics, unsupported timing, distant words and ambiguous assets never trigger',async t=>{
 const {choose,entry,save}=await fixture(t);
 for(const text of ['Aurora versus Red','Aurora and Red Fox','Aurora versus Red Foxes','Auroras versus Red Fox',
  'Red Fox vs Other. Aurora won.','Fake Aurora versus Red Fox','Aurora vs Red\u200b Fox','@Aurora vs Red Fox',
  'Aurora. Versus Red Fox']){
  assert.deepEqual(await choose([cue(text)]),[],text);
 }
 for(const rows of [[cue('Aurora vs'),cue('Red Fox',4)],[cue('Aurora.'),cue('vs Red Fox',1)],
  [{...cue('Aurora'),speaker:1},{...cue('versus Red Fox',1),speaker:2}],
  [cue('Aurora vs'),{...cue('Red Fox',1),chapterStart:true}],[{...intro,timing:'estimated'}],
  [cue('Spoof'),cue(intro.text,1)],[{...intro,translated:true}],[{...intro,sensitive:true}],
  [{...intro,uncertain:true}],[{...intro,start:NaN}],[{...intro,end:Infinity}],[{...intro,end:0}]]){
  assert.deepEqual(await choose(rows),[]);
 }
 await save(entry,{...entry,ranges:entry.ranges.map(r=>({...r,id:r.id+'b'}))});
 assert.deepEqual(await choose(),[]);
});

test('the configured desktop library is explicit and replaceable, asset approval and hash are checked again by id',async t=>{
 const {data,entry,save,choose,file,bytes}=await fixture(t);
 await save({...entry,library:'desktop'});
 assert.deepEqual(await choose(),[]);
 await fs.writeFile(path.join(data,'desktop-library.json'),JSON.stringify({root:path.dirname(file)}));
 const [{id}]=await choose();
 await save({...entry,approved:false});
 assert.equal(await resolve({data,id}),undefined);
 await save(entry);
 bytes[bytes.length-1]^=1;
 await fs.writeFile(file,bytes);
 assert.equal(await resolve({data,id}),undefined);
 assert.deepEqual(await choose(),[]);
});

test('manifest or clip errors degrade to no insert, never to filename inference or an unchecked crop',async t=>{
 const {entry,save,manifest,choose,file}=await fixture(t);
 await fs.unlink(manifest);
 assert.deepEqual(await choose(),[]);
 await fs.writeFile(manifest,'{');
 assert.deepEqual(await choose(),[]);
 const [r]=entry.ranges;
 for(const patch of [{approved:'true'},{scope:'publish'},{revoked:true},{size:entry.size+1},{sha256:'f'.repeat(64)},
  {entities:['Aurora','aurora']},{file:'../dialogue-archive/sample.mp4'},{file:'https://example.test/a.mp4'},
  {file:'//host/share/a.mp4'},{file},{file:'sample.mp4:stream.mp4'},{ranges:[r,r]},
  ...[{seek:-1},{duration:1.6},{clean:false},{crop:{...r.crop,w:722}},{crop:{...r.crop,x:1}},
   {crop:{...r.crop,h:0}}].map(p=>({ranges:[{...r,...p}],followup:null}))]){
  await save({...entry,...patch});
  assert.deepEqual(await choose(),[],JSON.stringify(patch));
 }
 const bytes=Buffer.from('0000ftypisom this is not a movie');
 await fs.writeFile(file,bytes);
 await save({...entry,sha256:digest(bytes),size:bytes.length});
 assert.deepEqual(await choose(),[]);
});

test('a junction inside the archive cannot redirect an approved path',async t=>{
 const {entry,save,choose,file,data}=await fixture(t);
 const target=path.join(data,'elsewhere');
 await fs.mkdir(target);
 await fs.copyFile(file,path.join(target,'sample.mp4'));
 await fs.symlink(target,path.join(path.dirname(file),'redirect'),'junction');
 await save({...entry,file:'redirect/sample.mp4'});
 assert.deepEqual(await choose(),[]);
});
