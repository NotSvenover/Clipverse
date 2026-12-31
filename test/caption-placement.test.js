'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {captionsFor,captionPlacement,claughCaptions}=require('../lib/short-captions');
const {studioOptions}=require('../lib/editor');
const {snapshot}=require('../lib/versions');
const clip={...claughCaptions,layout:'camera',preset:'viral-streamer',outputRatio:'9:16',
 titlePlacement:'overlay',titleStyle:'vault',titleY:768,start:0,end:2,hook:'',
 captions:[{start:.2,end:1.26,text:'Hold on a second.',timing:'aligned',
  words:['Hold','on','a','second.'].map((text,i)=>({text,start:.2+.26*i,end:.42+.26*i}))}]};
function matches(changes,y,insert){
 const c={...clip,...changes};
 const {ass,preview}=captionsFor(c,insert);
 const rows=preview.filter(event=>event.style==='Caption');
 assert.ok(rows.length>=4);
 for(const {text} of rows){
  assert.ok(text.includes('\\pos(540,'+y+')'),text);
  assert.ok(ass.includes(text),text);
 }
}
test('one sentence can leave a picture clear across preview, undo, cuts and export',()=>{
 const {montageCaptions}=require('../lib/short-captions');
 const captions=['top','bottom',undefined].map((position,i)=>({
  start:.2+2*i,end:1.55+2*i,text:'Look at it.',position,
  words:['Look','at','it.'].map((text,j)=>({text,start:.2+2*i+.4*j,end:.47+2*i+.4*j}))
 }));
 for(const captionStyle of ['minimal','claugh']){
  const c={...clip,layout:'manual',preset:'clean',captions,end:6,safeZone:'shorts',captionStyle,
   segments:[{start:2,end:4},{start:0,end:2},{start:4,end:6}],captionSize:76,captionOutline:6,captionBottom:512};
  const stored=snapshot(c);
  const extract=source=>{
   const {ass,preview}=captionsFor(source);
   const rows=preview.filter(x=>x.style==='Caption');
   return [.3,2.3,4.3].map(at=>{
    const cue=rows.find(item=>item.from<=at&&item.to>at);
    assert.ok(cue&&ass.includes(cue.text));
    return Number(cue.text.match(/\\pos\(\d+,(\d+)\)/)[1]);
   });
  };
  const [top,bottom,normal]=extract(c);
  assert.ok(top>=180&&top<470&&bottom>=1420&&bottom<=1590);
  assert.equal(normal,1408);
  assert.deepEqual(extract({...c,segments:undefined,captions:montageCaptions(c)}),[bottom,top,normal]);
  assert.deepEqual(stored.captions,captions);
 }
});
test('a stale title position no longer pushes the subtitles down when the title is absent',()=>{
 for(const a of [{},{hook:' '},{hook:'Hold on',hookEnabled:false},{captionFlow:'reveal'}])matches(a,768);
 assert.deepEqual(captionPlacement(clip),{automatic:768,game:1196});
 matches({hook:'Hold on'},1196);
 matches({hook:'Hold on',titleY:338},768);
 matches({hook:'Hold on',titleY:963},1196);
 matches({hook:'Hold on',titleY:768,titlePlacement:'bands'},874);
 matches({hook:'Hold on',titleY:768,titlePlacement:'bands',gameTop:true},1046);
});
test('reversing the camera protects the title, even when it follows the bottom seam',()=>{
 matches({gameTop:true},1152);
 matches({gameTop:true,hook:'Hold on',titleY:1152},724);
 matches({gameTop:true,hook:'Hold on',titleY:330},1152);
 matches({titleStyle:'classic',hook:'Hold on'},1196);
});
test('manual drag, position reset and version snapshot preserve a deliberate override',()=>{
 const manual=studioOptions({captionBottom:670},clip);
 matches({captionBottom:manual.captionBottom},1250);
 assert.equal(snapshot({...clip,...manual}).captionBottom,670);
 const reset=studioOptions({captionBottom:0},{...clip,...manual});
 matches({captionBottom:reset.captionBottom},768);
 matches({captionBottom:724},1196);
 matches({captionBottom:1152,gameTop:true},768);
});
test('honors a stable full-width custom boundary and avoids a floating or changing facecam',()=>{
 const frameLayers={layout:'camera',camera:{x:0,y:0,w:1080,h:802},gameplay:{x:0,y:802,w:1080,h:1118}};
 matches({frameLayers},802);
 matches({frameLayers:{...frameLayers,shots:[{start:.4,end:1,gameplay:{...frameLayers.gameplay,sx:.1}}]}},802);
 for(const camera of [{hidden:true},{fit:true},{x:200,w:420},{h:730}]){
   matches({frameLayers:{...frameLayers,camera:{...frameLayers.camera,...camera}}},1196);
 }
 matches({frameLayers:{...frameLayers,shots:[{start:.5,end:1,camera:{...frameLayers.camera,h:728}}]}},1196);
});
test('new split variants follow the seam on both platforms and preserve an explicit override',()=>{
 const source={media:{duration:6},id:'clip-source'};
 const story={segments:[{start:0,end:5}],hooks:['',''],turn:{start:3}};
 for(const yt of [false,true]){
   const build=base=>require('../lib/platform-edit').build(source,clip.captions,story,yt,base);
   const item=build({layout:'camera'});
   assert.equal(item.captionBottom,0);
   assert.equal(item.captionFlow,'focus');
   matches(item,768);
   matches(build({layout:'camera',captionBottom:560}),1360);
   assert.equal(build({layout:'blur'}).captionBottom,535);
 }
});
test('plain footage and inserts retain their existing placement',()=>{
 matches({layout:'blur'},1196);
 matches({layout:'track'},1196);
 matches({layout:'fit'},1196);
 matches({layout:'blur',cutaway:{id:'tenor:1'}},1310);
 matches({layout:'camera'},1310,{web:true});
 assert.equal(captionPlacement({...clip,outputRatio:'1:1'}).automatic,1196);
});
