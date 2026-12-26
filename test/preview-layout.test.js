const test=require('node:test');
const assert=require('node:assert/strict');
const {size,raster,point,matrix}=require('../public/preview-layout');
const {box,previewBox}=require('../public/layers');
const {dimensions}=require('../lib/finishing');
const source={width:240,height:160,sar:1};
const formats={'9:16':[540,960],'16:9':[960,540],'1:1':[960,960],'4:5':[768,960],'4:3':[960,720],original:[960,640]};
const near=(a,b)=>assert.ok(Math.abs(a-b)<.00001,a+' differs from '+b);

test('all output ratios retain their shape and encode dimensions on every quality setting',()=>{
 for(const [outputRatio,[width,height]] of Object.entries(formats)){
  const {w,h,sx,sy}=size(outputRatio,source);
  assert.deepEqual([w,h],[width,height]);
  assert.equal(540*sx,w);
  assert.equal(960*sy,h);
  for(const outputSize of [720,1080,1440,2160]){
   const doc={outputRatio,outputSize};
   const actual=raster(doc,source),expected=dimensions(doc,source);
   assert.deepEqual([actual.w,actual.h],expected);
   near(w/h,expected[0]/expected[1]);
  }
 }
 const anamorphic={width:720,height:576,sar:16/15};
 assert.deepEqual(size('original',anamorphic),size('4:3'));
 assert.deepEqual(raster({outputRatio:'original'},anamorphic),{w:720,h:576});
 assert.deepEqual(size('original'),size('9:16'));
});

test('script anchors and caption hits remain aligned in a contained, resized canvas',()=>{
 for(const [outputRatio,[width,height]] of Object.entries(formats)){
  const {sx,sy}=size(outputRatio,source);
  for(const bounds of [{left:37,top:118,width:340,height:201},{left:-65,top:21,width:510,height:703}]){
   const zoom=Math.min(bounds.width/width,bounds.height/height);
   for(const [px,py] of [[0,0],[540,960],[170,1450],[1080,1920]]){
    const x=bounds.left+(bounds.width-zoom*width)/2+px/2*sx*zoom;
    const y=bounds.top+(bounds.height-zoom*height)/2+py/2*sy*zoom;
    const found=point(x,y,bounds,{width,height});
    near(found.x,px);near(found.y,py);
   }
  }
 }
 // A click in the top letterbox area must not hit a title anchored at y=0.
 assert.ok(point(300,10,{left:0,top:0,width:600,height:600},{width:960,height:540}).y<0);
});

test('insert preview projects the actual even-pixel render rectangle for all ratios',()=>{
 const row={x:.6,y:.2,size:.33};
 for(const outputRatio of Object.keys(formats)){
  const doc={outputRatio,outputSize:720};
  const {w,h}=size(outputRatio,source),output=raster(doc,source);
  const preview=previewBox(row,w,h,240,160,output);
  const encoded=box(row,output.w,output.h,240,160);
  for(const key of ['w','x'])near(preview[key]*output.w/w,encoded[key]);
  for(const key of ['h','y'])near(preview[key]*output.h/h,encoded[key]);
  assert.ok(preview.x>=0&&preview.y>=0&&preview.x+preview.w<=w&&preview.y+preview.h<=h);
 }
 assert.deepEqual(previewBox(row,960,640,240,160,{w:240,h:160}),
  {x:384,y:88,w:320,h:208});
});

test('base image grade leaves the default untouched and approximates the encoded RGB sample',()=>{
 assert.equal(matrix({}),'');
 assert.equal(matrix({brightness:0,contrast:1,saturation:1}),'');
 const apply=(grade,r,g,b)=>{
  const values=matrix(grade).split(' ').map(Number);
  assert.equal(values.length,20);
  assert.deepEqual(values.slice(-5),[0,0,0,1,0]);
  return [0,5,10].map(i=>Math.round(r*values[i]+g*values[i+1]+b*values[i+2]+255*values[i+4]));
 };
 assert.deepEqual(apply({saturation:0},255,0,0),[76,76,76]);
 const sample=apply({brightness:.05,contrast:1.15,saturation:.5},254,0,0);
 for(const [i,target] of [167,44,40].entries())assert.ok(Math.abs(sample[i]-target)<=6);
});
