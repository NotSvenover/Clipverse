'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const queue=require('../public/queue');
const source={id:'video',kind:'video',platform:'YouTube',fullHD:false,media:{width:640,height:360,duration:3600,audio:true}};
const failed={id:'import',sourceId:'video',type:'url',status:'failed',errorCode:'SOURCE_QUALITY',qualityLabel:'360p'};
function card(job,item=source){
 return queue.card(job,{time:String,when:String,esc:String,clips:new Map(),sources:new Map([[source.id,item]]),exported:()=>false},Date.now());
}

test('a failed long YouTube import offers Twitch recovery alongside both existing quality choices',()=>{
 const html=card(failed);
 assert.match(html,/data-original-vod="import"[^>]*>Gebruik Twitch-origineel/);
 assert.match(html,/Opnieuw naar Full HD zoeken/);
 assert.match(html,/Alleen proefmontage/);
 assert.ok(queue.acceptsOriginal(failed,{...source,fullHD:undefined}));
 for(const edit of [{status:'done'},{status:'running'},{status:'cancelled'},{type:'analyze'},
  {sourceId:'other'},{sourceId:undefined},{retryBlocked:'busy'},{retryAvailable:false},{errorCode:'other'}])
  assert.doesNotMatch(card({...failed,...edit}),/data-original-vod/);
 for(const edit of [{missing:true},{retained:true},{platform:'Twitch'},{platform:'Lokaal'},{fullHD:true},{media:null},
  {protected:true},{sensitive:true},{privacyReview:true},{kind:'stream'},{kind:'channel'},{liveWindow:{}}])
  assert.doesNotMatch(card(failed,{...source,...edit}),/data-original-vod/);
 for(const edit of [{width:1920,height:1080},{width:360,height:640},{width:NaN},{height:0},
  {duration:240},{duration:Infinity},{audio:false}])
  assert.doesNotMatch(card(failed,{...source,media:{...source.media,...edit}}),/data-original-vod/);
 assert.doesNotMatch(card(failed,null),/data-original-vod/);
});

test('a VOD link always identifies one whole Twitch recording without ad hoc query data',()=>{
 for(const value of ['https://m.twitch.tv/videos/2345/?t=3h2m1s',' http://twitch.tv/videos/2345#t=23 ',
                     'https://www.twitch.tv/videos/2345'])
  assert.equal(queue.vodLink(value),'https://www.twitch.tv/videos/2345');
 for(const value of ['','2345','https://twitch.tv/streamer','https://twitch.tv/videos/0',
  'https://twitch.tv/videos/01','https://www.twitch.tv/videos/2345/extra',
  'https://twitch.tv.example.org/videos/2345','https://x@twitch.tv/videos/2345','https://youtube.com/watch?v=2345'])
  assert.equal(queue.vodLink(value),null);
});

test('story counts survive every queue phase and keep text blocks separate from analysis progress',()=>{
 const stories={examined:11,matched:7,edited:4,held:3,read:8,total:22,state:'ready'};
 const base={id:'stories',type:'analyze',sourceId:'video',originalVod:'12345',stage:'Gesprekken lezen',stories};
 for(const status of ['queued','running','done','failed','cancelled','interrupted']){
  const html=card({...base,status});
  assert.match(html,/Twitch-opname 12345/);
  assert.match(html,/11<\/b> onderzocht.*7<\/b> op Twitch gevonden.*4<\/b> afgewerkt.*3<\/b> aangehouden/);
  assert.equal(html.includes('8 van 22 tekstblokken'),status==='running');
 }
 for(const state of ['off','interrupted']){
  const html=card({...base,status:'done',originalVod:undefined,stories:{...stories,state,edited:0}});
  assert.match(html,/0<\/b> afgewerkt/);
  assert.ok(html.includes(state==='off'?'Tweede verhaalcontrole uit':'Verhaalcontrole onderbroken'));
  assert.doesNotMatch(html,/op Twitch|tekstblokken/);
 }
 assert.doesNotMatch(card({...base,status:'running',stories:{...stories,read:22}}),/tekstblokken/);
 const firstBlock=card({...base,status:'running',stories:{...stories,state:'off',read:0}});
 assert.match(firstBlock,/0 van 22 tekstblokken/);
 assert.doesNotMatch(firstBlock,/verhaalcontrole uit/);
 assert.doesNotMatch(card({...base,status:'running',stage:'Video-editor'}),/tekstblokken/);
 assert.doesNotMatch(card(failed),/cvStories|cvStoryState/);
 assert.doesNotMatch(card({...base,status:'running',stories:{examined:'<script>',held:-1,edited:NaN}}),/script|NaN|aangehouden/);
});
