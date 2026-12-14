const test=require('node:test');
const assert=require('node:assert/strict');
const ingest=require('../lib/ingest');
const {identity,filter,register}=require('../lib/discovery');

test('Discovery herkent en ontdubbelt clip- en videolinks per platform',()=>{
  const uuid='01a0251f-ef48-702d-9289-d66922da0e84';
  assert.deepEqual(identity('https://kick.com/Streamer?clip=clip_TEST123&x=1'),identity('https://kick.com/streamer/clips/clip_TEST123'));
  assert.equal(identity('https://kick.com/streamer/videos/'+uuid).id,'vod-'+uuid);
  assert.deepEqual(identity('https://www.twitch.tv/streamer/clip/Abc-X_1'),identity('https://clips.twitch.tv/Abc-X_1?foo=1'));
  assert.equal(identity('https://twitch.tv/videos/234').id,'vod-234');
  assert.equal(identity('https://youtube.com/shorts/abcdefghijk').id,'abcdefghijk');
  assert.equal(identity('https://www.tiktok.com/@maker/video/1234567890123456789').id,'1234567890123456789');
  assert.equal(ingest.recognize('https://kick.com/Streamer').kind,'channel');
  for(const path of ['kick.com/streamer','kick.com/streamer/videos/123','kick.com/streamer?clip=bad','kick.com.example/abc/clips/clip_X','twitch.tv/streamer','clips.twitch.tv/a/b','user@kick.com/a/clips/clip_X']){
    assert.throws(()=>identity('https://'+path));
  }
});

test('Onbekende cijfers staan achteraan en blijven onderscheiden van nul',()=>{
  const times={published:'2025-01-01T10:00:00Z',measuredAt:'2025-01-01T12:00:00Z'};
  const items=[{views:null},{views:20,likes:2,...times},{views:0,...times}];
  assert.deepEqual(filter(items,{sort:'views',order:'asc'}).map(x=>x.views),[0,20,null]);
  assert.deepEqual(filter(items,{sort:'viewsPerHour'}).map(x=>x.viewsPerHour),[10,0,null]);
  assert.equal(filter(items,{minViews:'0'}).length,2);
  assert.equal(filter(items,{minRate:'10',minLikes:'2'}).length,1);
  assert.equal(filter(items,{minComments:'1'}).length,0);
});

test('Kick-importcontrole en groeimeting werken met lokale testmetadata',async t=>{
  const url='https://kick.com/streamer/clips/clip_TEST123';
  const routes=new Map(),add=(route,handler)=>routes.set(route,handler);
  let saved;
  const previous={updated:new Date().toISOString(),item:{views:100,measuredAt:new Date(Date.now()-7200000).toISOString()}};
  register({get:add,post:add},{get:()=>previous,save:(_,record)=>{saved=record;},all:()=>[saved]});
  t.mock.method(ingest,'inspect',async()=>({meta:{title:'Test',liveStatus:'video'},raw:{view_count:140,like_count:13,url:'mock'}}));
  const result=await routes.get('/api/discovery/save')({body:{url}},{json:item=>item});
  assert.equal(saved.item.importable,true);
  assert.equal(saved.item.preview,null);
  assert.equal(saved.item.growth.views,40);
  let response;
  await routes.get('/api/discovery')({query:{platform:'Kick',savedOnly:'1',sort:'growthPerHour'}},{json:data=>{response=data;}});
  assert.equal(Math.round(response.items[0].growthPerHour),20);
  assert.equal(response.items[0].likes,13);
});
