const test=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const {register}=require('../lib/story-tools');

test('Postiz blokkeert een externe origin en een afwijkende host',async t=>{
  const app=express();
  app.use(express.json());
  const clip={revision:2,export:{revision:1,file:'test.mp4'}};
  register(app,()=>clip,'.');
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>server.close());
  async function send(origin) {
    const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/clips/test/postiz-media',{
      method:'POST',headers:{origin,'Content-Type':'application/json'},body:'{"revision":2}'
    });
    await r.text();
    return r.status;
  }
  assert.equal(await send('https://example.org'),403);
  assert.equal(await send('http://127.0.0.1:3212'),403);
});

test('De overdracht weigert een verouderde revisie en paden buiten exports',async()=>{
  let handler;
  const clip={revision:2,export:{revision:1,file:'test.mp4'}};
  register({get(){},post(route,fn){if(route.endsWith('postiz-media')) handler=fn;}},()=>clip,'.');
  const req={is:()=>true,get:name=>name==='host'?'127.0.0.1:3212':'http://127.0.0.1:3212',params:{id:'id'},body:{revision:2}};
  const res={sendStatus:n=>n};
  assert.equal(await handler(req,res),409);
  clip.export={revision:2,file:'../test.mp4'};
  assert.equal(await handler(req,res),400);
});
