// Alleen lokale FFmpeg-fixture, geïsoleerde SQLite en DOM zonder providerverkeer.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const {parseHTML}=require('../test-output/ui-tools/node_modules/linkedom');
const {document,window}=parseHTML(fs.readFileSync('public/index.html','utf8'));
const $=s=>document.querySelector(s);
process.env.CLIPVERSE_TEST_RUN='publish-'+require('node:crypto').randomUUID();
process.env.CLIPVERSE_CPU_ONLY='1';
const {db,createServer}=require('../server'),media=require('../lib/media');
const dir=path.resolve('test-output',process.env.CLIPVERSE_TEST_RUN,'api');
const file=path.join(dir,'exports','test.mp4');
const server=createServer().listen(0,'127.0.0.1');
(async()=>{
 await media.run(['-y','-f','lavfi','-i','testsrc2=s=270x480:r=24','-t','1','-c:v','libx264',file],undefined,undefined,undefined,undefined,true);
 db.prepare('INSERT INTO records VALUES(?,?,?)').run('demo','clip',JSON.stringify({id:'demo',revision:2,title:'Test',export:{file:'test.mp4',revision:2}}));
 const origin='http://127.0.0.1:'+server.address().port;
 const post=async(url,data)=>{
  assert.ok(url.startsWith('/api/publishing/'));
  const r=await fetch(origin+url,{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(data)});
  if(!r.ok)throw Error(await r.text());return r.json();
 };
 const dialog=$('#publishDialog');
 dialog.showModal=()=>dialog.open=true;
 dialog.close=()=>{dialog.open=false;dialog.onclose()};
 const form={title:'Bewaren',caption:'test'};
 let copied;
 vm.runInNewContext(fs.readFileSync('public/publish.js','utf8'),{document,window,$,post,esc:String,safeUrl:()=>'',location:{hash:'#library'},clearTimeout,setTimeout,
  navigator:{clipboard:{writeText:async text=>{copied=text}}},FormData:class{constructor(){return Object.entries(form)}}});
 await window.openPublication('demo');
 assert.ok($('#publication video'),dialog.textContent);
 const src=$('#publication video').getAttribute('src');
 const response=await fetch(origin+src);
 assert.equal(response.status,200);
 const copy=path.join(dir,'copy.mp4');
 fs.writeFileSync(copy,Buffer.from(await response.arrayBuffer()));
 assert.deepEqual(fs.readFileSync(copy),fs.readFileSync(file));
 await media.run(['-xerror','-i',copy,'-f','null','-']);
 assert.equal($('#pubSettings [name=privacy] option[selected]'),null);
 assert.equal($('#publication [data-do=confirm]'),null);
 const destinations=[...document.querySelectorAll('#pubSettings fieldset')];
 assert.deepEqual(destinations.map(fieldset=>fieldset.querySelector('a[target="_blank"]').getAttribute('href')),
  ['https://www.youtube.com/upload','https://www.tiktok.com/upload']);
 for(const fieldset of destinations){
  const download=await fetch(origin+fieldset.querySelector('a[download]').getAttribute('href'));
  assert.equal(download.status,200);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()),fs.readFileSync(file));
  await $('#publication').onclick({target:fieldset.querySelector('[data-do=copy]')});
  assert.equal(copied,'Bewaren\n\ntest');
 }
 await $('#publication').onclick({target:$('[data-do=draft]')});
 dialog.close();
 await window.openPublication('demo');
 assert.equal($('#pubSettings [name=title]').textContent,'Bewaren');
 const {DatabaseSync}=require('node:sqlite');
 const reopened=new DatabaseSync(path.join(dir,'clipverse.sqlite'),{readOnly:true});
 assert.equal(JSON.parse(reopened.prepare("SELECT body FROM records WHERE kind='publicationDraft'").get().body).d.title,'Bewaren');
 reopened.close();
 console.log('OK: lokale MP4, decode, DOM, handmatige routes, SQLite-concept');
})().catch(err=>{console.error(err);process.exitCode=1}).finally(()=>{server.close();db.close()});
