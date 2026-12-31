'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {records}=require('../lib/record-store');
const {createPlanner}=require('../lib/planner');

test('existing rows, saves, moves and deletes give the same ordered library slice',t=>{
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 db.exec('CREATE TABLE records(id TEXT PRIMARY KEY,kind TEXT NOT NULL,body TEXT NOT NULL)');
 db.prepare('INSERT INTO records VALUES (?,?,?)').run('9','clip',JSON.stringify({id:'9',sourceId:'a'}));
 const {save,get,all}=records(db);
 save('clip',{id:'8',sourceId:'a',trashedAt:123});
 save('clip',{id:'7',sourceId:'b',layers:[{sourceId:'a'}]});
 save('clip',{id:'6',sourceId:'a-one'});
 save('transcript',{id:'5',sourceId:'a'});
 save('clip',{id:'4'});
 assert.deepEqual(all('clip','a').map(c=>c.id),['9','8']);
 assert.deepEqual(all('transcript','a').map(c=>c.id),['5']);
 assert.deepEqual(all('clip',undefined),[]);
 assert.deepEqual(all('clip',null),[]);
 assert.deepEqual(all('clip',"' OR 1 = 1"),[]);
 assert.throws(()=>all('source','a'));
 const item=all('clip','a')[0];
 item.sourceId='b';
 assert.equal(get(item.id,'clip').sourceId,'a');
 assert.equal(get(item.id,'transcript'),null);
 save('clip',item);
 db.prepare("DELETE FROM records WHERE id='8'").run();
 assert.deepEqual(all('clip','a'),[]);
 assert.deepEqual(records(db).all('clip','b'),all('clip').filter(c=>c.sourceId==='b'));
 assert.equal(all('clip').length,4);
});
test('planner skips the archive for edited captions, scopes fallback to the current source and job',()=>{
 const clip={sourceId:'stream',id:'a',analysisJobId:'analysis',start:1,end:8};
 const captions=[{start:1,end:3,text:'Can you tell me what happened?'},{start:3,end:6,text:'He lost his keys again.'}];
 const calls=[];
 const planner=createPlanner({get:()=>null,all:(kind,id)=>{
  calls.push([kind,id]);
  return [{sourceId:id,jobId:'other',segments:[{start:1,end:2,text:'Wrong stream.'}]},
   {sourceId:id,jobId:clip.analysisJobId,segments:captions}];
 }});
 const direct=planner.suggestions({...clip,captions},'tiktok',{},0);
 assert.equal(calls.length,0);
 const fallback=planner.suggestions(clip,'tiktok',{},0);
 assert.deepEqual(calls,[['transcript','stream']]);
 assert.deepEqual(direct.options,fallback.options);
 assert.deepEqual(direct.values,fallback.values);
});
