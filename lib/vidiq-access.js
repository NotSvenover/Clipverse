'use strict';
const {random,vault}=require('./accounts');
const {createHash}=require('node:crypto');
const endpoint='https://mcp.vidiq.com/mcp';
const origin='http://127.0.0.1:3212';
const callback=origin+'/vidiq/callback';
const reconnect='Koppel vidIQ opnieuw voor automatische YouTube-import.';
function access(store=vault,request=fetch){
 let pending,current,serial=Promise.resolve();
 function lock(task){
  const next=serial.then(task);
  serial=next.catch(()=>{});
  return next;
 }
 async function post(name,body){
  const res=await request(endpoint+'/'+name,{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
   ...body instanceof URLSearchParams?{body}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}});
  if(!res.ok)throw Error(reconnect);
  return res.json();
 }
 async function read(){return current??=await store('vidiq')}
 async function begin(){
  const {client_id}=await post('register',{client_name:'Clipverse Studio',redirect_uris:[callback],
   grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none'});
  if(!client_id)throw Error(reconnect);
  const state=random(),verifier=random();
  pending={client_id,state,verifier,expires:Date.now()+600000};
  return endpoint+'/authorize?'+new URLSearchParams({response_type:'code',client_id,redirect_uri:callback,
   scope:'api',resource:endpoint,state,code_challenge_method:'S256',code_challenge:createHash('sha256').update(verifier).digest('base64url')});
 }
 async function exchange(client_id,params,previous){
  const t=await post('token',new URLSearchParams({client_id,resource:endpoint,...params}));
  if(!t.access_token||String(t.token_type).toLowerCase()!=='bearer')throw Error(reconnect);
  const saved={client_id,access:t.access_token,refresh:t.refresh_token||previous,expires:Date.now()+(Number(t.expires_in)||3600)*1000};
  await store('vidiq',saved);current=saved;
  return saved.access;
 }
 function finish({state,code}){
  return lock(async()=>{
   if(!pending||!state||state!==pending.state||pending.expires<Date.now()||typeof code!=='string'||!code)throw Error(reconnect);
   const p=pending;pending=null;
   await exchange(p.client_id,{code,grant_type:'authorization_code',code_verifier:p.verifier,redirect_uri:callback});
  });
 }
 function token(){
  return lock(async()=>{
   const saved=await read();
   if(saved.access&&saved.expires>Date.now()+60000)return saved.access;
   if(!saved.refresh)throw Error(reconnect);
   return exchange(saved.client_id,{grant_type:'refresh_token',refresh_token:saved.refresh},saved.refresh);
  });
 }
 const connected=()=>lock(async()=>{const saved=await read();return !!(saved.refresh||saved.access&&saved.expires>Date.now()+60000)});
 function register(app){
  const local=(req,res,next)=>req.get('host')==='127.0.0.1:3212'&&req.get('origin')===origin&&req.is('application/json')?next():res.sendStatus(403);
  app.get('/api/vidiq/status',async(req,res)=>res.set('Cache-Control','no-store').json({connected:await connected()}));
  app.post('/api/vidiq/connect',local,async(req,res)=>{
   if(req.body?.allowImports!==true)return res.sendStatus(400);
   try{res.set('Cache-Control','no-store').json({url:await lock(begin)})}
   catch{res.status(502).json({error:'Koppeling met vidIQ starten mislukt.'})}
  });
  app.post('/api/vidiq/disconnect',local,async(req,res)=>{
   await lock(async()=>{pending=null;await store('vidiq',{});current={}});
   res.json({connected:false});
  });
  app.get('/vidiq/callback',async(req,res)=>{
   res.set({'Referrer-Policy':'no-referrer','Cache-Control':'no-store'});
   if(req.get('host')!=='127.0.0.1:3212')return res.sendStatus(403);
   try{await finish(req.query);res.redirect(303,'/youtube-import.html')}
   catch{res.status(400).type('text').send(reconnect)}
  });
 }
 return {register,connected,token,begin,finish};
}
module.exports={access,endpoint};
