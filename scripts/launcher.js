const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const { createHash, randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');

const root = fs.realpathSync(path.join(__dirname, '..'));
const run = process.env.CLIPVERSE_TEST_RUN;
const mode = process.env.CLIPVERSE_TEST_DATA;
const testPort = process.env.CLIPVERSE_TEST_PORT;
const exitForUpdate = 75;
const installation = createHash('sha256')
 .update(JSON.stringify([process.platform === 'win32' ? root.toLowerCase() : root, run || '', run ? '' : mode || '']))
 .digest('hex').slice(0, 32);
const lockName = process.platform === 'win32' ? '\\\\.\\pipe\\clipverse-' + installation :
 path.join(root, 'test-output', '.clipverse-' + installation + '.sock');

function address() {
 if (run && !/^[a-z0-9-]+$/.test(run)) throw Error('Ongeldige naam voor de geïsoleerde test.');
 if (testPort && (!run || !/^\d+$/.test(testPort) || +testPort < 1024 || +testPort > 65535 ||
     [3211, 3212, 3213].includes(+testPort))) throw Error('Ongeldige geïsoleerde testpoort.');
 return `http://127.0.0.1:${testPort ? +testPort : mode === 'viral' ? 3213 : mode === '1' || run ? 3211 : 3212}`;
}

async function startWorker() {
 const url = new URL(address());
 const instance = process.env.CLIPVERSE_WORKER_INSTANCE;
 const controlPort = Number(process.env.CLIPVERSE_CONTROL_PORT);
 if (!instance || !controlPort) throw Error('Start de studio via de CLIPVERSE-launcher.');
 const supervisor = net.connect(controlPort, '127.0.0.1');
 await new Promise((resolve, reject) => {
  supervisor.once('connect', resolve);
  supervisor.on('error', reject);
 });
 let studio;
 // Bind before loading SQLite or running recovery. A busy port leaves all storage untouched.
 const server = http.createServer({requestTimeout: 0}, (req, res) => {
  if (studio) return studio.app(req, res);
  res.writeHead(503).end('CLIPVERSE wordt geladen.');
 });
 server.on('error', error => {
  console.error(error.code === 'EADDRINUSE' ? 'De poort is al bezet. Sluit een eerdere studio alleen af zodra haar taken klaar zijn.' : error.message);
  process.exitCode = 1;
  supervisor.destroy();
 });
 server.listen(+url.port, url.hostname, () => {
  void (async () => {
   studio = require('../server');
   await studio.startManaged({
    installation, instance, updating: process.env.CLIPVERSE_WORKER_UPDATING === '1',
    previousInstance: process.env.CLIPVERSE_PREVIOUS_WORKER,
    connected: () => !supervisor.destroyed,
    shutdown: () => {
     // restartControl has drained API work. A stalled browser socket can still block close.
     server.close(() => {
      studio.db.close();
      process.exit(exitForUpdate);
     });
     setTimeout(() => server.closeAllConnections(), 2000).unref();
    }
   });
  })().catch(error => {
   console.error('CLIPVERSE kon niet starten:', error.message);
   server.close(() => process.exit(1));
  });
 });
}

async function health(url) {
 const response = await fetch(url + '/api/update-restart', {signal: AbortSignal.timeout(1000)}).catch(() => null);
 return response?.ok ? response.json().catch(() => null) : null;
}

async function openExisting(url, open) {
 const end = Date.now() + 12000;
 do {
  const state = await health(url);
  if (state?.installation === installation && state.phase !== 'restarting') {
   if (open) openBrowser(url);
   else console.log('CLIPVERSE draait al op ' + url);
   return;
  }
  await delay(350);
 } while (Date.now() < end);
 throw Error('De launcher draait al, maar de studio reageert nog niet. Controleer het oorspronkelijke CLIPVERSE-venster.');
}

function openBrowser(url) {
 const fallback = () => console.log('Open CLIPVERSE op ' + url);
 try {
  spawn('cmd.exe', ['/d', '/c', 'start', '""', url], {stdio: 'inherit', windowsHide: true}).on('error', fallback);
 } catch { fallback(); }
}

async function launch({open = false} = {}) {
 const url = address();
 const lock = net.createServer(socket => socket.destroy());
 try {
  if (process.platform !== 'win32') fs.mkdirSync(path.dirname(lockName), {recursive: true});
  await new Promise((resolve, reject) => {
   lock.once('error', reject);
   lock.listen({path: lockName, exclusive: true}, resolve);
  });
 } catch (error) {
  if (error.code === 'EADDRINUSE') return openExisting(url, open);
  throw error;
 }
 const control = net.createServer(socket => socket.on('error', () => socket.destroy()));
 try {
  await new Promise((resolve, reject) => {
   control.once('error', reject);
   control.listen(0, '127.0.0.1', resolve);
  });
 } catch (error) {
  lock.close();
  throw error;
 }
 let child, closing = false;
 function release() {
  control.close();
  lock.close();
 }
 function start(previous = '') {
  const restarting = Boolean(previous);
  const instance = randomUUID();
  try {
   child = spawn(process.execPath, [__filename, '--worker'], {
    cwd: root, windowsHide: true, stdio: 'inherit',
    env: {...process.env, CLIPVERSE_WORKER_INSTANCE: instance, CLIPVERSE_CONTROL_PORT: String(control.address().port),
     CLIPVERSE_PREVIOUS_WORKER: previous, CLIPVERSE_WORKER_UPDATING: restarting ? '1' : '0'}
   });
  } catch (error) {
   release();
   console.error('CLIPVERSE kon niet starten:', error.message);
   process.exitCode = 1;
   return;
  }
  let alive = true;
  void (async () => {
   const end = Date.now() + 60000;
   while (alive && Date.now() < end) {
    const state = await health(url);
    if (alive && state?.instance === instance && state.available) {
     console.log('CLIPVERSE gereed op ' + url);
     if (open && !restarting) openBrowser(url);
     return;
    }
    if (alive) await delay(350);
   }
   if (alive) console.error('CLIPVERSE reageert nog niet. Controleer dit venster en open ' + url + ' zodra de studio klaar is.');
  })();
  child.once('error', error => console.error('CLIPVERSE kon niet starten:', error.message));
  child.once('close', code => {
   alive = false;
   if (!closing && code === exitForUpdate) start(instance);
   else {
    release();
    if (!closing) process.exitCode = code ?? 1;
   }
  });
 }
 start();
 return () => new Promise(resolve => {
  closing = true;
  if (!child || child.exitCode !== null || child.signalCode !== null) return resolve();
  child.once('close', resolve);
  child.kill();
 });
}

function main() {
 void (require.main === module && process.argv.includes('--worker') ? startWorker() :
  launch({open: process.argv.includes('--open')})).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
 });
}
if (require.main === module) main();
module.exports = { main, launch };
