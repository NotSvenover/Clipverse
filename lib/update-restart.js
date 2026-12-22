const crypto = require('node:crypto');

function restartControl(app, options) {
 const { available, shutdown, blockers } = options;
 const instance = crypto.randomUUID();
 let phase = 'idle', check, immediate = false;
 const previews = new Set();
 let requests = 0, handlers = 0;
 const status = () => ({
  installation: options.installation, instance: options.managedInstance ?? instance, available: available(), phase,
  immediate, blockers: phase === 'waiting' ? blockers(immediate) : {}
 });
 const local = req => {
  const host = req.get('host');
  const port = req.socket.localPort;
  return req.socket.remoteAddress === '127.0.0.1' &&
   [`127.0.0.1:${port}`, `localhost:${port}`].includes(host) &&
   !Object.keys(req.headers).some(header => header === 'forwarded' || header.startsWith('x-forwarded-'));
 };
 function tick() {
  if (!available()) {
   clearInterval(check);
   phase = 'idle'; immediate = false;
   return;
  }
  if (requests || handlers || Object.values(blockers(immediate)).some(Boolean)) return;
  clearInterval(check);
  phase = 'restarting';
  shutdown();
 }
 app.get('/api/update-restart', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!local(req) || req.get('origin') && req.get('origin') !== 'http://' + req.get('host')) return res.sendStatus(403);
  res.json(status());
 });
 app.post('/api/update-restart', (req, res, next) => {
  res.set({'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
  const site = req.get('sec-fetch-site');
  if (!local(req) || req.get('origin') !== 'http://' + req.get('host') ||
      site && site !== 'same-origin' || !req.is('application/json')) return res.sendStatus(403);
  next();
 }, require('express').json({limit: '1kb'}), (req, res) => {
  if (!available()) return res.status(409).json({error: 'Start CLIPVERSE met start-clipverse.cmd om vanuit de studio te kunnen herstarten.'});
  if (req.body?.cancel === true && !immediate && phase === 'waiting') {
   clearInterval(check);
   phase = 'idle';
   return res.json(status());
  }
  if (req.body?.confirm !== true) return res.status(400).json({error: 'Bevestig eerst de herstart.'});
  if (phase === 'idle') {
   phase = 'waiting';
   check = setInterval(tick, 500);
   check.unref();
  }
  if (req.body.now === true && phase === 'waiting' && !immediate) {
   immediate = true;
   options.interrupt();
   for(const preview of previews)preview.destroy();
  }
  res.status(202).json(status());
 });
 app.use((req, res, next) => {
  if (phase === 'restarting' || immediate && req.method !== 'GET') return res.status(503).json({error: 'CLIPVERSE wordt herstart. Probeer het zo opnieuw.'});
  if (!req.path.startsWith('/api/') && !req.path.startsWith('/oauth/')) return next();
  if(req.method === 'GET' && /^\/api\/(sources|clips)\/[^/]+\/(video|proof)$/.test(req.path)){
   if(immediate)return res.sendStatus(503);
   previews.add(res);res.once('close',()=>previews.delete(res));
  }
  requests++;
  res.once('close', () => { requests--; });
  next();
 });
 // A disconnected browser can close the response before an async handler settles.
 for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
  const register = app[method];
  app[method] = function (route, ...callbacks) {
   return register.call(this, route, ...callbacks.map(callback => function (req, res, next) {
    const result = callback(req, res, next);
    if (!result?.then) return result;
    handlers++;
    return Promise.resolve(result).finally(() => { handlers--; });
   }));
  };
 }
 return { stopping: () => immediate || phase === 'restarting' };
}
module.exports = { restartControl };
