// English source captions with time-coded reaction cues. Keep the setup and a complete response.
function turns(events){
 const words=events.flatMap(e=>(e.segs||[]).map(w=>({start:(e.tStartMs+(w.tOffsetMs||0))/1000,text:w.utf8.trim(),span:e.segs.length===1&&/\S\s+\S/.test(w.utf8.trim())&&e.dDurationMs>0?Math.min(6,e.dDurationMs/1000):0}))).filter(w=>w.text);
 const rows=[];
 let row;
 for(const [index,w] of words.entries()){
  const start=w.start,end=Math.min(words[index+1]?.start??start+(w.span||.5),start+(w.span||.8));
  if(/\[laughter\]/i.test(w.text)){rows.push({start,end,laugh:true});row=null;continue}
  if(/>>/.test(w.text)||row&&start>row.end+.85)row=null;
  const text=w.text.replace(/>>|\[[^\]]+\]/g,'').trim();
  if(!text)continue;
  if(!row){row={start,end,text:'',words:[]};rows.push(row)}
  row.text+=(row.text?' ':'')+text;row.end=end;
  const parts=text.split(/\s+/);
  parts.forEach((text,j)=>row.words.push({text,start:start+j*(end-start)/parts.length,end:start+(j+1)*(end-start)/parts.length}));
  if(/[.?!]$/.test(text)||row.words.length>=22)row=null;
 }
 return rows;
}
// Look past the first laugh for a second beat. Never pad into a new topic.
function exchanges(rows,duration,used){
 const out=[];
 for(const [i,mark] of rows.entries()){
  if(!mark.laugh)continue;
  const before=rows.slice(Math.max(0,i-18),i).filter(r=>r.start>=mark.start-12&&!r.laugh);
  const prompt=before.findLast(r=>/\b(?:what happened|how did|why did|where did|who did|what did you|can you explain|tell me about)\b/i.test(r.text));
  const gag=before.find(r=>/\b(?:walks? into a|what do you call|this joke|knock knock|why did the)\b/i.test(r.text));
  if(!gag&&!prompt)continue;
  const first=gag||prompt;
  const intro=before.filter(r=>r.start<=first.start&&r.start>=first.start-4.5&&/\?$/.test(r.text)).at(-1);
  const start=Math.max(0,(intro||first).start-.14);
  let stop,win=false,reply=false;
  for(const r of rows.slice(i+1)){
   if(r.end-start>180||r.start-(stop?.end??mark.start)>5.5)break;
   if(r.laugh){stop=r;continue}
   if(/\b(?:next person|next clip|sponsor|subscribe|promo code|next up|change the subject|so how does it feel)\b/i.test(r.text)||/\bnext,\s*you/i.test(r.text))break;
   if(win&&!/\b(?:won|congratulations|thank|dollars|really)\b/i.test(r.text))break;
   if(/\b(?:congratulations|you (?:just )?won|you win)\b/i.test(r.text))win=true;
   if(/\?$/.test(r.text))reply=true;
   if(reply&&stop&&/^(?:anyway|moving on|all right, so|next question)\b/i.test(r.text))break;
   stop=r;
  }
  if(!stop||(!win&&!reply)||stop.end-start<5)continue;
  const next=rows[rows.indexOf(stop)+1];
  const end=Math.min(duration,stop.end+.22,next?.start??Infinity);
  if(used(start,end))continue;
  const captions=rows.filter(r=>!r.laugh&&r.start>=start&&r.start<stop.end);
  if(captions.length<4||captions.some(c=>/\b(?:phone number|home address|discount code|sponsored)\b/i.test(c.text)))continue;
  const title=require('./situation').situation(captions,'');
  if(!title||title.strength<4)continue;
  out.push({start,end,peak:mark.start,captions,score:win?14:11,exchange:true,...title});
 }
 return out;
}
function select(events,hits,source,used=()=>false){
 const rows=turns(events),out=[...require('./punchlines').punchlines(rows,source.media.duration,source.creator,used),...exchanges(rows,source.media.duration,used)];
 const name=source.creator.replace(/\s+Live$/i,'').split(' ')[0];
 for(const mark of rows.filter(r=>r.laugh)){
  const peak=mark.start;
  const before=rows.filter(r=>r.start<peak&&r.start>peak-14&&!r.laugh);
  const recent=before.filter(r=>r.end>peak-6);
  if(!recent.length||before.length<2)continue;
  const setup=before.findLast(r=>r.text.endsWith('?')&&r.start<peak-4&&r.text.length>12);
  const roast=recent.some(r=>/\b(?:you (?:look|sound) like|you['’]re a (?:bad|terrible|horrible)|you (?:can't|cannot) even|built like)\b/i.test(r.text));
  const gag=before.find(r=>/\b(?:what do you call|walks into a|why (?:do|did)|this joke|now to the story)\b/i.test(r.text));
  const audio=Math.max(0,...hits.filter(h=>Math.abs(h.time-peak)<3.5).map(h=>h.score));
  const reply=rows.filter(r=>!r.laugh&&r.start>=peak&&r.start<peak+4);
  const response=[];
  for(const r of reply){
   if(r.end>peak+6.6||response.length&&/^[A-Z][a-z]+, /.test(r.text))break;
   response.push(r);
  }
  // An immediate repeated challenge belongs to the comeback.
  const follow=rows.filter(r=>!r.laugh&&r.start>=(response.at(-1)?.end??Infinity)&&r.start<peak+7);
  if(follow.length>=2&&follow[0].text.length>=12&&follow[1].text.startsWith(follow[0].text.slice(0,-1))&&follow[1].end<peak+9)response.push(...follow.slice(0,2));
  const answer=rows.find(r=>!r.laugh&&r.start>=(response.at(-1)?.end??peak)&&!response.includes(r));
  if(answer&&answer.start<peak+7&&answer.end<peak+12&&/^(?:nah|no,|i'll|i would|i don’t|i don't|yes,|of course|actually)/i.test(answer.text)
    &&before.some(r=>/\?|\bsign it\b/i.test(r.text)))response.push(answer);
  const comeback=rows.find(r=>!r.laugh&&r.start>=(response.at(-1)?.end??Infinity));
  if(comeback&&comeback.start-response.at(-1).end<1.5&&comeback.end<peak+11&&/^(?:no,|wait|what[?!])/i.test(comeback.text))response.push(comeback);
  if(!roast&&!gag&&!setup&&audio<.32)continue;
  const address=roast&&before.findLast(r=>r.words.length<=3&&/^[A-Z][a-z]+( [A-Z][a-z]+)?[.!]$/.test(r.text));
  const first=gag||setup||address||(audio>=.4&&before[0].start>=peak-8&&before[0])||before.find(r=>r.start>=peak-8&&r.text.length>=8);
  if(!first||peak-first.start<3)continue;
  const start=Math.max(0,first.start-.13);
  const next=rows.find(r=>!r.laugh&&r.start>=peak&&!response.includes(r));
  const end=Math.min(source.media.duration,Math.max(peak+2.35,response.at(-1)?.end+.27||0),(next?.start??Infinity)+.1);
  if(end-start<8||end-peak<1.6||used(start,end))continue;
  const captions=rows.filter(r=>!r.laugh&&r.start>=first.start&&r.start<end-.11);
  const speech=captions.map(r=>r.text).join(' ');
  if(/\b(?:sponsor|subscribe|discount|promo code|next person|next clip|phone number|home address)\b/i.test(speech))continue;
  const score=10*roast+5*!!gag+3*!!setup+audio*6+2*!!response.length+Math.min(3,new Set(speech.toLowerCase().split(' ')).size/10);
  let hook,hookAccent;
  if(roast&&setup){hook=name+' asked the wrong question';hookAccent='wrong question'}
  else if(roast){hook='Nobody was safe from this roast';hookAccent='roast'}
  else if(gag&&/\bstory\b/i.test(gag.text)){hook='He tried to read the news';hookAccent='news'}
  else if(gag){hook='He barely started the joke';hookAccent='joke'}
  else if(setup){hook=setup.text.length<41?setup.text:name+' had one question';hookAccent=setup.text.length<41?'':'one question'}
  else{hook=name+' tried not to laugh';hookAccent='laugh'}
  const clean=captions.map(c=>({...c,words:c.words.map(w=>({...w}))}));
  const last=clean.at(-1);
  if(last&&/\b(?:a|an|the|of|to|but|and)$/i.test(last.text)&&peak-last.end>2){
   const verb=last.words.findIndex(w=>/^(?:was|is|are|has|were)$/i.test(w.text));
   if(verb>0){last.words=last.words.slice(0,verb);last.end=last.words.at(-1).end;last.text=last.words.map(w=>w.text).join(' ')}
  }
  out.push({start,end,peak,score,captions:clean,hook,hookAccent});
 }
 return out.sort((a,b)=>b.score-a.score);
}
// Detect a recurring yellow/green subtitle band in the lower edge of a landscape recording.
// Detect a repeated band of light glyphs with dark outlines in the lower centre.
// White lettering with a dark outline recurring near the top of a split screen.
function occupiedHeader(data){
 const size=320*180*3,n=Math.floor(data.length/size);
 if(n<4)return false;
 const counts=new Uint16Array(42);
 for(let f=0;f<n;f++)for(let y=7;y<42;y++){
  let edges=0;
  for(let x=14;x<306;x++){
   const k=f*size+(y*320+x)*3;
   if(data[k]>158&&data[k+1]>158&&data[k+2]>158&&
      (data[k-3]<85||data[k-6]<75)&&(data[k+3]<85||data[k+6]<75))edges++;
  }
  if(edges>=7&&++counts[y]>=Math.max(4,n*.65))return true;
 }
 return false;
}
function outlinedFooter(data){
 const size=320*180*3,n=Math.floor(data.length/size),rows=[];
 for(let frame=0;frame<n;frame++){
  for(let y=155;y<177;y++){
   let edges=0;
   for(let x=112;x<208;x++){
    const i=frame*size+(y*320+x)*3;
    if(data[i]>152&&data[i+1]>152&&(data[i-3]<90||data[i+3]<90||data[i-6]<75||data[i+6]<75))edges++;
   }
   if(edges>=6){rows.push(y);break}
  }
 }
 if(rows.length<Math.max(3,n*.15))return 0;
 return (184-rows.sort((a,b)=>a-b)[Math.floor(rows.length*.1)])/180;
}
function coloredFooter(data){
 const size=320*180*3,n=Math.floor(data.length/size);
 const rows=[];
 for(let frame=0;frame<n;frame++){
  for(let y=150;y<179;y++){
   let count=0;
   for(let x=45;x<275;x++){
    const i=frame*size+(y*320+x)*3;
    const r=data[i],g=data[i+1],b=data[i+2];
    if((g>150&&g-Math.min(r,b)>90)||(r>130&&b>115&&Math.min(r,b)-g>65))count++;
   }
   if(count>12){rows.push(y);break}
  }
 }
 // Ignore occasional full-screen flashes and name graphics above the text band.
 const minimum=Math.max(3,Math.round(n*.25));
 const band=rows.filter(y=>y>150).sort((a,b)=>a-b);
 for(const y of band){
  if(band.filter(other=>other>=y&&other<=y+4).length>=minimum)return (184-y)/180;
 }
 return 0;
}
// Isolated facecams over a vertical player can overlap the player's footer.
function edgeCamera(host,data,ratio){
 const stride=320*180*3,n=Math.floor(data.length/stride);
 if(host.y+host.h<.87||n<3||host.w<.31)return host;
 for(let y=151;y<174;y++){
  let frames=0;
  for(let f=0;f<n;f++){
   let whites=0;
   for(let x=112;x<208;x++){
    const p=f*stride+(320*y+x)*3;
    if(Math.min(data[p],data[p+1],data[p+2])>184)whites++;
   }
   if(whites>=12)frames++;
  }
  if(frames<n*.7)continue;
  const w=Math.min(host.w,.302),h=w*ratio*768/1080;
  const x=host.x<.1?host.x:host.x+host.w-w;
  return {...host,x,w,h,y:Math.max(0,Math.min(host.y+host.h/2-h/2,(y-2)/180-h))};
 }
 return host;
}
// Suppress transient switches to a bystander when tracking returns to the speaker.
function stableTrack(points){
 const filtered=points.slice();
 for(let i=1;i<points.length-1;i++){
  const prev=filtered[i-1];
  if(Math.abs(points[i]-prev)<.14)continue;
  const back=points.slice(i+1,i+4).findIndex(p=>Math.abs(p-prev)<.075);
  if(back>=0){filtered.fill(prev,i,i+back+1);i+=back}
 }
 const cuts=[];
 filtered.forEach((v,i)=>{if(i&&Math.abs(v-filtered[i-1])>.12)cuts.push(i)});
 return {points:filtered,cuts,interval:.2};
}
async function compose(s,c,signal){
 const preset=require('./short-presets').presetSettings('viral-streamer'),framing=require('../public/framing');
 const {framingFor,screenLayout}=require('./short-video');
 const screen=screenLayout(c,s.media);
 const clipBase={...preset,...c,layout:"viral",preset:'viral-streamer',safeZone:"tiktok",id:require('node:crypto').randomUUID(),revision:1,sourceId:s.id,creator:s.creator,source:s.name,...require('./short-captions').claughCaptions,titleY:require('./short-captions').tiktokTitleY};
 signal?.throwIfAborted();
 if(screen)return {...clipBase,...screen};
 const ratio=s.media.width*(s.media.sar||1)/s.media.height;
 const faces=require('./faces'),wideDialogue=c.dialogueContrast&&ratio>1.45;
 const prepared=faces.available()?await faces.sceneFrames(s.file,s.media,c.start,c.end-c.start,signal,wideDialogue):null;
 const samples=await faces.track(s.file,s.media,c.start,c.end,signal,true,5,false,prepared)||[];
 // Release the raw face frames before any further tracking or export.
 const frames=prepared?.frames;
 if(prepared)prepared.data=null;
 async function scenePixels(seconds=c.end-c.start){
  const fps=wideDialogue?2:1;
  if(frames)return frames.subarray(0,Math.ceil(seconds*fps)*320*180*3);
  const {data}=await require('./media').run(['-threads','2','-ss',String(c.start),'-i',s.file,'-t',String(seconds),'-vf','fps='+fps+',scale=320:180','-an','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],undefined,undefined,undefined,signal);
  return data;
 }
 let clip=clipBase;
 // Keep both speakers and their reaction together for dialogue across a wide frame.
 if(wideDialogue){
  const data=await scenePixels();
  const footer=coloredFooter(data);
  const trimFooter=Math.min(.18,c.reviewVersion===4?outlinedFooter(data):footer>0?footer+.012:0);
  const xs=samples.flatMap(f=>f.faces.filter(face=>face.h>.06).map(face=>face.x));
  const pad=.14,left=Math.max(0,Math.min(.19,...xs.map(x=>x-pad))),right=Math.min(1,Math.max(.81,...xs.map(x=>x+pad)));
  const wide={...clip,layout:'blur',inputMedia:s.media,shared:c.interest?{x:0,w:1}:{x:left,w:right-left},trimFooter:c.interest&&!c.selection5?.audience?.resolved?0:trimFooter,titlePlacement:'overlay',captionBottom:/\bscreenshot\b/i.test(c.captions?.slice(0,3).map(x=>x.text).join(' '))?520:0};
  if(c.reviewVersion===4&&occupiedHeader(data)){
   const edge=require('./short-captions').imageEdge(wide);
   if(edge>430)wide.titleY=edge-104;
  }
  return wide;
 }
 const groups=samples.filter(f=>f.faces.length>=6).length/samples.length;
 const host=framing.detect(samples,ratio);
 if(groups>.72&&ratio>1.3){
  const faces=samples.flatMap(f=>f.faces).filter(f=>f.h>=.055);
  const left=faces.filter(f=>f.x<.5),right=faces.filter(f=>f.x>.5);
  const mean=(fs,k)=>fs.reduce((a,f)=>a+f[k],0)/fs.length;
  if(left.length&&right.length){
  const foreground=right.filter(f=>f.h>=.12);
  const focus=foreground.length>=samples.length*.2?foreground:right;
  const h=.56,w=h*1080/768/ratio;
  const x=Math.min(1-w,Math.max(0,mean(focus,'x')-w/2));
  clip={...clip,layout:'camera',camera:{x,y:Math.max(0,Math.min(1-h,mean(focus,'y')-h*.48)),w,h},gameZoom:1.25,gameFocus:.36,gameY:.76,titleY:768};
  }
 }else if(host&&host.y>.35){
  const data=await scenePixels(Math.min(10,c.end-c.start));
  clip={...clip,layout:'camera',camera:edgeCamera(host,data,ratio),gameFocus:.5,gameZoom:1.57,gameY:.52,titleY:768};
 }else{
  let last=samples.flatMap(f=>f.faces).find(f=>f.h>=.12)?.x??.5,points=[],cuts=[];
  for(const [j,f] of samples.entries()){
  if(f.faces.length>2&&samples[j-1]?.faces.length<2)last=.5;
  const priority=face=>face.h+.4*face.score-.3*Math.abs(face.x-.5)-.8*Math.abs(face.x-last);
  const best=f.faces.filter(face=>face.h>=.11&&face.y>.15).sort((a,b)=>priority(b)-priority(a))[0];
  let x=best?.x??(f.faces.length===0 ? .5 : last);
  if(Math.abs(x-last)>.12||Math.abs(x-(points.at(-1)??x))>.12)cuts.push(j);
  else if(Math.abs(x-last)<.035)x=last;
  else x=x*.75+last*.25;
  points.push(last=Math.max(.16,Math.min(.84,x)));
  }
  const data=await scenePixels();
  clip={...clip,trimFooter:coloredFooter(data),layout:'track',tracking:stableTrack(points),...(cuts.length>=4&&c.kind==='Woordgrap'?{titlePlacement:'stage',titleY:348}:{titlePlacement:'overlay'})};
 }
 if(clip.layout==='viral')Object.assign(clip,await framingFor(s.file,s.media,clip,signal));
 return clip;
}
async function scan(source,signal,progress=()=>{},marks=null){
 const media=require('./media'),hits=[];
 for(let pos=0;pos<source.media.duration;pos+=240){
  signal?.throwIfAborted();
  if(marks&&!marks.some(t=>t>=pos-4&&t<pos+244))continue;
  progress(pos/source.media.duration);
  const {data}=await media.run(['-threads','2','-ss',String(pos),'-i',source.file,'-t','240','-vn','-ac','1','-ar','16000','-f','f32le','pipe:1'],undefined,undefined,undefined,signal);
  const found=await require('./laughter').scan(media.audioFeatures(data).samples,signal);
  if(!found)break;
  hits.push(...found.map(h=>({...h,time:h.time+pos})));
 }
 return hits;
}
function validatedMarkers(events,duration){
 if(!Array.isArray(events))return null;
 let count=0;
 const marks=[];
 for(const e of events){
  if(!e?.segs)continue;
  if(!Array.isArray(e.segs)||!Number.isFinite(e.tStartMs)||e.tStartMs<0)return null;
  for(const w of e.segs){
   if(++count>80000||typeof w?.utf8!=='string'||w.utf8.length>500||!Number.isFinite(w.tOffsetMs??0))return null;
   const time=(e.tStartMs+(w.tOffsetMs||0))/1000;
   if(time<0||time>duration+3)return null;
   if(/\[laughter\]/i.test(w.utf8))marks.push(time);
   if(marks.length>800)return null;
  }
 }
 return marks;
}
function markers(events,duration){
 return validatedMarkers(events,duration)??[];
}
// Match imported edits too, even when their local timeline starts at zero.
function opening(captions){
 const words=(captions||[]).slice(0,20).map(c=>c.text).join(' ').toLowerCase().match(/[a-z0-9]+/g)||[];
 return words.length>=10?words.slice(0,10).join(' '):'';
}
// On a bright stage, keep a prop next to a single presenter inside the crop.
function stageCenter(data,base,face){
 let left=160,right=0,run=0;
 for(let x=0;x<160;x++){
  let dark=0;
  for(let y=18;y<59;y++)if(data[base+y*160+x]<149)dark++;
  run=dark>=7?run+1:0;
  if(run>=8){left=Math.min(x-run+1,left);right=x}
 }
 if(left<6||right>154||right-left<16||right-left>62||face*160<left||face*160>right)return face;
 const center=(left+right)/320;
 return Math.max(face-.102,Math.min(face+.102,center));
}
async function includeProp(source,clip,tracking,signal){
 if(tracking.interval!==.2||clip.end-clip.start>30)return tracking;
 const {data}=await require('./media').run(['-threads','2','-ss',String(clip.start),'-i',source.file,'-t',String(clip.end-clip.start),'-vf','fps=5,scale=160:90','-an','-pix_fmt','gray','-f','rawvideo','pipe:1'],undefined,undefined,undefined,signal);
 const points=tracking.points.map((face,i)=>stageCenter(data,i*160*90,face));
 return {...tracking,points:points.map((x,i)=>Math.abs(x-points[i-1])<.009&&Math.abs(x-points[i+1])<.009?(x+points[i-1]+points[i+1])/3:x)};
}
module.exports={occupiedHeader,outlinedFooter,validatedMarkers,edgeCamera,stableTrack,stageCenter,includeProp,opening,scan,markers,select,turns,compose,coloredFooter};
