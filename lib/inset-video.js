// A phone video playing inside a wide stream has two dark gutters above
// the webcam and sharp, matching edges. Darkness alone isn't a video.
function classify(data,offset,width,height){
 if(width/height<1.4)return null;
 const x0=Math.floor(width*.15),x1=width-x0;
 const columns=new Uint16Array(width),rows=new Uint16Array(height);
 let middle=0,side=0,total=0;
 for(let y=0;y<height;y+=2)for(let x=x0;x<x1;x++){
  const i=offset+(y*width+x)*3;
  const bright=data[i]+data[i+1]+data[i+2]>54;
  if(x>=.365*width&&x<.635*width&&bright)rows[y]++;
  if(y<height*.16||y>height*.55)continue;
  if(bright)columns[x]++;
  if(x>=.39*width&&x<.61*width){total++;if(bright)middle++}
  else if(bright&&(x<width*.26||x>width*.74))side++;
 }
 if(!total||side>total*.045)return null;
 if(middle<total*.009)return {blank:true};
 if(middle<total*.18)return null;
 const first=columns.findIndex(n=>n>height*.036),last=columns.findLastIndex(n=>n>height*.036)+1;
 const w=(last-first)/width;
 if(w<.22||w>.42||Math.abs((last+first)/width-1)>.045)return null;
 const top=rows.findIndex(n=>n>width*.06),bottom=rows.findLastIndex(n=>n>width*.06)+2;
 return {x:first/width,w,top:top/height,bottom:bottom/height};
}
function detect(samples){
 const good=samples.map(s=>s.inset).filter(v=>v?.w);
 if(good.length<3||good.length<samples.length*.65)return null;
 const q=(key,n)=>good.map(v=>v[key]).sort((a,b)=>a-b)[Math.floor(n*good.length)];
 const w=q('w',.7),x=(1-w)/2;
 const y=Math.max(0,Math.min(.18,q('top',.15)-.01));
 const bottom=Math.min(1,Math.max(.82,q('bottom',.85)+.01));
 return {x,w,y,h:bottom-y};
}
// Never use one fixed crop for a phone video followed by a wide shot.
function brokenScene(samples){
 const count=samples.filter(s=>s.inset?.w).length;
 if(count<3)return false;
 return !detect(samples)||samples[0].inset?.blank||samples.at(-1).inset?.blank||
  samples.some((s,i)=>i>0&&!s.inset?.w&&!samples[i-1].inset?.w);
}
module.exports={classify,detect,brokenScene};
