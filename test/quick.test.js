const test=require('node:test');
const assert=require('node:assert/strict');
const {recognize,resolveLink,videoKey}=require('../lib/ingest');
test('Deeltekst, mobiele links en tijdcodes verwijzen naar dezelfde bron',()=>{
 const yt='https://www.youtube.com/watch?v=abcdefghijk';
 for(const url of ['Bekijk https://youtu.be/abcdefghijk?t=42.',yt+'&feature=share','https://m.youtube.com/shorts/abcdefghijk#t=21'])assert.equal(recognize(url).url,yt);
 for(const creator of ['naam','naam2'])assert.equal(videoKey(recognize('Video https://m.tiktok.com/@'+creator+'/video/123456789012345?share=123 nu')),'tt:123456789012345');
 for(const url of ['https://youtube.com.example.org/shorts/abcdefghijk','https://username@vm.tiktok.com/xyz/','https://127.0.0.1/','https://youtu.be:8080/abcdefghijk','file:///https://youtu.be/abcdefghijk',yt+' '+yt])assert.throws(()=>recognize(url));
});
test('TikTok valideert iedere stap, weigert vreemde hosts, http en lussen',async t=>{
 const short='https://vt.tiktok.com/xyz/',post='https://www.tiktok.com/@maker/video/123456789012345';
 let hops=[];
 const mocked=t.mock.method(global,'fetch',async(url,options)=>{
  assert.equal(options.redirect,'manual');
  return Response.redirect(hops.shift()||short);
 });
 hops=['https://vm.tiktok.com/abcd/','https://m.tiktok.com/share/video/123456789012345/',post];
 assert.equal((await resolveLink(short)).url,post);
 assert.equal(mocked.mock.callCount(),3);
 for(const location of ['https://127.0.0.1/','http://vm.tiktok.com/xyz/','https://youtube.com/shorts/abcdefghijk','https://tiktok.com.evil.example/']){
  hops=[location];const count=mocked.mock.callCount();
  await assert.rejects(resolveLink(short));assert.equal(mocked.mock.callCount(),count+1);
 }
 await assert.rejects(resolveLink(short));
});
