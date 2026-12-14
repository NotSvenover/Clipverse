const assert = require('node:assert/strict');
const express = require('express');
const discovery = require('../lib/discovery');
const ingest = require('../lib/ingest');

async function run(){
 const nativeFetch=global.fetch, originalInspect=ingest.inspect;
 const yt='abcdefghijk', tik='123456789012345';
 const records=new Map(), app=express();
 const env={CLIPVERSE_YOUTUBE_API_KEY:'contract-test',CLIPVERSE_TIKTOK_ACCESS_TOKEN:'contract-test',
  CLIPVERSE_TIKTOK_ADVERTISER_ID:'123',CLIPVERSE_TIKTOK_HASHTAG_IDS:'42,43',CLIPVERSE_TIKTOK_COUNTRY:'NL'};
 Object.assign(process.env,env);
 app.use(express.json());
 discovery.register(app,{get:id=>records.get(id),save:(kind,item)=>records.set(item.id,item),all:()=>[...records.values()]});
 for(const name of Object.keys(env))delete process.env[name];
 const rows=[{id:yt,snippet:{title:'Sport',channelTitle:'Kanaal',publishedAt:'2026-01-02T00:00:00Z',defaultAudioLanguage:'nl'},
  contentDetails:{duration:'PT1M35S'},statistics:{viewCount:'891'}},
 {id:'12345678901',snippet:{title:'Lange video'},contentDetails:{duration:'PT30M'}}];
 global.fetch=async (input,options)=>{
  const url=new URL(input);
  if(url.hostname==='127.0.0.1')return nativeFetch(input,options);
  if(url.hostname==='www.googleapis.com'){
   assert.equal(options.headers['X-Goog-Api-Key'],'contract-test');
   assert.equal(url.searchParams.has('key'),false);
   if(url.pathname.endsWith('/search'))return Response.json({items:[{id:{videoId:yt}},{id:{videoId:yt}}]});
   return Response.json({items:url.searchParams.has('id')?rows.filter(item=>url.searchParams.get('id').split(',').includes(item.id)):rows});
  }
  if(url.hostname==='business-api.tiktok.com'){
   assert.equal(options.headers['Access-Token'],'contract-test');
   assert.equal(url.searchParams.get('hashtag_ids'),'["42","43"]');
   const top_video_list=[{video_id:tik,share_url:'https://www.tiktok.com/@sport/video/'+tik}];
   return Response.json({code:0,data:{list:[{hashtag_name:'sport',top_video_list},{hashtag_name:'training',top_video_list}]}});
  }
  if(url.hostname==='www.tiktok.com')return Response.json({title:'Training',author_name:'Maker',thumbnail_url:'https://images.example.com/cover.jpg'});
  throw Error('Onverwacht contractverzoek');
 };
 let views=100;
 ingest.inspect=async()=>({meta:{duration:15,liveStatus:'video'},raw:{view_count:views,timestamp:Math.floor(Date.now()/1000)-7200,language:'nl',url:'https://video.example.com/clip.mp4',
  formats:[{format_id:'download',url:'https://video.example.com/clip.mp4'}]}});
 const server=app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 const base='http://127.0.0.1:'+server.address().port+'/api/discovery';
 const get=async suffix=>(await fetch(base+suffix)).json();
 const save=async url=>(await fetch(base+'/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url})})).json();
 try{
  const {items}=await get('');
  assert.deepEqual(items.map(item=>item.platform),['YouTube','TikTok']);
  assert.equal(items[0].views,891);
  assert.equal(items[0].duration,95);
  assert.equal(items[0].viewsPerHour,undefined);
  assert.equal(items[1].views,null);
  assert.equal(items[1].creator,'Maker');
  assert.match(items[1].topicText,/training/);
  assert.deepEqual((await get('?platform=YouTube&creator=Kanaal&topic=sport&language=nl&min=90')).items.map(item=>item.id),[yt]);
  assert.deepEqual((await get('?platform=TikTok&min=1')).items,[]);
  const first=await save(items[1].url);
  assert.equal(first.importable,true);
  assert.ok(first.viewsPerHour>49&&first.viewsPerHour<=50);
  assert.equal(first.growth,undefined);
  const local=records.get('TikTok:'+tik);
  local.item.measuredAt=new Date(Date.now()-5400000).toISOString();
  views=145;
  const second=await save(items[1].url+'?ref=share');
  assert.equal(second.growth.views,45);
  assert.ok((await get('?platform=TikTok&language=nl&min=14')).items[0].growth);
  assert.equal(records.size,1);
  await save('https://www.youtube.com/shorts/'+yt);
  assert.equal(records.get('YouTube:'+yt).item.views,undefined);
  assert.equal((await get('')).items.length,2);
  console.log('YouTube- en TikTok-providercontracten, officiële volgorde, deduplicatie en TikTok-groeimeting geslaagd.');
 }finally{global.fetch=nativeFetch;ingest.inspect=originalInspect;await new Promise(resolve=>server.close(resolve));}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
