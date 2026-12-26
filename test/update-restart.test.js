const assert = require('node:assert/strict');
const { test } = require('node:test');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const { openSync, closeSync } = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { DatabaseSync } = require('node:sqlite');

async function until(check, timeout = 12000) {
 const end = Date.now() + timeout;
 do {
  const result = await check().catch(() => null);
  if (result) return result;
  await delay(100);
 } while (Date.now() < end);
 throw Error('Geïsoleerde studio heeft de verwachte status niet bereikt.');
}

test('Windows-launcher herstart alleen de eigen studio na een actieve upload', {skip: process.platform !== 'win32', timeout: 60000}, async () => {
 const listener = http.createServer().listen(0, '127.0.0.1');
 await new Promise(resolve => listener.once('listening', resolve));
 const port = listener.address().port;
 await new Promise(resolve => listener.close(resolve));
 const run = 'update-restart-' + randomUUID();
 const dir = path.resolve('test-output', run, 'api');
 await fs.mkdir(dir, {recursive: true});
 const file = path.join(dir, 'fixture.mp4');
 await require('../lib/media').run(['-y', '-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=15',
  '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file], undefined, undefined, undefined, undefined, true);
 const original = await fs.readFile(file);
 const env = {...process.env, CLIPVERSE_TEST_RUN: run, CLIPVERSE_TEST_PORT: String(port), CLIPVERSE_TEST_DATA: ''};
 const base = `http://127.0.0.1:${port}`;
 const endpoint = base + '/api/update-restart';
 const command = ['scripts/launcher.js'];
 function start(log) {
  const fd = openSync(path.join(dir, log), 'w');
  try { return spawn(process.execPath, command, {env, windowsHide: true, stdio: ['ignore', fd, fd]}); }
  finally { closeSync(fd); }
 }
 const state = async () => {
  const r = await fetch(endpoint, {signal: AbortSignal.timeout(1000)});
  return r.ok && r.json();
 };
 const send = (body, headers = {}) => fetch(endpoint, {
  method: 'POST', headers: {'Content-Type': 'application/json', Origin: base, ...headers},
  body: JSON.stringify(body), signal: AbortSignal.timeout(3000)
 });
 let upload, stop, stalled;
 const launcherEnv = ['CLIPVERSE_TEST_RUN', 'CLIPVERSE_TEST_PORT', 'CLIPVERSE_TEST_DATA'];
 const previousEnv = Object.fromEntries(launcherEnv.map(key => [key, process.env[key]]));
 try {
  for (const key of launcherEnv) process.env[key] = env[key];
  stop = await require('../scripts/launcher').launch();
  const first = await until(async () => (await state())?.available && state());
  assert.equal(first.phase, 'idle');
  const page = await (await fetch(base)).text();
  assert.match(page, /<button[^>]+id="updateRestart"[^>]*>Herstart na taken<\/button>/);
  assert.match(page, /<button[^>]+id="restartNow"[^>]*>Nu herstarten<\/button>/);
  const duplicate = start('duplicate.log');
  assert.equal(await new Promise(resolve => duplicate.once('close', resolve)), 0);
  assert.match(await fs.readFile(path.join(dir, 'duplicate.log'), 'utf8'), /draait al/);
  assert.equal((await state()).instance, first.instance);
  for (const headers of [{Origin: ''}, {Origin: 'https://voorbeeld.invalid'}, {'X-Forwarded-For': '127.0.0.1'},
   {'Sec-Fetch-Site': 'cross-site'}, {'Content-Type': 'text/plain'}]) {
   assert.equal((await send({confirm: true}, headers)).status, 403, JSON.stringify(headers));
  }
  const invalidHost = await new Promise((resolve, reject) => {
   const req = http.request(endpoint, {method: 'POST', headers: {
    Host: 'voorbeeld.invalid', Origin: base, 'Content-Type': 'application/json'
   }}, res => {res.resume(); resolve(res.statusCode);});
   req.on('error', reject).end('{"confirm":true}');
  });
  assert.equal(invalidHost, 403);
  assert.equal((await send({})).status, 400);

  const edge = 'clipverse-restart-fixture';
  const prefix = Buffer.from(`--${edge}\r\nContent-Disposition: form-data; name="video"; filename="fixture.mp4"\r\nContent-Type: video/mp4\r\n\r\n`);
  const body = Buffer.concat([prefix, original, Buffer.from(`\r\n--${edge}--\r\n`)]);
  let resolveUpload, rejectUpload;
  const uploaded = new Promise((resolve, reject) => {resolveUpload = resolve; rejectUpload = reject;});
  uploaded.catch(() => {});
  upload = http.request(base + '/api/sources', {method: 'POST', headers: {
   'Content-Type': 'multipart/form-data; boundary=' + edge, 'Content-Length': body.length
  }}, async res => {
   try {
    assert.equal(res.statusCode, 201);
    const chunks = [];
    for await (const chunk of res) chunks.push(chunk);
    resolveUpload(JSON.parse(Buffer.concat(chunks).toString()).id);
   } catch (error) { rejectUpload(error); }
  });
  upload.on('error', rejectUpload);
  const split = prefix.length + 256;
  upload.write(body.subarray(0, split));
  await until(async () => (await fs.readdir(path.join(dir, 'uploads'))).length);
  assert.equal((await send({confirm: true})).status, 202);
  await delay(800);
  assert.equal((await state()).phase, 'waiting');
  assert.equal((await state()).instance, first.instance);
  assert.equal((await (await send({cancel: true})).json()).phase, 'idle');

  assert.equal((await send({confirm: true})).status, 202);
  stalled = require('node:net').connect(port, '127.0.0.1');
  await require('node:events').once(stalled, 'connect');
  stalled.on('error', () => stalled.destroy());
  stalled.write('GET / HTTP/1.1\r\nHost: localhost\r\n');
  upload.end(body.subarray(split));
  const sourceId = await uploaded;
  const afterUpload = await until(async () => {
   const current = await state();
   return current?.instance !== first.instance && current?.available && current;
  });
  assert.ok(stalled.destroyed);
  // Create an editable project through the same studio API.
  const draftResponse = await fetch(base + '/api/sources/' + sourceId + '/draft', {
   method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'
  });
  assert.equal(draftResponse.status, 201);
  const {id: clipId} = await draftResponse.json();
  const records = [
   ['plan-draft-fixture', 'planDraft', {id: 'plan-draft-fixture', clip: clipId, d: {title: 'Ontwerp'}}],
   ['schedule-fixture', 'submission', {id: 'schedule-fixture', waiting: true, at: Date.now() + 86400000}]
  ];
  const dbPath = path.join(dir, 'clipverse.sqlite');
  const db = new DatabaseSync(dbPath);
  const scratch = path.join(dir, 'tmp', 'live-analysis', randomUUID() + '.mp4');
  try {
   const [draft, [scheduleId, scheduleKind, schedule]] = records;
   const insert = db.prepare('INSERT INTO records VALUES (?,?,?)');
   insert.run(draft[0], draft[1], JSON.stringify(draft[2]));
   insert.run(scheduleId, scheduleKind, JSON.stringify({...schedule, at: Date.now() + 60000}));
   await fs.writeFile(scratch, original);
   assert.equal((await send({confirm: true})).status, 202);
   await delay(800);
   const deferred = await state();
   assert.equal(deferred.instance, afterUpload.instance);
   assert.equal(deferred.blockers.due, 1);
   db.prepare('UPDATE records SET body=? WHERE id=?').run(JSON.stringify(schedule), scheduleId);
  } finally { db.close(); }
  const second = await until(async () => {
   const current = await state();
   return current?.instance !== afterUpload.instance && current?.available && current;
  });
  assert.equal(second.installation, first.installation);
  assert.equal(second.phase, 'idle');
  assert.deepEqual(await fs.readFile(scratch), original);
  const studio = await (await fetch(base + '/api/state')).json();
  assert.ok(studio.clips.some(clip => clip.id === clipId));
  assert.ok(studio.sources.some(source => source.id === sourceId && !source.missing));
  const read = new DatabaseSync(dbPath, {readOnly: true});
  try {
   for (const [id, , value] of records) {
    assert.deepEqual(JSON.parse(read.prepare('SELECT body FROM records WHERE id=?').get(id).body), value);
   }
   const source = JSON.parse(read.prepare('SELECT body FROM records WHERE id=?').get(sourceId).body);
   assert.deepEqual(await fs.readFile(source.file), original);
  } finally { read.close(); }
 } finally {
  stalled?.destroy(); upload?.destroy();
  await stop?.();
  for (const key of launcherEnv) {
   if (previousEnv[key] === undefined) delete process.env[key];
   else process.env[key] = previousEnv[key];
  }
 }
});

test('Herstartknop vraagt bevestiging en ververst alleen na herstel van dezelfde studio', async () => {
 const source = await fs.readFile(path.join('public', 'update-restart.js'), 'utf8');
 const vm = require('node:vm');
 const controls = new Map();
 const replies = [], requests = [];
 const studio = {installation: 'eigen-studio', instance: 'eerste', available: true, phase: 'idle'};
 let confirmed = false, reloads = 0, time = 0, pending;
 vm.runInNewContext(source, {
  document: {querySelector(id) {
   if (!controls.has(id)) controls.set(id, {hidden: true});
   return controls.get(id);
  }},
  confirm: () => confirmed,
  location: {reload: () => { reloads++; }},
  fetch: async (url, options) => {
   requests.push({url, body: options.body});
   const reply = replies.shift();
   if (!reply) throw Error('Tijdelijk onbereikbaar');
   return Response.json(reply);
  },
  Date: {now: () => time}, setTimeout: fn => {pending = fn;}, clearTimeout: () => {pending = undefined;},
  AbortSignal
 });
 const turn = async () => {await new Promise(resolve => setImmediate(resolve));};
 await controls.get('#updateRestart').onclick();
 assert.deepEqual(requests,[{url:'/api/update-restart',body:undefined}], 'Bij openen alleen de status opvragen');
 confirmed = true;
 const waiting = {...studio, phase: 'waiting', blockers: {monitors: 1}};
 replies.push(studio, waiting, waiting);
 await controls.get('#updateRestart').onclick();
 await turn();
 assert.match(controls.get('#restartStatus').textContent, /1 actieve monitor/);
 assert.equal(controls.get('#cancelUpdateRestart').hidden, false);
 assert.equal(requests.filter(req => req.body).length, 1);
 pending();
 await turn();
 assert.match(controls.get('#restartStatus').textContent, /opnieuw verbonden/);
 time = 61000;
 replies.push({...studio, installation: 'andere-studio', instance: 'andere-server'});
 pending();
 await turn();
 assert.equal(reloads, 0);
 assert.match(controls.get('#restartStatus').textContent, /start-clipverse\.cmd/);
 assert.equal(controls.get('#checkUpdateRestart').hidden, false);
 replies.push({...studio, instance: 'tweede', available: false});
 controls.get('#checkUpdateRestart').onclick();
 await turn();
 assert.equal(reloads, 0);
 replies.push({...studio, instance: 'tweede'});
 pending();
 await turn();
 assert.equal(reloads, 1);
 assert.equal(requests.filter(req => req.body).length, 1);
});

test('Nu herstarten bewaart het concept en vraagt direct opnieuw starten aan',async()=>{
 const controls=new Map(),calls=[];
 const studio={installation:'test',instance:'one',available:true,phase:'idle'};
 const context={
  document:{querySelector(id){if(!controls.has(id))controls.set(id,{});return controls.get(id)}},
  saveBeforeRestart:async()=>calls.push('save'),confirm:()=>true,
  fetch:async(_,opts)=>{if(opts.body)calls.push(JSON.parse(opts.body));return Response.json(studio)},
  AbortSignal,clearTimeout,setTimeout,location:{reload(){}}
 };
 require('node:vm').runInNewContext(await fs.readFile('public/update-restart.js','utf8'),context);
 await controls.get('#restartNow').onclick();
 assert.deepEqual(calls,['save',{confirm:true,now:true}]);
 context.saveBeforeRestart=async()=>{throw Error('Conflict')};
 await controls.get('#restartNow').onclick();
 assert.equal(calls.length,2);
});
test('Pagina hervat een lopende herstart zonder opnieuw te posten',async()=>{
 const controls=new Map(),calls=[];
 const context={document:{querySelector(id){if(!controls.has(id))controls.set(id,{});return controls.get(id)}},
  fetch:async(_,opts)=>{calls.push(opts.body);return Response.json({installation:'test',instance:'one',available:true,phase:'waiting',immediate:true,blockers:{work:1}})},
  AbortSignal,clearTimeout,setTimeout:()=>{}
 };
 require('node:vm').runInNewContext(await fs.readFile('public/update-restart.js','utf8'),context);
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(calls,[undefined,undefined]);
 assert.equal(controls.get('#restartNow').disabled,true);
 assert.match(controls.get('#restartStatus').textContent,/Taken bewaren/);
});
test('Direct herstarten onderbreekt monitors één keer en wacht op veilig afsluiten',async t=>{
 const app=require('express')();
 let monitors=3,stops=0,restarts=0;
 require('../lib/update-restart').restartControl(app,{
  available:()=>true,interrupt:()=>{stops++},blockers:()=>({monitors}),shutdown:()=>{restarts++}
 });
 const server=app.listen(0,'127.0.0.1');
 await require('node:events').once(server,'listening');
 t.after(()=>server.close());
 const base='http://127.0.0.1:'+server.address().port;
 const request=async now=>fetch(base+'/api/update-restart',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({confirm:true,now})});
 await request(false);
 assert.equal(stops,0);
 await request(true);await request(true);
 assert.equal(stops,1);
 await delay(600);assert.equal(restarts,0);
 monitors=0;await until(async()=>restarts===1);
});
