'use strict';

// Each boundary is rounded once on the final clock. Using cumulative frames
// avoids drift when the same utterance spans multiple pictures.
function frames(shots,rate){
 let cursor=0;
 if(!Array.isArray(shots)||!shots.length||shots.length>24)throw Error('Ongeldige reeks beelden.');
 return shots.map(s=>{
  if(!Number.isFinite(s.at)||!Number.isFinite(s.duration)||s.duration<=0||Math.abs(s.at-cursor)>.003)
   throw Error('De beeldwissels sluiten niet op elkaar aan.');
  const first=Math.round(cursor*rate);
  cursor=s.at+s.duration;
  return {...s,first,last:Math.round(cursor*rate)};
 }).filter(s=>s.last>s.first);
}
function pan(keys,axis=1,center=.5){
 if(!keys?.length)return String(center);
 let t=-1;
 for(const k of keys){
  if(keys.length>32||!Array.isArray(k)||k.length!==3||!k.every(Number.isFinite)||k[0]<=t||k[axis]<0||k[axis]>1)
   throw Error('Ongeldig volgpunt.');
  t=k[0];
 }
 // A sum of bounded ramps avoids long nested if expressions in libavfilter.
 return keys.reduce((expr,k,i)=>{
  if(!i)return String(k[axis]);
  const prev=keys[i-1],delta=k[axis]-prev[axis];
  if(Math.abs(delta)<.00001)return expr;
  return expr+'+('+delta.toFixed(5)+')*clip((t-'+prev[0]+')/'+(k[0]-prev[0]).toFixed(4)+',0,1)';
 },'');
}
function crop(height,fraction,x,y='.5'){
 // Maintain square pixels for 4:3 through 2:1, including odd source sizes.
 const h='trunc(ih*'+fraction+'/2)*2',w='trunc(ih*'+fraction+'*1080/'+height+'/2)*2';
 return "crop="+w+":"+h+":'clip(iw*("+x+")-ow/2,0,iw-ow)':'clip(ih*("+y+")-oh/2,0,ih-oh)',scale=1080:"+height+',setsar=1';
}
function graph(plan,input,normalize,ass,extra,clip={}){
 const fps=Number(clip.outputFps)||Number(input.fps)||30;
 if(!Number.isFinite(fps)||fps<1||fps>120)throw Error('Onbekende beeldsnelheid.');
 const shots=frames(plan.shots,fps);
 if(!shots.length)throw Error('Geen bruikbare beeldwissels.');
 const pieces=['[0:v]'+normalize+'fps='+fps+':start_time=0:round=near,split='+shots.length+shots.map((_,i)=>'[shot'+i+']').join('')];
 let index=1;
 shots.forEach((s,i)=>{
  const start='[shot'+i+']trim=start_frame='+s.first+':end_frame='+s.last+',setpts=PTS-STARTPTS,';
  const end='[done'+i+']',x=pan(s.keys),y=pan(s.keys,2);
  if(s.kind==='archive'){
   const a=s.asset,c=a?.crop;
   if(!c||!a.mute||![c.x,c.y,c.w,c.h,a.seek,a.duration].every(Number.isFinite))throw Error('Archiefbeeld ontbreekt.');
   extra.push('-ss',String(a.seek),'-t',String(a.duration),'-threads','2','-i',a.file);
   pieces.push('['+(index++)+':v]crop='+[c.w,c.h,c.x,c.y].join(':')+',scale=1080:936,setsar=1,setpts=PTS-STARTPTS,fps='+fps+
    ',tpad=stop_mode=clone:stop_duration=0.25[ring'+i+']',
    start+crop(984,.94,x)+'[speaker'+i+']',
    '[ring'+i+'][speaker'+i+']vstack=inputs=2:shortest=1,setsar=1'+end);
  }else if(s.kind==='split'){
   pieces.push(start+'split[talk'+i+'][phone'+i+']',
    '[talk'+i+']'+crop(936,.867,s.side==='right'?'.303':'.697','.5')+'[top'+i+']',
    '[phone'+i+']'+crop(984,.54,x,y)+'[close'+i+']',
    '[top'+i+'][close'+i+']vstack=inputs=2:shortest=1,setsar=1'+end);
  }else{
   const width=input.width*(input.sar||1)/input.height;
   const full=Math.ceil(540/width)*2;
   let h=s.original?full:s.kind==='focus'?(s.emphasis?1750:1430):s.kind==='reaction'?1490:s.host?1330:s.keys?1160:850;
   h=Math.max(full,h);
   const main=s.original?'scale=1080:'+h+',setsar=1':crop(h,1,x);
   // Keep the foreground crop and its original vertical anchor identical.
   // The flat matte needs no duplicate, low-res copy of the moving picture.
   const top=Math.round((1920-h)*.44);
   if(clip.wideBackdrop==='ink'){
    const fit=h>1920?'crop=1080:1920:0:'+(-top):'pad=1080:1920:0:'+top+':color=0x0b0c10';
    pieces.push(start+main+','+fit+',setsar=1'+end);
   }else pieces.push(start+'split[fill'+i+'][main'+i+']',
    '[fill'+i+']scale=96:172:force_original_aspect_ratio=increase:force_divisible_by=2,crop=96:172,gblur=sigma=8,eq=brightness=-.21:saturation=.75,scale=1080:1920,setsar=1[blur'+i+']',
    '[main'+i+']'+main+'[front'+i+']',
    '[blur'+i+'][front'+i+']overlay=0:'+top+':shortest=1,setsar=1'+end);
  }
 });
 pieces.push(shots.map((_,i)=>'[done'+i+']').join('')+'concat=n='+shots.length+':v=1:a=0,settb=AVTB,setpts=N/('+fps+'*TB),setsar=1,ass='+ass+'[out]');
 return pieces.join(';');
}
module.exports={frames,graph};
