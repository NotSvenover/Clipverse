'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {publicationIssue,requirePublicationQuality}=require('../lib/publication-quality');

const hd={width:1920,height:1080,duration:12};
const portrait={width:1080,height:1920,duration:12};
const sd={width:640,height:360,duration:12};
function fixture(){
 const records={main:{media:hd},extra:{media:sd},'context-video:excerpt':{media:sd,sourceId:'main'}};
 const get=id=>records[id];
 const clip={sourceId:'main',start:0,end:12,export:{media:portrait}};
 const issue=output=>publicationIssue(clip,get,output);
 return {records,get,clip,issue};
}

test('An upscaled 1080p or 4K file cannot qualify a search copy from any platform',()=>{
 const {records,clip,get,issue}=fixture();
 const uhd={width:3840,height:2160};
 for(const platform of ['YouTube','Twitch','Kick','Local','TikTok','Instagram']){
  records.main={platform,media:sd};
  assert.match(issue(),/hoofdbron.*640 × 360.*Full HD/);
  assert.throws(()=>requirePublicationQuality(clip,get,uhd),e=>e.safe===e.message&&/Opschalen/.test(e.safe));
 }
 for(const media of [hd,portrait,uhd]){
  records.main={media};
  assert.equal(issue(),'');
  assert.match(issue(sd),/MP4.*640 × 360/);
 }
});

test('Explicit square and editorial crops require a full-size original and at least 1080 on the short side',()=>{
 const {records,clip,issue}=fixture();
 for(const [ratio,width,height] of [['1:1',1080,1080],['4:5',1080,1350],['4:3',1440,1080]]){
  clip.outputRatio='9:16';
  assert.match(issue({width,height}),/MP4/);
  clip.outputRatio=ratio;
  assert.equal(issue({width,height}),'');
  assert.match(issue({width,height:height+1}),/MP4/);
  assert.match(issue({width:width/2,height:height/2}),/MP4/);
  records.main.media={width,height};
  assert.match(issue({width,height}),/hoofdbron/);
  records.main.media=hd;
 }
});

test('Only visible video contributes, including muted inserts on the edited and sped-up timeline',()=>{
 const {clip,issue,records}=fixture();
 clip.segments=[{start:0,end:2},{start:6,end:10}];
 clip.speed=2;
 const insert={kind:'insert',assetId:'extra',at:2.9,duration:1,mute:true};
 clip.layers=[{...insert,enabled:false},{...insert,at:3},
  ...['sound','comparison','text','replay'].map(kind=>({...insert,kind})),
  {...insert,kind:'detail',assetId:'excerpt'}];
 assert.equal(issue(),'');
 clip.layers.push(insert);
 assert.match(issue(),/tussenbeeld.*640 × 360/);
 delete records.extra;
 assert.match(issue(),/tussenbeeld.*onbekend/);
 records.extra={media:portrait};
 assert.equal(issue(),'');
});

test('A watermark copy or joined archive cannot hide a low-resolution ancestor',()=>{
 const {clip,issue,records}=fixture();
 records.main.watermarkParent='joined';
 records.joined={media:portrait,callback:{imports:[{id:'one'},{id:'two'}]}};
 records.one={media:hd};
 records.two={media:sd};
 assert.match(issue(),/oorspronkelijke opname.*640 × 360/);
 records.two={media:hd,watermarkParent:'main'};
 assert.match(issue(),/onbekend/);
 records.two={media:hd};
 assert.equal(issue(),'');
 clip.layers=[{kind:'insert',assetId:'watermark',at:0,duration:1}];
 records.watermark={media:hd,watermarkParent:'extra'};
 assert.match(issue(),/640 × 360/);
});

test('Preserve stream-copy evidence after retention, require verifiable measurements for old exports',()=>{
 const {records,issue,clip}=fixture();
 records.main.retained={origin:'old'};
 records['context-video:excerpt'].sourceId='old';
 clip.layers=[{kind:'detail',assetId:'excerpt',at:0,duration:1}];
 assert.equal(issue(),'');
 records.old={media:sd};
 assert.match(issue(),/640 × 360/);
 delete records.old;
 delete clip.export.media;
 assert.match(issue(),/onbekend/);
 assert.equal(issue(portrait),'');
 for(const media of [undefined,{}, {width:'1920',height:1080},{width:Infinity,height:1080}]){
  records.main.media=media;
  assert.match(issue(portrait),/onbekend/);
 }
});

test('The Postiz media route rejects an upscaled source or undersized file before handing it off',async t=>{
 const {records,clip,get}=fixture();
 let handler,output=hd;
 Object.assign(clip,{revision:1,export:{file:'test.mp4',revision:1,media:hd}});
 t.mock.method(require('../lib/media'),'probe',async()=>output);
 const upload=t.mock.method(require('../lib/postiz'),'upload',async()=>({id:'simulated'}));
 require('../lib/story-tools').register({get(){},post(route,fn){
  if(route.endsWith('postiz-media'))handler=fn;
 }},(id,kind)=>kind==='clip'?clip:get(id),'.');
 const req={is:()=>true,get:name=>name==='host'?'127.0.0.1:3212':'http://127.0.0.1:3212',
  params:{id:'clip'},body:{revision:1}};
 const res={status(n){this.code=n;return this},json(body){this.body=body}};
 records.main.media=sd;
 await handler(req,res);
 assert.equal(res.code,409);
 assert.match(res.body.error,/hoofdbron/);
 records.main.media=hd;output=sd;
 await handler(req,res);
 assert.equal(res.code,409);
 assert.match(res.body.error,/MP4/);
 assert.equal(upload.mock.callCount(),0);
 output=portrait;
 await handler(req,res);
 assert.equal(res.body.id,'simulated');
 assert.equal(upload.mock.callCount(),1);
});
