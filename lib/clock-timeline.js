'use strict';
const {limits}=require('../public/layers');
const {options}=require('./layers');
const {readClock,readNear}=require('./clock-digits');
const FPS=30,bytes=80*32;
const seconds=text=>Number(text[0])*60+Number(text.slice(2));

// Keep two independent timelines. A stopped clock is evidence, too.
// Never interpolate across a splice or infer digits from the transcript.
function runs(sections,side){
 const result=[];
 let at=0,previous;
 for(const {duration,samples} of sections){
  if(!samples.length||Math.abs(samples.length-duration*FPS)>1)return;
  for(let i=0;i<samples.length;i++){
   const text=samples[i][side];
   if(!text)return;
   const delta=previous===undefined?0:seconds(previous)-seconds(text);
   if(delta<0||i>0&&delta>1)return;
   const end=at+(i+1===samples.length?duration:(i+1)/FPS);
   if(previous===text)result.at(-1).end=end;
   else result.push({text,at:at+i/FPS,end});
   previous=text;
  }
  at+=duration;
 }
 if(result.length<2||result.some(r=>r.end-r.at<.06))return;
 return result;
}
function clockLayers(sections,name){
 const opponent=runs(sections,0);
 if(!opponent||opponent.length>limits.layers)return;
 const player=runs(sections,1);
 const pair=player&&player.length+opponent.length<=limits.layers;
 const display=(list,side,label,x,tint)=>list.map(({text,at,end},i)=>({
  id:'clock-'+side+'-'+i,kind:'text',editorial_reason:'game_clock',text,label,
  at,duration:end-at,enabled:true,x,y:.316,size:.57,motion:'none',tint
 }));
 const layers=display(opponent,'far','OPPONENT',.205,'FF7758');
 if(pair)layers.push(...display(player,'near',name,.74,'FEFEFE'));
 return options({layers}).layers;
}

// Once the player leaves the board, keep the protected camera crop
// above a short, clearly marked replay. Replay only the inspected board,
// never its gutter, the desktop after the result, or the source audio.
function endingReplay(clip,area,verdict,stop,timers){
 const last=clip.segments.at(-1),after=last.end-verdict;
 if(stop>=last.end||stop-verdict<1||after<2||after>8||timers.length+2>limits.layers)return;
 // Leave the result readable once, then show the final exchange at
 // half speed. Stop at the last inspected board sample (3 fps).
 const rate=.5,finish=verdict-1/3;
 const duration=Math.min(3.8,after-1.25,(finish-last.start)/rate);
 if(duration<1.6||duration<last.end-stop+.05)return;
 const seek=finish-duration*rate;
 const at=clip.segments.reduce((s,p)=>s+(p.end-p.start),0)-duration;
 const even=n=>2*Math.round(n/2);
 const crop={sourceWidth:1920,sourceHeight:1080,left:even(area.x*5),top:even(area.y*5),
  width:even((area.w+1)*5),height:even((area.h+1)*5)};
 return options({layers:[...timers,
  {id:'clock-finish',kind:'replay',editorial_reason:'replay_position',at,duration,seek,rate,
   crop,volume:0,mute:true,x:.5,y:1,size:1},
  {id:'clock-replay-label',kind:'text',editorial_reason:'replay_position',at,duration,
   text:'REPLAY 0.5x',x:.2,y:.317,size:.26,tint:'FEFEFE',motion:'none'}
 ]}).layers;
}

async function observe(clip,source,area,until,run,signal){
 if(source.media.width!==1920||source.media.height!==1080||clip.layers?.length)return;
 const x=(area.x+area.w)*5-81,top=area.y*5-45,bottom=(area.y+area.h)*5+16;
 const sections=[];
 for(const p of clip.segments){
  signal?.throwIfAborted();
  const duration=Math.min(until,p.end)-p.start;
  if(duration<=0||duration>60)return;
  const filters='fps='+FPS+',format=gray,split=2[a][b];[a]crop=80:32:'+x+':'+top+
   '[far];[b]crop=80:32:'+x+':'+bottom+'[near];[far][near]vstack=2';
  const {data}=await run(['-ss',String(p.start),'-i',source.file,'-t',String(duration),
   '-vf',filters,'-pix_fmt','gray','-an','-f','rawvideo','pipe:1'],undefined,10e6,undefined,signal);
  if(!data.length||data.length%(2*bytes))return;
  const samples=[];
  for(let k=0;k<data.length;k+=bytes*2)samples.push([
   readClock(data.subarray(k,k+bytes)),readNear(data.subarray(k+bytes,k+2*bytes))
  ]);
  sections.push({duration,samples});
 }
 const match=source.radar&&/^([a-z0-9_]{2,10})-(\d+)-\d+\.mp4$/i.exec(source.name);
 const name=match&&match[2]===String(source.radar.vod)?match[1].toUpperCase():'PLAYER';
 return clockLayers(sections,name);
}
module.exports={observe,clockLayers,endingReplay};
