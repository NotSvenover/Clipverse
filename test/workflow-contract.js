'use strict';
// A separate process keeps the database, port and network guard isolated.
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto'),{once}=require('node:events');
const run='workflow-'+randomUUID();
Object.assign(process.env,{CLIPVERSE_TEST_RUN:run,CLIPVERSE_OFFLINE:'1',CLIPVERSE_CPU_ONLY:'1'});
const get=global.fetch;
global.fetch=()=>{throw Error('Network access disabled during route inventory')};
const {app,db,createServer}=require('../server');
const server=createServer();
async function check(){
 const root=path.resolve(__dirname,'..');
 assert.equal(path.resolve(db.prepare('pragma database_list').get().file),path.join(root,'test-output',run,'api','clipverse.sqlite'));
 const routes=app.router.stack.flatMap(layer=>layer.route?
  Object.keys(layer.route.methods).map(method=>method.toUpperCase()+' '+layer.route.path):[]).sort();
 const inventory=fs.readFileSync(path.join(root,'docs/research/workflow-owners.md'),'utf8');
 const mapped=[],ids=[];
 for(const section of inventory.split(/^### /m).slice(1)){
  if(!/^(W\d\d|SHELL) · /.test(section))continue;
  const items=Array.from(section.matchAll(/^- `([A-Z]+ \/[^`]+)`$/gm),m=>m[1]);
  assert.ok(items.length,section.slice(0,20));
  mapped.push(...items);ids.push(section.split(' ')[0]);
 }
 assert.deepEqual(ids,[...Array.from({length:15},(_,i)=>'W'+String(i+1).padStart(2,'0')),'SHELL']);
 assert.equal(routes.length,new Set(routes).size,'duplicate route registration');
 assert.deepEqual(mapped.sort(),routes);
 const html=fs.readFileSync(path.join(root,'public/index.html'),'utf8');
 const views=Array.from(html.matchAll(/<section\b(?=[^>]*\bclass="view")(?=[^>]*\bid="([^"]+)")/g),m=>m[1]);
 assert.equal(new Set(views).size,13);
 const pages=[...views,'mine','projects'];
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port;
 const versionReply=await get(base+'/api/studio-version',{signal:AbortSignal.timeout(3000)});
 assert.equal(versionReply.headers.get('cache-control'),'no-store');
 const version=await versionReply.json();
 assert.equal(version.current,true);assert.match(version.version,/^[0-9a-f]{64}$/);
 for(const page of pages){
  const res=await get(base+'/'+page,{redirect:'manual',signal:AbortSignal.timeout(3000)});
  assert.equal(res.status,302,page);
  assert.equal(res.headers.get('location'),'/#'+page);
  await res.body.cancel();
 }
 const response=await get(base+'/motion/index.html',{redirect:'manual',signal:AbortSignal.timeout(3000)});
 assert.equal(response.status,200);assert.match(await response.text(),/id="version"/);
 assert.equal(db.prepare("SELECT count(*) n FROM records WHERE kind IN ('job','monitor','submission','clip','planDraft')").get().n,0);
 console.log('PASS',routes.length,'unique registrations,',pages.length,'redirects, Motion, no work or publishing records');
}
check().catch(error=>{console.error(error);process.exitCode=1}).finally(async()=>{
 if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r))}
 db.close();global.fetch=get;
});
