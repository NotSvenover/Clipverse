const test = require('node:test');
const assert = require('node:assert/strict');
const {register,filter} = require('../lib/discovery');

test('Twitch gebruikt de kanaallogin en echte clipstatistieken',async t=>{
  const routes = {};
  register({get:(url,fn)=>routes[url]=fn,post(){}},{all:()=>[]},{clientId:'test',token:'dummy'});
  const calls=[];
  t.mock.method(global,'fetch',async (url,options)=>{
    calls.push(url);
    assert.equal(options.headers.Authorization,'Bearer dummy');
    return Response.json({data:url.pathname.endsWith('/users')?[{id:'42'}]:[
      {id:'Voorbeeld',created_at:'2025-03-01T04:00:00Z',view_count:53,duration:12.3}
    ]});
  });
  let result;
  const query={platform:'Twitch',creator:'@Maker',minViews:'53',to:'2025-03-01'};
  await routes['/api/discovery']({query},{json:data=>result=data});
  assert.deepEqual(result.errors,[]);
  assert.equal(calls[0].searchParams.get('login'),'maker');
  assert.equal(calls[1].searchParams.get('broadcaster_id'),'42');
  assert.equal(calls[1].searchParams.get('ended_at'),'2025-03-02T00:00:00.000Z');
  assert.equal(result.items[0].url,'https://clips.twitch.tv/Voorbeeld');
  assert.equal(result.items[0].views,53);
  assert.equal(result.items[0].duration,12.3);
});

test('Reposts en gemeten groei onderscheiden nul van ontbrekende data',()=>{
  const growth={from:'2025-01-01T00:00Z',to:'2025-01-01T02:00Z',views:12};
  const rows=[{}, {reposts:0}, {reposts:4,growth}];
  assert.deepEqual(filter(rows,{sort:'reposts',minReposts:'0'}).map(x=>x.reposts),[4,0]);
  assert.equal(filter(rows,{minGrowth:'6'}).length,1);
  assert.equal(filter(rows,{minGrowth:'7'}).length,0);
});
