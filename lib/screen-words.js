'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const exec=require('node:util').promisify(require('node:child_process').execFile);

// OCR only locates a real crop. Neither the extracted text nor a screenshot
// is stored in the library. One batch uses one local OCR process.
async function screenWords(image,signal){
 signal?.throwIfAborted();
 const filename=path.join(require('./media').scratchDirectory(),randomUUID()+'.png');
 const cmd=await fs.readFile(path.join(__dirname,'chat-ocr.ps1'),'utf8');
 const powershell=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 try{
  await image.removeAlpha().png().toFile(filename);
  const {stdout}=await exec(powershell,['-NoProfile','-NonInteractive','-Command',cmd],{
   windowsHide:true,signal,timeout:8500,maxBuffer:256*1024,env:{...process.env,CLIPVERSE_CHAT_FRAME:filename}});
  return JSON.parse(stdout.replace(/^\uFEFF/,''));
 }finally{await fs.rm(filename,{force:true});}
}

// One bounded decode and one contact sheet for either chat corners or
// confirmation dialogs. Preserve the requested order of preference.
module.exports=async function scan(source,times,rect,signal,locate){
 signal?.throwIfAborted();
 const preferred=[...new Set(times)];
 const {width,height,left=0,top=0,tile=width,columns=[0]}=rect;
 const bytes=width*height*3;
 if(!Number.isSafeInteger(bytes)||bytes<=0||preferred.length>12||
    preferred.some(t=>!Number.isFinite(t)||t<0)||columns.some(x=>x<0||x+tile>width))return;
 // At 4K the full chat strip can exceed the decode budget. Keep the
 // closest requested moments before sorting them into source order.
 const seeks=preferred.slice(0,Math.floor(32e6/bytes));
 if(!seeks.length)return;
 const sorted=[...seeks].sort((a,b)=>a-b),first=sorted[0];
 const select=sorted.map(t=>{
  const at=(t-first).toFixed(3);
  return 'gte(t,'+at+')*(isnan(prev_t)+lt(prev_t,'+at+'))';
 }).join('+');
 const {data:batch}=await require('./media').run(['-v','error','-ss',String(first),'-t',String(sorted.at(-1)-first+.25),
  '-i',source.file,'-an','-frames:v',String(sorted.length),'-vf',"select='"+select+"',crop="+[width,height,left,top].join(':'),
  '-fps_mode','passthrough','-pix_fmt','rgb24','-f','rawvideo','-'],undefined,bytes*sorted.length,undefined,signal);
 if(batch.length!==bytes*sorted.length)return;
 const frames=[],step=height+24,stride=tile+32;
 for(const seek of seeks){
  const pos=sorted.indexOf(seek)*bytes,data=batch.subarray(pos,pos+bytes);
  for(const x of columns){
   const region=tile===width?data:Buffer.alloc(tile*height*3);
   if(tile!==width)for(let y=0;y<height;y++)data.copy(region,y*tile*3,(y*width+x)*3,(y*width+x+tile)*3);
   frames.push({seek,x,data:region});
  }
 }
 const image=require('sharp')({create:{width:stride+tile,height:Math.ceil(frames.length/2)*step,channels:3,background:'black'}})
  .composite(frames.map(({data},i)=>({input:data,raw:{width:tile,height,channels:3},left:i%2*stride,top:step*Math.floor(i/2)})));
 const lines=await screenWords(image,signal);
 for(const [i,{seek,x,data}] of frames.entries()){
  const local=lines.map(l=>({words:l.words.map(w=>({...w,x:w.x-i%2*stride,y:w.y-step*Math.floor(i/2)}))
   .filter(w=>w.x>=0&&w.x+w.w<=tile&&w.y>=0&&w.y+w.h<=height)}));
  const crop=locate(local,data);
  if(crop)return {seek,crop:{...crop,left:left+x+crop.left,top:top+crop.top}};
 }
};
