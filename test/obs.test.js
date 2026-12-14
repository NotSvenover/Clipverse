const test=require('node:test');
const assert=require('node:assert/strict');
const {createHash,webcrypto}=require('node:crypto');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');

test('OBS WebSocket authenticatie, replaymelding, lokale bestandskeuze en herstel',async()=>{
 const password={value:'testwachtwoord'},button={},nodes={
  '#obsStatus':{},'#obsReplay':{},'#obsImport':{hidden:true},
  '#obsConnection':{elements:{password},querySelector:()=>button}
 };
 let socket,selection;
 class WebSocket{
  static OPEN=1;
  readyState=1;
  constructor(url,protocol){Object.assign(this,{url,protocol});socket=this;}
  send(message){this.sent=JSON.parse(message);}
  close(){this.readyState=3;this.onclose();}
  emit(op,d){return this.onmessage({data:JSON.stringify({op,d})});}
 }
 vm.runInNewContext(readFileSync(require.resolve('../public/obs'),'utf8'),{
  $:selector=>nodes[selector],crypto:webcrypto,TextEncoder,btoa,WebSocket,setTimeout,clearTimeout,
  window:{addOwnClip:(...args)=>{selection=args}}
 });
 const submit=()=>nodes['#obsConnection'].onsubmit({preventDefault(){}});
 try{
  submit();
  assert.equal(password.value,'');
  assert.equal(socket.url,'ws://127.0.0.1:4455');
  assert.equal(socket.protocol,'obswebsocket.json');
  await socket.emit(0,{authentication:{salt:'salt',challenge:'challenge'}});
  const hash=s=>createHash('sha256').update(s).digest('base64');
  assert.deepEqual(socket.sent,{op:1,d:{rpcVersion:1,authentication:hash(hash('testwachtwoordsalt')+'challenge'),eventSubscriptions:64}});
  const replay={eventType:'ReplayBufferSaved',eventData:{savedReplayPath:'C:\\OBS\\replay.mkv'}};
  await socket.emit(5,replay);
  assert.equal(nodes['#obsImport'].hidden,true);
  await socket.emit(2,{});
  await socket.emit(5,replay);
  assert.equal(nodes['#obsReplay'].textContent,'Opgeslagen door OBS: replay.mkv');
  nodes['#obsImport'].onclick();
  assert.deepEqual(selection,[null,true]);
  socket.close();
  assert.match(nodes['#obsStatus'].textContent,/opnieuw verbinden/);
  password.value='testwachtwoord';
  submit();
  await socket.emit(0,{});
  assert.match(nodes['#obsStatus'].textContent,/wachtwoordbeveiliging/);
 }finally{if(socket?.readyState===WebSocket.OPEN)socket.close();}
});
