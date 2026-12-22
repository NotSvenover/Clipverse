// Only connect to the local installation. Never print credentials or session cookies.
const {vault} = require('../lib/accounts');
const {randomBytes} = require('node:crypto');
const base = 'http://127.0.0.1:4007/api/';
async function call(route, data, cookie) {
  const res = await fetch(base + route, {
    method:data ? 'POST' : 'GET',
    headers:{'Content-Type':'application/json', ...(cookie ? {Cookie:cookie} : {})},
    redirect:'error', signal:AbortSignal.timeout(20000),
    body:data ? JSON.stringify(data) : undefined
  });
  if(!res.ok) throw Error(route+' HTTP '+res.status);
  const cookies=res.headers.getSetCookie().map(s=>s.split(';')[0]).join('; ');
  const body=await res.json();
  return {cookies,body};
}
async function setup() {
  let local = await vault('postiz');
  if(!local.email) {
    const {body}=await call('auth/can-register');
    if(!body.register)throw Error('Registratie niet beschikbaar');
    local={email:'clipverse-'+randomBytes(5).toString('hex')+'@example.invalid',password:randomBytes(24).toString('base64url')};
    await vault('postiz',local);
  }
  const login={email:local.email,password:local.password,provider:'LOCAL'};
  let session;
  if(!local.created){
    session=await call('auth/register',{...login,company:'Clipverse'});
    local.created=true;
    await vault('postiz',local);
  }
  if (!session?.cookies) session=await call('auth/login',login);
  const {body}=await call('user/self',null,session.cookies);
  if (!body.publicApi) throw Error('Geen API-sleutel beschikbaar');
  await vault('postiz',{...local,key:body.publicApi});
  console.log(await require('../lib/postiz').status());
}
setup().catch(e=>{console.error(e.message);process.exitCode=1;});
