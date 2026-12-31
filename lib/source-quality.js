'use strict';
function resolution(track){
 const size=Math.min(track?.width,track?.height);
 return Number.isSafeInteger(size)&&size>0?size:0;
}
// Treat nominal rates (60 and 59.94) as the same tier. Comparing the
// raw numbers would download the same source again on every import.
function compare(a,b){
 return resolution(a)-resolution(b)||Math.round(a?.fps||0)-Math.round(b?.fps||0);
}
function bestLocal(sources){
 return sources.reduce((best,item)=>!best||compare(item.media,best.media)>0?item:best,null);
}
function mayRefresh(link){
 return ['YouTube','Twitch','Kick'].includes(link.platform)&&['video','vod','clip'].includes(link.kind);
}
function target(raw,platform){
 const formats=(raw?.formats||[]).filter(f=>!f.has_drm&&
  (f.protocol==='https'||platform!=='YouTube'&&['m3u8','m3u8_native','http_dash_segments'].includes(f.protocol)));
 const audio=formats.some(f=>f.vcodec==='none'&&f.acodec!=='none');
 return formats.reduce((best,f)=>{
  if(!resolution(f)||f.vcodec==='none'||(f.acodec==='none'&&!audio))return best;
  return !best||compare(f,best)>0?f:best;
 },null);
}
function label(media){
 return resolution(media)+'p'+(media?.fps?' · '+Math.round(media.fps)+' fps':'');
}
function issue(platform,media,expected){
 if(expected&&compare(expected,media)>0)
  return 'Ontvangen '+label(media)+'. De bron vermeldt ook '+label(expected)+'.';
 if(!expected&&['YouTube','Twitch','Kick'].includes(platform)&&resolution(media)<1080)
  return 'Alleen '+label(media)+' beschikbaar. De hoogste kwaliteit op '+platform+' kon niet worden gecontroleerd.';
 return '';
}
function warning(source){
 const n=resolution(source?.media);
 if(source?.platform!=='YouTube'||!n||n>=720)return '';
 return 'Lage bronkwaliteit ('+n+'p). Controleer de scherpte vóór publicatie. Een grotere export voegt geen beelddetail toe.';
}
module.exports={resolution,compare,bestLocal,mayRefresh,target,label,issue,warning};
