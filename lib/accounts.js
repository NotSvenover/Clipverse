const crypto=require('node:crypto'),path=require('node:path');
const random=()=>crypto.randomBytes(48).toString('base64url');
const base='https://open.tiktokapis.com/v2/';
const yt='https://www.googleapis.com/youtube/v3/';
const scopes={youtube:['youtube.upload','youtube.readonly'].map(s=>'https://www.googleapis.com/auth/'+s),tiktok:['user.info.basic','video.upload']};
function command(p,action){
 if((!Object.hasOwn(scopes,p)&&!(['twitch','postiz','vidiq'].includes(p)&&action!=='setup'))||!['setup','read','write'].includes(action))throw Error();
 return '& {\n'+require('node:fs').readFileSync(path.join(__dirname,'../scripts/accounts.ps1'),'utf8')+'\n} '+p+' '+action;
}
function vault(p,value){
 return new Promise((resolve,reject)=>{
  const proc=require('node:child_process').execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',command(p,value?'write':'read')],{windowsHide:true,timeout:15000},(err,out)=>{
   try{if(err)throw err;resolve(out.trim()?JSON.parse(Buffer.from(out.trim(),'base64').toString()):{})}
   catch{reject(new Error('Kluis niet beschikbaar'))}
  });
  proc.stdin.on('error',()=>{});
  proc.stdin.end(value?Buffer.from(JSON.stringify(value)).toString('base64'):'');
 });
}
async function request(url,options={}){
 const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(60000),...options});
 const body=await r.json().catch(()=>({}));
 const code=body.error?.code;
 if(!r.ok||code&&code!=='ok'||typeof body.error==='string'){
  const reason=body.error?.errors?.[0]?.reason||code||body.error;
  const detail=typeof reason==='string'&&/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(reason)?' · '+reason:'';
  const message=(r.status===429||/quota|limit/i.test(reason)?'Limiet bereikt':r.status===401||reason==='invalid_grant'?'Opnieuw koppelen vereist':'Dienst weigert verzoek')+' (HTTP '+r.status+')'+detail;
  const rejected=[400,401,403,404,429].includes(r.status);
  throw Object.assign(Error(message),{safe:message,rejected});
 }
 return {body,headers:r.headers};
}
const auth=t=>({Authorization:'Bearer '+t});
const post=(t,data)=>({method:'POST',headers:{...auth(t),'Content-Type':'application/json; charset=UTF-8'},body:JSON.stringify(data)});
function accounts(store=vault,call=request){
 const pending={},queues={},notes={};
 function serial(p,fn){
  const task=(queues[p]||Promise.resolve()).then(async()=>fn(await store(p)));
  queues[p]=task.catch(()=>{});
  return task;
 }
 const redirect=p=>'http://127.0.0.1:3212/oauth/'+p;
 async function exchange(p,c,params){
  const google=p==='youtube';
  const {body:b}=await call(google?'https://oauth2.googleapis.com/token':base+'oauth/token/',{method:'POST',body:new URLSearchParams({[google?'client_id':'client_key']:c.client,client_secret:c.secret,...params})});
  const granted=b.scope?b.scope.split(/[ ,]+/):c.granted||[];
  if(!b.access_token||!Number(b.expires_in)||!scopes[p].every(s=>granted.includes(s)))throw Error();
  return {...c,granted,access:b.access_token,refresh:b.refresh_token||c.refresh,expires:Date.now()+b.expires_in*1000};
 }
 async function profile(p,t){
  const g=p==='youtube';
  const {body:b}=await call(g?yt+'channels?part=snippet&mine=true':base+'user/info/?fields=open_id,display_name,avatar_url',{headers:auth(t)});
  const u=g?b.items?.[0]:b.data?.user;
  if(!(g?u?.id:u?.open_id))throw Error();
  return g?{id:u.id,name:u.snippet.title,handle:u.snippet.customUrl,avatar:u.snippet.thumbnails?.default?.url}:{id:u.open_id,name:u.display_name,avatar:u.avatar_url};
 }
 async function valid(p,c){
  if(!c.profile||!c.approved)throw Error();
  if(c.expires<Date.now()+120000){
   if(!c.refresh)throw Error();
   c=await exchange(p,c,{grant_type:'refresh_token',refresh_token:c.refresh});
   await store(p,c);
  }
  return c;
 }
 return {
  connecting:()=>Object.values(pending).some(flow=>flow.until>Date.now()),
  info:p=>serial(p,async c=>({configured:!!c.client,approved:!!c.approved,profile:c.profile,granted:c.granted,required:scopes[p],redirect:redirect(p),status:notes[p]||(!c.client?'Configuratie ontbreekt':!c.approved?'Toegang niet bevestigd':!c.profile?'Niet gekoppeld':c.expires<Date.now()?'Vernieuwen nodig':'Gekoppeld')})),
  check:(p,id)=>serial(p,async c=>{
   try{
    c=await valid(p,c);
    const u=await profile(p,c.access);
    if(u.id!==c.profile.id||id&&id!==u.id)throw Error();
    notes[p]='Gecontroleerd';
    return {token:c.access,profile:u};
   }catch(e){notes[p]=e.safe||'Controle mislukt, controleer verbinding of koppel opnieuw';throw e}
  }),
  start:(p,planning=false)=>serial(p,c=>{
   if(!c.client||!c.approved)throw Error();
   const g=p==='youtube',state=random(),verifier=random();
   pending[p]={state,verifier,client:c.client,until:Date.now()+300000};
   return (g?'https://accounts.google.com/o/oauth2/v2/auth?':'https://www.tiktok.com/v2/auth/authorize/?')+new URLSearchParams({state,response_type:'code',redirect_uri:redirect(p),scope:scopes[p].concat(g&&planning?['https://www.googleapis.com/auth/youtube.force-ssl']:[]).join(g?' ':','),code_challenge_method:'S256',code_challenge:crypto.createHash('sha256').update(verifier).digest(g?'base64url':'hex'),...(g?{client_id:c.client,access_type:'offline',prompt:'consent select_account'}:{client_key:c.client})});
  }),
  finish:(p,q)=>serial(p,async c=>{
   const a=pending[p];
   if(!a||q.state!==a.state||a.client!==c.client)throw Error();
   delete pending[p];
   notes[p]='Koppeling geweigerd, verlopen of onvoldoende rechten';
   if(a.until<Date.now()||q.error||typeof q.code!=='string')throw Error();
   const fresh=await exchange(p,{client:c.client,secret:c.secret,approved:c.approved},{code:q.code,code_verifier:a.verifier,redirect_uri:redirect(p),grant_type:'authorization_code'});
   fresh.profile=await profile(p,fresh.access);
   if(!fresh.refresh)throw Error();
   await store(p,fresh);notes[p]='Gekoppeld';
  }),
  disconnect:p=>serial(p,async c=>{
   delete pending[p];
   await store(p,{client:c.client,secret:c.secret,approved:c.approved});
   notes[p]='Lokaal ontkoppeld';
   if(c.access)try{
    await call(p==='youtube'?'https://oauth2.googleapis.com/revoke':base+'oauth/revoke/',{method:'POST',body:new URLSearchParams(p==='youtube'?{token:c.refresh||c.access}:{token:c.access,client_key:c.client,client_secret:c.secret})});
    notes[p]='Ontkoppeld en ingetrokken';
   }catch{notes[p]+=' · intrekking niet bevestigd, controleer bij de dienst'}
  })
 };
}
module.exports={vault,accounts,random,base,yt,request,auth,post,scopes,command};
