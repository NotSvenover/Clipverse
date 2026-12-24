'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {execFile}=require('node:child_process');
const media=require('./media');

function cluster(clips,vod,count){
 const list=[];
 for(const c of clips.filter(c=>!/(?:address|doxx?|phone number|leak(?:ed|ing)?|private info)/i.test(c.title)&&c.video_id===vod.id&&Number.isFinite(c.vod_offset)&&c.vod_offset>=0&&c.duration>0).sort((a,b)=>b.view_count-a.view_count)){
  const nearby=list.find(x=>Math.abs(x.offset-c.vod_offset)<100);
  if(nearby){
   if(Math.min(nearby.offset+nearby.duration,c.vod_offset+c.duration)>Math.max(nearby.offset,c.vod_offset))nearby.votes++;
   continue;
  }
  list.push({offset:c.vod_offset,duration:Math.min(c.duration,60),views:c.view_count,votes:1,title:c.title,ref:c.url});
 }
 const weight=x=>Math.log1p(x.views)+Math.min(3,x.votes-1)*.5;
 list.sort((a,b)=>weight(b)-weight(a));
 if(count!=='auto')return list.slice(0,count);
 if(!list.length)return [];
 // Use the broadcaster's own view distribution. Multiple independently
 // clipped reactions can also qualify when raw views are lower.
 const median=list[Math.floor(list.length/2)].views;
 const floor=Math.max(1,median,list[0].views*.12);
 return list.filter(p=>p.views>=floor||p.votes>=2).slice(0,10);
}
function heading(t,host){
 const title=String(t||'').replace(/https?:\S+|#\S+|@\S+/gi,'').replace(/[<>{}\\]/g,'').trim().replace(/\s+/g,' ');
 if(title.length>=9&&title.length<=58&&title.split(' ').length>=2&&!/(.)\1{4}|follow me|subscribe|discord|\.com/i.test(title))return title;
 return '';
}
async function scan(name,used,count,signal,latestOnly=false){
 const credentials=await require('./twitch-access').access().get();
 async function helix(resource,params){
  const res=await fetch('https://api.twitch.tv/helix/'+resource+'?'+new URLSearchParams(params),{
   signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),
   headers:{'Client-Id':credentials.clientId,Authorization:'Bearer '+credentials.token}});
  if(!res.ok)throw Error('Twitch '+res.status);
  return (await res.json()).data;
 }
 const [user]=await helix('users',{login:name});
 if(!user)throw Error('Onbekend kanaal');
 for(const vod of await helix('videos',{user_id:user.id,type:'archive',first:8})){
  if(latestOnly&&used.has(vod.id))break;
  if(used.has(vod.id)||!/^\d+$/.test(vod.id)||vod.viewable!=='public')continue;
  const seconds=[...vod.duration.matchAll(/(\d+)([hms])/g)].reduce((a,[,n,u])=>a+n*({h:3600,m:60,s:1}[u]),0);
  if(!seconds)continue;
  const clips=await helix('clips',{broadcaster_id:user.id,started_at:vod.created_at,
   ended_at:new Date(Date.parse(vod.created_at)+seconds*1000).toISOString(),first:100});
  const picks=cluster(clips,vod,count);
  if(picks.length)return {host:user.display_name,id:vod.id,date:vod.created_at,picks};
 }
 throw Error('Geen nieuwe opname met kijkersclips');
}
function segments(text,url){
 if(!text.startsWith('#EXTM3U')||/#EXT-X-(?:KEY|BYTERANGE|DISCONTINUITY)/.test(text))throw Error('Niet ondersteund');
 const parts=[];let at=0,seconds,init;
 function safe(s){
  const u=new URL(s,url);
  if(u.protocol!=='https:'||u.origin!==new URL(url).origin||u.username||u.password||!/\.(ts|mp4)$/i.test(u.pathname))throw Error('Ongeldig videofragment');
  return u.href;
 }
 for(const line of text.split(/\r?\n/)){
  if(line.startsWith('#EXT-X-MAP:'))init=safe(line.match(/URI="([^"]+)"/)?.[1]);
  if(line.startsWith('#EXTINF:'))seconds=parseFloat(line.slice(8));
  if(!line||line.startsWith('#'))continue;
  if(!(seconds>0&&seconds<=30))throw Error('Ongeldige tijdcode');
  parts.push({url:safe(line),at,end:at+seconds});at+=seconds;seconds=0;
 }
 return {parts,init};
}
async function grab(url,signal){
 const r=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),redirect:'error'});
 if(!r.ok||Number(r.headers.get('content-length'))>25e6)throw Error('Fragment niet beschikbaar');
 return r;
}
async function windowFile(playlist,t,end,file,signal){
 const items=playlist.parts.filter(p=>p.end>t&&p.at<end);
 if(!items.length||items.length>50)throw Error('Tijdvak ontbreekt');
 const temp=file+'.part';
 const handle=await fs.promises.open(temp,'wx');
 let total=0;
 try{
  try{
   for(const link of [playlist.init,...items.map(p=>p.url)].filter(Boolean)){
    const r=await grab(link,signal);
    for await(const buf of r.body){
     if((total+=buf.length)>150e6)throw Error('Fragment te groot');
     await handle.writeFile(buf);
    }
   }
  }finally{await handle.close()}
  await require('node:util').promisify(execFile)(media.ffmpeg,['-hide_banner','-loglevel','error','-nostdin','-protocol_whitelist','file','-f',playlist.init?'mov':'mpegts','-i',temp,'-map','0:v:0','-map','0:a:0','-c','copy',file],{windowsHide:true,timeout:30000,signal});
  return items[0].at;
 }finally{await fs.promises.rm(temp,{force:true})}
}
async function collect(vod,DATA,signal,accept){
 const url='https://www.twitch.tv/videos/'+vod.id;
 const {raw}=await require('./ingest').inspect(url,signal);
 const stream=['720p60','720p','480p','Source'].map(id=>raw.formats.find(x=>x.format_id===id)).find(Boolean);
 if(!stream?.url?.startsWith('https://'))throw Error('Opname niet beschikbaar');
 const playlist=segments(await (await grab(stream.url,signal)).text(),stream.url);
 for(const pick of vod.picks){
  signal.throwIfAborted();
  const t=Math.max(0,Math.floor(pick.offset)-16),start=pick.offset-t;
  const id=crypto.randomUUID(),file=path.join(DATA,'uploads',id+'.mp4');
  const source={id,file,name:vod.host+'-'+vod.id+'-'+t+'.mp4',creator:vod.host,platform:'Twitch',attributionUrl:url,
   created:new Date().toISOString(),radar:{...pick,start,end:start+pick.duration,vod:vod.id,date:vod.date}};
  try{
   const actual=await windowFile(playlist,t,pick.offset+pick.duration+12,file,signal);
   source.radar.start=pick.offset-actual;
   source.radar.end=source.radar.start+pick.duration;
   source.media=await media.probe(file,signal);
   if(source.media.duration<source.radar.end-1)throw Error('Incomplete');
   const hash=crypto.createHash('sha256');
   for await(const buf of fs.createReadStream(file))hash.update(buf);
   source.sha256=hash.digest('hex');
  }catch{await fs.promises.rm(file,{force:true});continue}
  try{await accept(source)}catch(e){if(!source.committed)await fs.promises.rm(file,{force:true});throw e}
 }
}
function rank(picks,anchor,offset,bias=[0,0]){
 if(!anchor)return picks;
 return picks.flatMap(p=>{
  const peak=p.peak+offset,start=p.start+offset,end=p.end+offset;
  if(peak<anchor.start||peak>anchor.end||peak-start<2||end-peak<2)return [];
  const overlap=(Math.min(end,anchor.end)-Math.max(start,anchor.start))/(end-start);
  const base=Math.round(.7*p.score+15*overlap+10*Number(!!p.components.responseSignal)+5*Math.min(1,anchor.votes/3));
  const adjustment=bias[Number(!!p.components.responseSignal)];
  const score=Math.min(100,Math.max(0,base+adjustment));
  return [{...p,score,adjustment,explanation:p.explanation+' Twitch: '+anchor.views+' views, '+anchor.votes+' overlappende clip(s).'}];
 }).sort((a,b)=>b.score-a.score);
}
function summary(a){
 const stages=[
  [a.signals,'geen duidelijke piek'],[a.cuts,'geen passende knip met aanloop en afloop'],
  [a.clear,'uitgesloten fragment of onscherp beeld'],[a.stories,'onvoldoende actie of onaf verhaal'],
  [a.proposals,'score te laag'],[a.gameplay+a.reactions,'onvoldoende gameplay of reactie'],
  [a.matched,'piek buiten kijkersclip']
 ];
 const reason=stages.find(([n])=>!n)?.[1];
 return [a.seconds+' s getest',a.signals+' pieksignalen',a.cuts+' knippen',a.clear+' na beeld- en inhoudscontrole',
  a.stories+' na verhaalcontrole',a.proposals+' voorstellen',a.gameplay+' gameplay',a.reactions+' reacties',a.matched+' binnen tijdvak',reason].filter(Boolean).join(' · ');
}
function review(c){
 return !(c.layout==='track'||c.layout==='camera'&&c.camera)||c.warnings.some(w=>/zonder duidelijke afloop|cameraranden|zwart vlak|dubbele tekst|watermerk|platformtekst|clipgrens|stilstaand beeld|zwarte beelden|aaneengesloten stilte/i.test(w));
}
// Adjust only comparable moments after several independently rated exports.
function preference(history){
 const groups=[[],[]];
 for(const c of history){
  if(!c.radar||c.trashedAt||!c.export)continue;
  const r=c.results;
  const v=r?.views>=100?(r.completion-50)/12+Math.min(1,20*r.comments/r.views):
   c.review==='approved'?2:c.review==='rejected'?-2:null;
  if(v!=null)groups[Number(!!c.components?.responseSignal)].push(v);
 }
 return groups.map(g=>g.length<3?0:Math.round(Math.max(-4,Math.min(4,g.reduce((a,b)=>a+b,0)/g.length))));
}
function focus(camera,ratio,zoom){
 const w=Math.min(1,1080/848/ratio)/zoom;
 if(!camera||w>=.99)return .5;
 const left=camera.x+camera.w/2<.5;
 const edge=left?camera.x+camera.w:1-camera.x;
 const shift=Math.min(.70,Math.max(.5,(edge+.015)/(1-w)));
 return left?shift:1-shift;
}
// An incomplete long cue cannot lend its final words to the opening.
function opening(captions,start,end){
 const stop=Math.min(end,start+3);
 return captions.flatMap(c=>{
  if(c.end<=start||c.start>=stop)return [];
  if(c.start>=start&&c.end<=stop)return [c];
  const words=c.words?.filter(w=>w.start>=start&&w.end<=stop);
  return words?.length?[{...c,start:words[0].start,end:words.at(-1).end,text:words.map(w=>w.text).join(' ')}]:[];
 });
}
function headline(captions,start,end,viewer,host){
 const first=opening(captions,start,end);
 const text=first.map(c=>c.text).join(' ').replace(/\s+/g,' ').trim();
 const context=heading(viewer,host);
 if(/\bwhy (?:are )?(?:you guys|they|you|everyone) laughing\b/i.test(text))return 'Why are they laughing?';
 if(/\bdid that count\b/i.test(text))return 'Did that count?';
 if(/\b(?:hit|on|off|check|see on) the scale\b/i.test(text))return 'Time to weigh in';
 if(/\b(?:looking|look|watch)\b/i.test(text)&&/\b(?:car accident|car crash|traffic)\b/i.test(context))return 'Watch the road';
 // A short question can borrow its subject from the source, never its outcome.
 if(/\bis (?:it|this|that) (?:any )?good\b/i.test(text)){
  const topic=context.match(/\b(ai|game|update|movie|song|skin|controller|map|build|car|mic)\b/i)?.[1];
  if(topic)return 'Is the '+(topic.toLowerCase()==='ai'?'AI':topic.toLowerCase())+' any good?';
 }
 if(/\bthere['’]s a (?:new )?setting\b/i.test(text))return 'That one setting';
 if(/\b(?:leak|address|doxx?|phone number)\b/i.test(text))return '';
 const name=text.match(/\bwho(?:['’]s| is)(?: (?:the|tf|hell|fuck))* ([A-Z][a-z]{2,14})\b/i);
 if(name&&/^[A-Z]/.test(name[1]))return 'Who’s '+name[1]+'?';
 if(/\blet me lock in\b/i.test(text)&&/\bchess\b/i.test(context))return 'Just let him play chess';
 const proposal=fromSpeech(first,start,end,host);
 if(proposal&&proposal.length<=36&&proposal.split(/\s+/).length<=7&&
    !/^(?:okay|dude|like|and|but|so|uh|um)\b|#|https:|\.mp4/i.test(proposal))return proposal;
 if(!captions.length&&/^1\s*v(?:s)?\s*[2-6]$/i.test(String(viewer||'').trim())&&host)
  return host+' in a 1v'+viewer.trim().at(-1);
 return '';
}
function fromSpeech(captions,start,end,host=''){
 const text=captions.filter(c=>c.start<end&&c.end>start).map(c=>c.text).join(' ').replace(/\s+/g,' ');
 const setup=text.match(/(?:^|[.!?]\s+)((?:she|he|they|I) (?:thinks?|thought|expects?|expected|assumes?|assumed|believes?|believed) [^.!?,]{4,29})[.!?,]/i);
 if(setup&&!/fuck|shit|https|\b(\w+)\s+\1\b/i.test(setup[1]))return setup[1][0].toUpperCase()+setup[1].slice(1)+'…';
 const kills=text.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|\d{1,2}) (kills?|eliminations?|headshots?|goals?)\b/i);
 if(kills){
  const n=Number(kills[1])||'zero one two three four five six seven eight nine ten'.split(' ').indexOf(kills[1].toLowerCase());
  const context=/\bmatch point\b/i.test(text)?' on match point':/\bovertime\b/i.test(text)?' in overtime':'';
  if(context)return n+' '+kills[2].toLowerCase()+context;
 }
 const rating=text.match(/\b(?:the |these |those )([a-z]{3,15})[,.: ]+(\d(?:\.\d)?)\b/i);
 if(rating&&/\bratings?\b/i.test(text)&&Number(rating[2])<=10)
  return 'How would you rate the '+rating[1].toLowerCase()+'?';
 const placement=text.match(/\btop (two|three|five|ten|[1-9]\d?)\b/i);
 if(placement&&/\b(?:team|squad|kills?|fight)\b/i.test(text))return 'Can they make top '+placement[1].toLowerCase()+'?';
 const clues=/\b(?:clutch|match point|overtime|win|won|boss|ace|kills?|goal|lost|loses|save|fails?|missed|knocked|broke|rage|scared|screams?|guessed|guesses|reacts|finds out|bet|beats|finally|first time|scale|challenge|round|damage|seconds?|survives?|record|caught|crashes|pulls off|almost|last|only|never|how did|no way)\b/i;
 const candidates=text.split(/(?<=[?!.])\s+/).filter(t=>t.length>=10&&t.length<=48&&clues.test(t)&&
  !/^(?:like |so |and |but |uh )|\.{2}|(.)\1{4}|fuck|shit/i.test(t)&&new Set(t.toLowerCase().split(' ')).size>=3);
 const score=t=>Number(/\d/.test(t))*3+Number(/\?|!/.test(t))*2+Number(t.toLowerCase().includes(host.toLowerCase()))*2-Math.abs(t.length-25)/15;
 const chosen=candidates.sort((a,b)=>score(b)-score(a))[0];
 if(!chosen){
  const question=text.split(/(?<=[?!.])\s+/).find(t=>/^(?:why did|how (?:did|is|can)|what just happened|did (?:he|she|you)|are you serious|who (?:just|did))\b.{2,32}\?$/i.test(t));
  if(question)return question;
  const quote=text.split(/(?<=[?!.])\s+/).filter(t=>t.length>=12&&t.length<=40&&/[?!]$/.test(t)&&
   /\b(?:really|actually|crazy|believe|insane|impossible|happened|serious|ever|what|where|why|wait|stop|look|watch|help|please|behind|run|died|dead|out|got|hit|killed|right now)\b/i.test(t)&&
   !/fuck|shit|\.\.|(.)\1{3}/i.test(t)&&new Set(t.toLowerCase().split(' ')).size>=4);
  const complete=captions.find(c=>c.start>=start&&c.end<=end&&c.quality!==null&&!(c.quality<.8)&&
   /^(?:I thought|I almost|I just|I can’t believe|I can't believe|You just|He just|She just|We just|That was)\b.{6,32}[.!?]$/i.test(c.text.trim())&&
   !/fuck|shit|\b(\w+)\s+\1\b|\.\./i.test(c.text));
  const prediction=text.match(/\bI knew (?:that )?(?:the )?([A-Z][a-z]+(?: [A-Z][a-z]+)?) (?:were|was) going to (blow it|win|lose|miss)\b/);
  if(prediction)return 'I knew '+(/s$/.test(prediction[1])?'the ':'')+prediction[1]+' would '+prediction[2];
  const direct=text.split(/(?<=[.!?])\s+/).find(line=>line.length>=15&&line.length<=40&&/[?!]$/.test(line)&&
   !/fuck|shit|https|\.\.|(.)\1{3}/i.test(line)&&new Set(line.toLowerCase().split(' ')).size>=4);
  return quote[0]||complete?.text.trim().replace(/\.$/,'')||direct||'';
 }
 const line=chosen.replace(/\.$/,'');
 return line[0].toUpperCase()+line.slice(1);
}
module.exports={opening,summary,segments,headline,preference,focus,scan,collect,cluster,rank,heading,review};
