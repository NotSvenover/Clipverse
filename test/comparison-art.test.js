'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {options,compose}=require('../lib/layers');
const {graphic}=require('../public/layers');
const {safeZone}=require('../lib/short-captions');
const {snapshot,restore}=require('../lib/versions');
const digest=p=>createHash('sha256').update(p).digest('hex');
const bytes=graphic.side**2*4;
const first=Buffer.alloc(bytes,Buffer.from([255,0,0,255]));
const second=Buffer.alloc(bytes,Buffer.from([0,255,0,255]));
const picture=p=>({assetId:digest(p),credit:'Local drawing',cleared:true,identity:true,relevant:true});
const layer={kind:'comparison',id:'pair',at:.25,duration:.5,enabled:true,
 left:picture(first),right:picture(second),editorial_reason:'spoken_comparison',reverse:false,x:.5,y:.62,size:.22};
const clip={layers:[layer],start:0,end:2,revision:1,outputRatio:'9:16'};
const normalized=row=>options({layers:[row]}).layers[0];

test('editorial reasons are optional for older text, validated and retained for new events',()=>{
 const label={id:'title',kind:'text',at:0,duration:1,text:'Setup'};
 assert.ok(!('editorial_reason' in normalized(label)));
 assert.equal(normalized({...label,editorial_reason:'needed_context'}).editorial_reason,'needed_context');
 for(const editorial_reason of ['','not valid','a'.repeat(101),true,1,null])
  assert.throws(()=>normalized({...label,editorial_reason}),/reden/);
});
test('both local subjects require independent, strict attestations and an explicit purpose',()=>{
 assert.deepEqual(normalized(layer),layer);
 assert.ok(graphic.ready(layer));
 for(const side of ['left','right']){
  for(const [key,value] of Object.entries({identity:'true',relevant:1,cleared:false,credit:' ',assetId:'https://remote'}))
   assert.ok(!graphic.ready(normalized({...layer,[side]:{...layer[side],[key]:value}})));
 }
 for(const change of [{left:null},{right:layer.left},{enabled:false},{editorial_reason:''},{editorial_reason:'other'}])
  assert.ok(!graphic.ready(normalized({...layer,...change})));
 const stored=snapshot(clip);
 assert.throws(()=>restore({...clip,locks:{inserts:true}},stored,'inserts'),/Ontgrendel/);
 assert.deepEqual(restore({...clip,layers:[]},stored,'inserts').layers,[layer]);
});
test('two equal-size subjects flank a reversible arrow inside the safe area at every output size',()=>{
 for(const [w,h] of [[1080,1920],[720,1280],[576,1024],[320,180],[720,720]]){
  for(const safe of ['tiktok','shorts','reels'])for(const x of [0,.5,1])for(const y of [.55,.62,.8]){
   const zone=safeZone({safeZone:safe,safeInset:120});
   const box=graphic.shelf({...layer,x,y},w,h,zone);
   assert.equal(box.w,box.h*3);
   assert.ok(box.y>=.55*h&&box.y+box.h<=Math.min(.8,1-zone.bottom/1920)*h);
   assert.ok(box.x>=zone.left*w/1080&&box.x+box.w<=w*(1-zone.right/1080));
  }
 }
 const pixels=graphic.pixels(first,second,false),reversed=graphic.pixels(first,second,true);
 const color=(p,x,y)=>Array.from(p.subarray((960*y+x)*4,(960*y+x+1)*4));
 assert.deepEqual(color(pixels,0,0),[255,0,0,255]);
 assert.deepEqual(color(pixels,959,319),[0,255,0,255]);
 assert.deepEqual(color(pixels,480,92),[255,255,255,255]);
 assert.equal(color(pixels,590,96)[3],255);
 assert.equal(color(reversed,590,96)[3],0);
 assert.equal(color(reversed,369,96)[3],255);
});
test('export places the pair before speech, with a silent all-or-nothing fallback for damaged, offline or unlicensed art',t=>{
 fs.mkdirSync('test-output',{recursive:true});
 const dir=fs.mkdtempSync(path.resolve('test-output','art-')),files=[];
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=p=>path.join(dir,'picture-'+digest(p));
 for(const data of [first,second])fs.writeFileSync(file(data),data);
 const get=(id,kind)=>kind==='comparison-art'?{file:path.join(dir,id.replace('comparison-art:','picture-'))}:null;
 function build(item,lookup=get){
  const extra=[],warnings=[],formats=[];
  const args=compose({...clip,layers:[item]}, {},['-vf','scale=1080:1920,ass=words.ass'],
   extra,formats,lookup,warnings,{dir,files})('anull');
  assert.deepEqual(warnings,[]);
  return {args,extra,formats};
 }
 const {args,extra,formats}=build(layer);
 assert.match(args[1],/overlay=.*gte\(round\(t\*100000\),25000\).*lt\(round\(t\*100000\),75000\).*?,ass=words.ass/);
 assert.equal(formats[1],'rawvideo');
 assert.equal(extra.at(-1),files[0]);
 assert.equal(fs.statSync(files[0]).size,3*bytes);
 const clean=result=>{assert.deepEqual(result.extra,[]);assert.doesNotMatch(result.args[1],/overlay=/);};
 clean(build({...layer,right:{...layer.right,cleared:false}}));
 clean(build(layer,()=>{throw Error('offline');}));
 fs.writeFileSync(file(first),second);
 clean(build(layer));
 fs.unlinkSync(file(first));
 clean(build(layer));
 assert.equal(files.length,1);
});
