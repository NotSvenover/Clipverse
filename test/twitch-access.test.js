const test=require('node:test');
const assert=require('node:assert/strict');
const {access}=require('../lib/twitch-access');
test('Twitch keeps credentials local, shares token renewal and rejects foreign origins',async()=>{
 let count=0,pair;
 const clientId='fake-client-id',secret='fake-client-secret';
 const store=async(_,value)=>value?(pair=value):pair;
 const request=async(url,options)=>{
  assert.equal(new URL(url).hostname,'id.twitch.tv');
  assert.equal(options.body.get('client_secret'),secret);
  return Response.json({access_token:'token'+(++count),expires_in:3600});
 };
 const app=access(store,request);
 const req={body:{clientId,secret},get:()=> 'https://other.invalid',is:()=>true};
 const res={sendStatus:n=>n,json:o=>o};
 assert.equal(await app.connect(req,res),403);
 assert.equal(count,0);
 req.get=()=> 'http://127.0.0.1:3212';
 assert.deepEqual(await app.connect(req,res),{connected:true});
 assert.equal((await app.get()).token,'token1');
 const other=access(store,request);
 const result=await Promise.all([other.get(),other.get()]);
 assert.deepEqual(result.map(x=>x.token),['token2','token2']);
});
