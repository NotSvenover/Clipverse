const assert = require('node:assert/strict');
const test = require('node:test');
const {collect, register, rank, publication, shortsListing, youtubePost, tiktokListing, tiktokPost, kickPost} = require('../lib/viral-feed');
const now = Date.parse('2026-12-13T18:00:00Z');
const hour = 3600000;
const ago = hours=>new Date(now-hours*hour).toISOString();
const fixture = (n, category, hours, views = 120000)=>({
  id:'fixture'+String(n).padStart(4,'0'), title:'Highlight '+n, creator:'Maker '+n, platform:'YouTube',
  category, url:'https://www.youtube.com/shorts/fixture'+String(n).padStart(4,'0'), published:ago(hours), views
});

test('Viral feed kiest recente clips per categorie en sorteert op publicatietijd', ()=>{
  const streams = Array.from({length:10},(_,i)=>fixture(i,'Streams',i+1,90000));
  const films = [fixture(12,'Films',25),fixture(13,'Films',71)];
  const series = fixture(14,'Series',167);
  const items = rank([...streams,...films,series,fixture(16,'Films',169),fixture(17,'Films',-1),
    {...fixture(18,'Films',1),published:null},{...fixture(19,'Films',1),published:'2026-12-13'},
    {...fixture(20,'Films',1),url:'https://example.com/fixture0020'},
    {...fixture(21,'Films',1,5),measuredAt:ago(0)}],now,6);
  assert.deepEqual(items.map(item=>item.id),[streams[0].id,streams[1].id,streams[2].id,...films.map(x=>x.id),series.id]);
  assert.equal(publication('2026-02-31T12:00:00Z'),null);
  assert.equal(publication('2026-12-13T17:00:00+02:00'),'2026-12-13T15:00:00.000Z');
  assert.equal(rank([fixture(22,'Films',168)],now).length,1);
});

test('Bevestigde hits krijgen plek binnen hun venster en crossposts worden ontdubbeld', ()=>{
  const fresh = {...fixture(1,'Films',1,5300),title:'A long funny Christmas scene',duration:30};
  const duplicate = {...fresh, platform:'TikTok', id:'123456789012345', creator:'Andere maker',
    url:'https://www.tiktok.com/@maker/video/123456789012345',published:ago(2)};
  const hit = fixture(2,'Films',12,1000000);
  const rise = {...fixture(3,'Streams',2,800),growthPerHour:15000};
  const older = fixture(4,'Series',90,9000000);
  assert.deepEqual(rank([fresh,fresh,duplicate,hit,rise,older],now),[fresh,rise,hit,older]);
  assert.deepEqual(rank([fresh,fixture(5,'Films',3,3000),hit],now,2),[fresh,hit]);
});

test('Bronparsers vereisen overeenkomende ID, publicatietijd en video; cijfers blijven providerwaarden', ()=>{
  const id='fixture0001', channelId='UC'+'X'.repeat(22);
  const entry={id,channelId,group:'Films',handle:'MOVIECLIPS'};
  const player={
    videoDetails:{videoId:id,channelId,title:'The fireplace',author:'Movieclips',lengthSeconds:'25',viewCount:'105001'},
    microformat:{playerMicroformatRenderer:{externalVideoId:id,isShortsEligible:true,publishDate:ago(2),uploadDate:ago(5)}},
    playabilityStatus:{status:'OK'}
  };
  assert.deepEqual(shortsListing('<meta itemprop="identifier" content="'+channelId+'">"url":"/shorts/'+id+'"'),{channelId,ids:[id]});
  const channel = '<meta itemprop="identifier" content="'+channelId+'">';
  const listing = data=>channel+'<script>var ytInitialData = '+JSON.stringify(data)+';</script>';
  assert.throws(()=>shortsListing(listing({})),{code:'format'});
  const tabRenderer={selected:true,endpoint:{commandMetadata:{webCommandMetadata:{url:'/@MOVIECLIPS/shorts'}}},
    content:{richGridRenderer:{contents:[]}}};
  assert.deepEqual(shortsListing(listing({contents:{twoColumnBrowseResultsRenderer:{tabs:[{tabRenderer}]}}})),{channelId,ids:[]});
  const yt=()=>'<script>var ytInitialPlayerResponse = '+JSON.stringify(player)+';</script>';
  assert.equal(youtubePost(yt(),entry,now).views,105001);
  player.playabilityStatus.status='LOGIN_REQUIRED';
  assert.throws(()=>youtubePost(yt(),entry,now),{code:'access'});
  player.playabilityStatus.status='OK';
  assert.equal(youtubePost(yt(),entry,now).published,ago(2));
  delete player.microformat.playerMicroformatRenderer.publishDate;
  assert.equal(youtubePost(yt(),entry,now),null);
  player.microformat.playerMicroformatRenderer.publishDate=ago(2);
  assert.equal(youtubePost(yt(),{...entry,id:'fixture0002'},now),null);
  player.videoDetails.title='The fireplace - official trailer';
  assert.equal(youtubePost(yt(),entry,now),null);
  player.videoDetails.title='Anthony Joshua wins at ringside';
  player.videoDetails.shortDescription='About Netflix: watch our films, TV series and clips.';
  player.videoDetails.keywords=['Netflix clip','netflix full episode','boxing'];
  assert.equal(youtubePost(yt(),{...entry,group:'Mixed',handle:'Netflix'},now),null);
  player.videoDetails.title='Checkmate #BlinkTwice';
  player.videoDetails.shortDescription='About Blink Twice.\nAbout Prime Video: TV series and new episodes.';
  player.videoDetails.keywords=['Blink Twice movie','Blink Twice scene','Prime Video series'];
  assert.equal(youtubePost(yt(),{...entry,group:'Mixed',handle:'PrimeVideo'},now).category,'Films');


  const handle='theoffice', postId='123456789012345';
  const ttItem={id:postId,author:{uniqueId:handle},desc:'Dinner Party From Hell! #theoffice',video:{duration:30},
    createTime:(now-hour)/1000,statsV2:{playCount:'123456'}};
  const detail=()=>'<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__">'+JSON.stringify({__DEFAULT_SCOPE__:{
    'webapp.video-detail':{statusCode:0,itemInfo:{itemStruct:ttItem}}
  }})+'</script>';
  const list='<script id="__FRONTITY_CONNECT_STATE__">'+JSON.stringify({source:{data:{['/embed/@'+handle]:{
    videoList:[{id:postId,authorUniqueId:handle,privateItem:false},{id:'123456789012346',authorUniqueId:'other',privateItem:false}]
  }}}})+'</script>';
  assert.deepEqual(tiktokListing(list,handle),[postId]);
  const post=tiktokPost(detail(),{id:postId,handle,group:'Series'},now);
  assert.equal(post.category,'Series');
  assert.throws(()=>tiktokPost(detail().replace('"statusCode":0','"statusCode":10204'),
    {id:postId,handle,group:'Series'},now),{code:'access'});
  assert.equal(post.views,123456);
  assert.equal(post.published,ago(1));
  ttItem.desc='Dinner party #ad';
  assert.equal(tiktokPost(detail(),{id:postId,handle,group:'Series'},now),null);

  const clip={id:'clip_TEST',privacy:'public',channel:{slug:'maker',username:'Maker'},title:'Gaming reaction',
    created_at:ago(4),started_at:ago(20),views:9040,duration:31,video_url:'https://clips.kick.com/clips/clip_TEST/master.m3u8'};
  assert.equal(kickPost(clip,now).published,ago(4));
  assert.equal(kickPost(clip,now).views,9040);
  assert.equal(kickPost({...clip,privacy:'private'},now),null);
  assert.equal(kickPost({...clip,video_url:'https://example.net/clip_TEST/master.m3u8'},now),null);
});

test('Cache deelt ophalen, vernieuwt handmatig en behoudt recente resultaten bij fouten', async()=>{
  let route, clock=now, calls=0;
  let received = {items:[{...fixture(1,'Films',1,60000),measuredAt:ago(0)}],sources:{Twitch:'Twitch ontbreekt.'}};
  register({get:(_,fn)=>route=fn},'test-output',{clock:()=>clock,retrieve:async()=>{calls++;return received;}});
  function get(refresh){
    return new Promise(resolve=>route({query:{refresh}},{set:(key,value)=>assert.deepEqual([key,value],['Cache-Control','no-store']),json:resolve}));
  }
  const [first,second]=await Promise.all([get(),get()]);
  assert.equal(calls,1);
  assert.deepEqual(first,second);
  assert.match(first.sources.Twitch,/ontbreekt/);
  assert.equal(first.items[0].growthPerHour,null);
  clock+=10*60000;
  received={items:[{...fixture(1,'Films',1,65000),measuredAt:new Date(clock).toISOString()}],sources:{}};
  const manual=await get('1');
  assert.equal(calls,2);
  assert.equal(manual.items[0].views,65000);
  assert.equal(manual.items[0].growthPerHour,30000);
  assert.equal(manual.items[0].badge,'Snel in opkomst');
  const repeated=await get('1');
  assert.equal(repeated.refreshed,true);
  assert.equal(repeated.added,0);
  assert.equal(calls,3);
  clock+=15*60000-500;
  received={items:[fixture(2,'Series',168),{...fixture(3,'Films',2),published:null}],sources:{YouTube:'Bron uitgevallen.'},
    diagnostics:{YouTube:{status:'outage',success:false}}};
  const partial=await get('auto');
  assert.equal(partial.items.length,1);
  assert.equal(partial.items[0].retained,true);
  assert.equal(partial.lastSuccessfulAt,manual.at);
  assert.equal(calls,4);
  assert.match((await get()).sources.YouTube,/uitgevallen/);
});

test('Volledige provideruitval geeft een leeg resultaat met platformstatus', async t=>{
  t.mock.method(globalThis,'fetch',async()=>{throw Error('offline');});
  const data=await collect({clock:()=>now,credentials:{}});
  assert.deepEqual(data.items,[]);
  for(const name of ['YouTube','TikTok','Kick'])assert.match(data.sources[name],/onbereikbaar/);
  assert.equal(data.diagnostics.Twitch.status,'missing');
});

test('Twitch vereist de oorspronkelijke publicatietijd met tijdzone', async t=>{
  t.mock.method(globalThis,'fetch',async input=>{
    const url = new URL(input);
    if(url.hostname === 'id.twitch.tv') return Response.json({client_id:'fixture',expires_in:3600});
    if(url.hostname !== 'api.twitch.tv') throw Error('offline');
    const clip = {title:'Gaming reaction',view_count:150000,duration:25};
    const data = url.pathname.endsWith('/users') ? [{id:'123'}] : [
      {...clip,id:'DateOnly',created_at:'2026-12-13'},
      {...clip,id:'NoZone',created_at:'2026-12-13T10:00:00'},
      {...clip,id:'Valid',created_at:ago(2)}
    ];
    return Response.json({data});
  });
  const data = await collect({clock:()=>now,credentials:{clientId:'fixture',token:'fixture'}});
  assert.deepEqual(rank(data.items,now).map(item=>[item.id,item.published]),[['clip-Valid',ago(2)]]);
});

test('Een clip die buiten zeven dagen schuift verdwijnt ook uit een warme cache',async()=>{
  let route,clock=now,calls=0;
  register({get:(_,fn)=>route=fn},'test-output',{clock:()=>clock,retrieve:async()=>{
    calls++;
    return {items:[fixture(1,'Films',168)],sources:{}};
  }});
  const get=()=>new Promise(resolve=>route({query:{}},{set(){},json:resolve}));
  assert.equal((await get()).items.length,1);
  clock+=1;
  assert.equal((await get()).items.length,0);
  assert.equal(calls,1);
});

test('Zoekresultaten leveren post-ID en echte profielnaam, geen aangenomen alias',()=>{
 const {searchEntries}=require('../lib/viral-feed');
 const query={term:'Juan',group:'Streams'};
 const [yt]=searchEntries('/shorts/abcdefghijk',query,'search',true);
 assert.equal(yt.handle,'');
 const [tt]=searchEntries('/@other/video/123456789012345',query,'search',false);
 assert.equal(tt.handle,'other');
 assert.equal(tt.id,'123456789012345');
 assert.throws(()=>searchEntries('/@Juan/video/not-valid',query,'search',false));
});

test('Viral clips verdeelt schaarse titels over twee pagina’s en kiest groeiers',()=>{
 const {balanced}=require('../lib/viral-feed');
 const pool=Array.from({length:48},(_,i)=>fixture(i,i<4?'Films':i<14?'Series':'Streams',2));
 pool[47].growthPerHour=80000;
 const result=balanced(pool,now);
 assert.equal(result[0].id,pool[47].id);
 assert.equal(new Set(result.slice(0,3).map(i=>i.category)).size,3);
 for(const start of [0,24]){
  const page=result.slice(start,start+24);
  assert.equal(page.filter(i=>i.category==='Films').length,2);
  assert.equal(page.filter(i=>i.category==='Series').length,5);
 }
});

test('Tussenstand geeft alleen recente gecontroleerde clips en start geen tweede zoekactie',async()=>{
 let route,finish,calls=0;
 register({get:(_,handler)=>route=handler},null,{clock:()=>now,retrieve:({report})=>{
  calls++;
  report(fixture(1,'Streams',3));report(fixture(2,'Films',190));
  return new Promise(resolve=>finish=resolve);
 }});
 const get=query=>new Promise(resolve=>route({query},{set(){},json:resolve}));
 const pending=get({});
 await new Promise(setImmediate);
 assert.equal((await get({partial:'1'})).items.length,1);
 assert.equal(calls,1);
 finish({items:[fixture(1,'Streams',3)],sources:{}});
 assert.equal((await pending).items.length,1);
 assert.equal((await get({partial:'1'})).items.length,0);
});

test('Een verse fetch telt alleen eerder ongeziene kaarten en behoudt resultaten na een algemene fout',async()=>{
  let route,calls=0, clock=now;
  const first=fixture(1,'Films',2), second=fixture(2,'Series',1);
  const responses=[
    {items:[first],sources:{}},
    {items:[first,second,second],sources:{}},
    new Error('offline'),
    {items:[first],sources:{}},
    {items:[first,second],sources:{}}
  ];
  register({get:(url,fn)=>{if(url==='/api/viral')route=fn;}},null,{
    clock:()=>clock, retrieve:async()=>{
      const result=responses[calls++];
      if(result instanceof Error)throw result;
      return result;
    }
  });
  const get=refresh=>new Promise(resolve=>route({query:{refresh}},{set(){},json:resolve}));
  assert.equal((await get()).added,0);
  assert.equal((await get()).refreshed,false);
  clock+=1000;
  const fresh=await get('1');
  assert.equal(fresh.items.length,2);
  assert.deepEqual(fresh.newIds,['YouTube:'+second.id]);
  assert.equal(fresh.added,1);
  clock+=1000;
  const failed=await get('1');
  assert.equal(failed.successful,false);
  assert.equal(failed.lastSuccessfulAt,fresh.at);
  assert.equal(failed.added,0);
  assert.ok(failed.items.every(item=>item.retained));
  assert.equal((await get('1')).items.length,1);
  assert.equal((await get('1')).added,0);
  assert.equal(calls,5);
});

test('Gemengde bronchecks onderscheiden redirect, limiet, tijdelijke fout, time-out en leeg profiel',async t=>{
  const attempts=new Map();
  t.mock.method(globalThis,'fetch',async(input,opts)=>{
    const url=new URL(input), key=url.hostname+url.pathname;
    attempts.set(key,(attempts.get(key)||0)+1);
    if(url.hostname==='www.youtube.com'){
      if(url.pathname==='/@KaiCenatLive/shorts' && !url.search) {
        assert.equal(opts.redirect,'manual');
        return Response.redirect('https://consent.youtube.com/m');
      }
      if(url.pathname==='/@Jynxzi/shorts'){
        if(attempts.get(key)===1)return new Response('',{status:503});
        throw new DOMException('timeout','TimeoutError');
      }
      if(url.pathname==='/@KaiCenatLive/shorts')return new Response('<meta itemprop="identifier" content="UCvCfpQXRXdJdL07pzTIA6Cw"><script>var ytInitialData = {};</script>');
      if(url.pathname==='/@tarik/shorts')return new Response(
        '<meta itemprop="identifier" content="UCTbtlMEiBfs0zZLQyJzR0Uw"><script>var ytInitialData = '+
        JSON.stringify({contents:{twoColumnBrowseResultsRenderer:{tabs:[{tabRenderer:{
          selected:true,endpoint:{commandMetadata:{webCommandMetadata:{url:'/@tarik/shorts'}}},
          content:{richGridRenderer:{contents:[]}}
        }}]}}})+';</script>');
      return new Response('',{status:429});
    }
    if(url.hostname==='consent.youtube.com')return Response.redirect('https://www.youtube.com/@KaiCenatLive/shorts?return=1');
    return new Response('',{status:404});
  });
  const result=await collect({clock:()=>now,credentials:{}});
  assert.equal(result.diagnostics.YouTube.status,'partial');
  assert.equal(result.diagnostics.YouTube.success,true);
  assert.equal(result.diagnostics.YouTube.count,0);
  assert.equal(attempts.get('www.youtube.com/@Jynxzi/shorts'),2);
  assert.equal(attempts.get('www.youtube.com/@IShowSpeed/shorts'),1);
  assert.ok(result.diagnostics.YouTube.checks.some(c=>c.source==='Jynxzi'&&c.status==='timeout'));
  assert.ok(result.diagnostics.YouTube.checks.some(c=>c.source==='KaiCenatLive'&&c.status==='format'));
  assert.ok(result.diagnostics.YouTube.failures.some(c=>c.code==='rate_limit'));
  assert.equal(result.diagnostics.TikTok.status,'not_found');
});

test('Twitch-test valideert lokaal token, controleert Helix en geeft geen geheime gegevens terug',async t=>{
  const {testTwitch}=require('../lib/viral-feed');
  let returned='fixture', paths=[];
  t.mock.method(globalThis,'fetch',async(input,options)=>{
    const url=new URL(input);
    paths.push(url.pathname);
    assert.equal(options.headers.Authorization,'Bearer fixture-token');
    assert.equal(url.searchParams.has('token'),false);
    if(url.hostname==='id.twitch.tv')return Response.json({client_id:returned,expires_in:3600});
    assert.equal(options.headers['Client-Id'],'fixture');
    return Response.json({data:url.pathname.endsWith('/users')?[{id:'100'}]:[]});
  });
  assert.equal((await testTwitch({})).status,'missing');
  assert.deepEqual(paths,[]);
  const credentials={clientId:'fixture',token:'fixture-token'};
  const ok=await testTwitch(credentials);
  assert.equal(ok.status,'ok');
  assert.equal(ok.count,0);
  assert.deepEqual(paths,['/oauth2/validate','/helix/users','/helix/clips']);
  returned='different';
  assert.equal((await testTwitch(credentials)).status,'auth');
  assert.doesNotMatch(JSON.stringify(ok),/fixture/);
});

test('Na herstart herkent de feed eerdere kaarten en behoudt die bij uitval', async()=>{
  let route, snapshot, clock=now;
  const store={load:()=>snapshot,save:value=>{snapshot=structuredClone(value);}};
  const app={get:(url,fn)=>{if(url==='/api/viral')route=fn;}};
  const get=()=>new Promise(resolve=>route({query:{refresh:'1'}},{set(){},json:resolve}));
  const first=fixture(1,'Films',2), second=fixture(2,'Series',1);
  register(app,null,{store,clock:()=>clock,retrieve:async()=>({items:[first]})});
  await get();
  assert.ok(snapshot);
  clock+=1000;
  register(app,null,{store,clock:()=>clock,retrieve:async()=>{throw Error('offline');}});
  assert.equal((await get()).items[0].retained,true);
  clock+=1000;
  register(app,null,{store,clock:()=>clock,retrieve:async()=>({items:[first,second]})});
  assert.deepEqual((await get()).newIds,['YouTube:'+second.id]);
});
