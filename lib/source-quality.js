'use strict';
function resolution(track){
 const size=Math.min(track?.width,track?.height);
 return Number.isSafeInteger(size)&&size>0?size:0;
}
function bestLocal(sources){
 return sources.reduce((current,item)=>{
  const change=resolution(item.media)-resolution(current?.media);
  if(!current||change>0||(!change&&Number(item.media?.fps||0)>Number(current.media?.fps||0)))return item;
  return current;
 },null);
}
// A lower resolution fallback is useful for analysis, but must not pin
// an ordinary YouTube import to that copy indefinitely.
function mayRefresh(link,source,now=Date.now()){
 if(!source||link.platform!=='YouTube'||link.kind!=='video')return false;
 const size=resolution(source.media);
 return size>0&&size<1080&&(source.importMethod==='vidiq'||source.importMethod==='linked-file')&&
  !(now-Date.parse(source.created)<15*60*1000);
}
function betterAvailable(raw,current){
 return raw?.formats?.some(f=>f.protocol==='https'&&!f.has_drm&&f.vcodec!=='none'&&resolution(f)>resolution(current.media))===true;
}
function warning(source){
 const n=resolution(source?.media);
 if(source?.platform!=='YouTube'||!n||n>=720)return '';
 return 'Lage bronkwaliteit ('+n+'p). Controleer de scherpte vóór publicatie. Een grotere export voegt geen beelddetail toe.';
}
module.exports={resolution,bestLocal,mayRefresh,betterAvailable,warning};
