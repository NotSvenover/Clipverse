'use strict';
// A local circular emoji sample, converted to palette paths for libass and Canvas.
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
if(require.main===module){
 const [file,time,left,top,diameter]=process.argv.slice(2);
 if(![time,left,top,diameter].every(n=>/^\d+$/.test(n)))throw Error('Expected time x y diameter');
 const data=execFileSync(require('./media').ffmpeg,['-v','error','-ss',time,'-i',file,'-vf','format=rgb24,crop='+diameter+':'+diameter+':'+left+':'+top+',scale=100:100','-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{windowsHide:true});
 fs.writeFileSync(path.resolve(__dirname,'../data/title-cry.json'),JSON.stringify(palette(data)));
}
module.exports={palette};
