'use strict';
// A local circular emoji sample, legacy converter kept for compatibility.
const {execFileSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path');
function palette(rgb){
 if(rgb.length!==30000)throw Error('Expected 100x100 RGB');
 const groups=new Map();
 for(let y=0;y<100;y++){
  const colorAt=x=>{
   if((x-49.5)**2+(y-49.5)**2>49**2)return null;
   const i=(100*y+x)*3;
   return Array.from(rgb.subarray(i,i+3),v=>Math.round(Math.round(v/25.5)*25.5).toString(16).padStart(2,'0')).join('').toUpperCase();
  };
  for(let x=0;x<100;){
   const color=colorAt(x),a=x++;
   while(x<100&&colorAt(x)===color)x++;
   if(!color)continue;
   if(!groups.has(color))groups.set(color,[]);
   groups.get(color).push('m '+a+' '+y+' l '+x+' '+y+' '+x+' '+(y+1)+' '+a+' '+(y+1));
  }
 }
 return [...groups].map(([color,paths])=>({color,shape:paths.join(' ')}));
}
const crypto=require('node:crypto');
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
// Pin both the authorized input and the actual straight RGBA pixels used in the title.
// A local manifest can be regenerated, so its digest alone cannot identify the design.
const sources={
 cry:{icon:'😭',side:250,hash:'666526c32add30e488d98e45076599caf5599359703f506e578477f93840c5fb',
  rgbaHash:'4592f4919dbcf4092a34c47e502e7ecc16d2f8e2a9156c6015b20bccb75576e3'},
 joy:{icon:'😂',side:160,hash:'8badb6a4f0a47001619e0dff2b3baedab63138f2913b07b80401a69ff94e1317',
  rgbaHash:'4a8f069412d36444366581cc652cf3046451fa83fc836d5b5027cd72700a95b0'}
};
const root=path.resolve(__dirname,'../data');
const asset=(id,side,pixels)=>({id,side,sha256:digest(pixels),rgba:pixels.toString('base64')});

// Recover legacy horizontal runs at native resolution. Never antialias individual cells.
function fromPalette(groups){
 const pixels=Buffer.alloc(40000);
 for(const {color,shape} of groups){
  if(!/^[a-f0-9]{6}$/i.test(color))throw Error('Invalid palette');
  const pixel=Buffer.from(color+'ff','hex');
  for(const [,start,y,end] of shape.matchAll(/m (\d+) (\d+) l (\d+) /g)){
   if(+y>=100||+end>100||+start>=+end)throw Error('Invalid palette bounds');
   pixels.fill(pixel,4*(100*y + Number(start)),4*(100*y + Number(end)));
  }
 }
 for(let y=0;y<100;y++)for(let x=0;x<100;x++){
  if(Math.hypot(x-49.5,y-49.5)<=49&&!pixels[4*(100*y+x)+3])throw Error('Incomplete palette');
 }
 return asset('cry-legacy',100,pixels);
}

// The two private references have distinct silhouettes. Only the known RGB crop gets a circular mask.
function decodeReference(name,bytes,ffmpeg){
 const source=sources[name];
 if(!source||digest(bytes)!==source.hash)throw Error('Verkeerd bronbestand voor deze emoji.');
 const pixels=execFileSync(ffmpeg,['-v','error','-threads','1','-f','png_pipe','-i','pipe:0',
  ...(name==='cry'?['-vf','crop=250:250:49:65']:[]),'-frames:v','1','-pix_fmt','rgba','-f','rawvideo','pipe:1'],
  {input:bytes,windowsHide:true,timeout:5000});
 if(pixels.length!==4*source.side**2)throw Error('Invalid image dimensions');
 if(name==='cry')for(let y=0;y<250;y++)for(let x=0;x<250;x++){
  pixels[4*(250*y+x)+3]=Math.round(255*Math.max(0,Math.min(1,124.5-Math.hypot(x-124.5,y-124.5))));
 }
 const decoded=asset(name+'-v1',source.side,pixels);
 if(decoded.sha256!==source.rgbaHash)throw Error('De gedecodeerde emoji wijkt af van het goedgekeurde beeld.');
 return {...decoded,sourceHash:source.hash,scope:'local-only'};
}

function readLibrary(dir=root){
 const library={};
 for(const [name,{icon,side,hash,rgbaHash}] of Object.entries(sources)){
  try{
   const entry=JSON.parse(fs.readFileSync(path.join(dir,'title-art',name+'-v1.json'),'utf8'));
   const bytes=Buffer.from(entry.rgba,'base64');
   if(entry.sourceHash!==hash||entry.sha256!==rgbaHash||bytes.length!==4*side**2)continue;
   const decoded=asset(name+'-v1',side,bytes);
   if(decoded.sha256===rgbaHash)library[icon]=decoded;
  }catch{/* Absent or damaged local art is reported when the icon is used. */}
 }
 // The old 100px palette has different pixels. Leave it on disk and let
 // captionsFor report missing artwork without silently changing the title.
 return library;
}
let cached;
function library(){return cached??=readLibrary()}

// Only generated paths enter the input list. The static overlay follows the complete ASS composition.
async function overlayTitles(filter,extra,events,width,dir,files){
 let graph=filter[1];
 const formats=[];
 for(const cue of events||[]){
  const art=cue.style==='TitleEmoji'&&cue.layers[0];
  if(!art?.rgba)continue;
  const file=path.resolve(dir,'title-'+crypto.randomUUID()+'.rgba');
  files.push(file);
  await fs.promises.writeFile(file,Buffer.from(art.rgba,'base64'),{flag:'wx'});
  const index=1+extra.filter(arg=>arg==='-i').length;
  formats[index]='rawvideo';
  extra.push('-f','rawvideo','-pixel_format','rgba','-video_size',art.side+'x'+art.side,'-i',file);
  const even=value=>Math.round(value*width/2160)*2;
  const side=Math.max(2,even(cue.size)),x=even(cue.x),y=even(cue.y-cue.size/2);
  if(filter[0]==='-vf'){
   graph='[0:v]'+graph+'[out]';
   filter.splice(0,filter.length,'-filter_complex',graph,'-map','[out]','-map','0:a:0?');
  }
  graph=graph.replace(/\[out\]$/,'[titleBase'+index+'];['+index+':v]format=rgba,scale='+side+':'+side+
   ':flags=lanczos,format=yuva420p[icon'+index+'];[titleBase'+index+'][icon'+index+']overlay='+x+':'+y+
   ":alpha=straight:eof_action=repeat:repeatlast=1:enable='gte(t,"+Number(cue.from)+")*lt(t,"+Number(cue.to)+")'[out]");
  filter[1]=graph;
 }
 return formats;
}
// media loads the shared caption renderer, which reads this library during startup.
module.exports={palette,fromPalette,decodeReference,readLibrary,library,overlayTitles};
if(require.main===module){
 // Explicit local import only. Do not fetch, bundle or expose source files.
 const [name,file]=process.argv.slice(2);
 if(!Object.hasOwn(sources,name)||!file)throw Error('node lib/title-reference.js cry|joy <authorized.png>');
 const art=decodeReference(name,fs.readFileSync(file),require('./media').ffmpeg);
 fs.mkdirSync(path.join(root,'title-art'),{recursive:true});
 fs.writeFileSync(path.join(root,'title-art',art.id+'.json'),JSON.stringify(art),{flag:'wx'});
}
