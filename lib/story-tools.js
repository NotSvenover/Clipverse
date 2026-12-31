const path = require('node:path');
const fs = require('node:fs');
const run = require('node:util').promisify(require('node:child_process').execFile);
const root = path.join(process.env.LOCALAPPDATA || '', 'Clipverse', 'Tools');
let busy = false;
exports.busy = () => busy;

exports.register = (app,get,data) => {
  app.post('/api/clips/:id/story-source', async (req,res) => {
    if (!req.is('application/json')) return res.sendStatus(415);
    const clip = get(req.params.id,'clip');
    if (!clip || clip.trashedAt) return res.sendStatus(404);
    if (clip.revision !== req.body?.revision || busy) return res.sendStatus(409);
    const source = get(clip.sourceId,'source');
    if (!source?.file || !fs.existsSync(source.file)) return res.sendStatus(404);
    if (!Number.isFinite(clip.start)||!Number.isFinite(clip.end)||clip.start<0||clip.end<=clip.start) return res.sendStatus(400);
    const output = path.join(data,'tmp',require('node:crypto').randomUUID()+'.mp4');
    const clean = () => fs.rm(output,{force:true},()=>{});
    busy = true;
    try {
      const env = {...process.env};
      for (const k of Object.keys(env)) if (k.toLowerCase()==='path') delete env[k];
      env.PATH = [path.resolve(__dirname,'../data/tools'),path.join(root,'client/node_modules/@ffprobe-installer/win32-x64'),process.env.PATH].join(path.delimiter);
      await run(path.join(root,'env/Scripts/python.exe'), ['-I', path.join(__dirname,'story-trim.py'),
        source.file,String(clip.start),String(clip.end),output],{env,windowsHide:true,timeout:240000});
      if (res.destroyed) return clean();
      res.download(output,'Clipverse-bron.mp4',err=>{clean();if(err&&!res.headersSent)res.sendStatus(500);});
    } catch {clean();res.sendStatus(500);}
    finally {busy=false;}
  });
  app.get('/api/story/planner',async (req,res)=>{
    try {
      const r=await fetch('http://127.0.0.1:4007/',{signal:AbortSignal.timeout(2500),redirect:'manual'});
      await r.body?.cancel();
      if(r.status>=400) return res.json({online:false});
      const state=await require('./postiz').status().catch(()=>({connected:false}));
      res.json({online:true,...state});
    } catch {res.json({online:false});}
  });
  app.post('/api/clips/:id/postiz-media', async (req,res)=>{
    if(!req.is('application/json') || req.get('origin')!=='http://127.0.0.1:3212' || req.get('host')!=='127.0.0.1:3212')return res.sendStatus(403);
    const clip=get(req.params.id,'clip');
    if(!clip?.export?.file || clip.trashedAt)return res.sendStatus(404);
    if(busy || req.body?.revision!==clip.revision || clip.export.revision!==clip.revision)return res.sendStatus(409);
    const name=clip.export.file;
    if(path.basename(name)!==name || !/\.mp4$/i.test(name))return res.sendStatus(400);
    busy=true;
    try {
      const file=path.join(data,'exports',name);
      const info=await require('./media').probe(file,AbortSignal.timeout(60000));
      const current=get(req.params.id,'clip');
      if(!current||current.trashedAt||current.revision!==clip.revision||current.export?.revision!==clip.revision||
         current.export.file!==name)return res.sendStatus(409);
      const issue=require('./publication-quality').publicationIssue(current,get,info);
      if(issue)return res.status(409).json({error:issue});
      res.json(await require('./postiz').upload(file));
    }
    catch {res.sendStatus(502);}
    finally {busy=false;}
  });
};
