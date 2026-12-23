// Public, silent references for local review. Never send titles, speech,
// channel names, tokens or local paths to the search provider.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.join(__dirname,'..','data','reaction-cache');
const themes={
 vanish:['confused-travolta',/empty room|pointing|looking around|holding a jacket/i],
 limp:['usual-suspects-walk',/legs walking|limp|walking down a sidewalk/i],
 cookie:['gingerbread-man-shrek',/monster|gumdrop|buttons/i],
 bluff:['press-x-to-doubt',/doubt/i],
 awkward:['dog-side-eye',/brown dog|dog looking/i],
 shock:['shocked-cat',/wide|shocked|surprised|mouth open/i]
};
function references(html,theme){
 const rule=themes[theme];if(!rule)return [];
 const rows=[];
 for(const a of html.split('href="/view/').slice(1,45)){
  const slug=a.split('"')[0];
  const img=a.split('</a>')[0].match(/<img src="https:\/\/media\d*\.tenor\.com\/[^"]+"[^>]*alt="([^"]+)"/i);
  if(!img||!/^[-a-z0-9_%]{1,190}$/i.test(slug))continue;
  const alt=img[1];
  if(!rule[1].test(alt)||/nsfw|gore|blood|naked|weapon|nudity|sexual/i.test(alt))continue;
  const score=(/monster|empty room|legs walking/i.test(alt)?4:0)+(/pointing|sidewalk/i.test(alt)?2:0);
  rows.push({page:'https://tenor.com/view/'+slug,alt,score});
 }
 return rows.sort((a,b)=>b.score-a.score);
}
async function request(url,limit,signal,gif=false){
 const res=await fetch(url,{signal,redirect:'error',headers:{'User-Agent':'Clipverse/4.0 (local video editor)'}});
 if(!res.ok||Number(res.headers.get('content-length'))>limit||!res.headers.get('content-type')?.startsWith(gif?'image/gif':'text/html')){
  await res.body?.cancel();throw Error('Geen bruikbaar zoekresultaat');
 }
 let size=0;const chunks=[];
 for await(const part of res.body){
  size+=part.length;if(size>limit)throw Error('Fragment te groot');
  chunks.push(part);
 }
 const data=Buffer.concat(chunks);
 if(gif&&!/^GIF8[79]a/.test(data.toString('ascii',0,6)))throw Error('Onbekend formaat');
 return gif?data:data.toString();
}
function resolve(id){
 if(!/^tenor:[a-f0-9]{32}$/.test(id))return;
 const file=path.join(root,id.slice(6)+'.mp4');
 if(fs.existsSync(file))return file;
}
function gifURL(html){
 return html.match(/property="og:image"\s+content="(https:\/\/media\d?\.tenor\.com\/m\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9%._-]+\.gif)"/)?.[1];
}
async function search(theme,signal,skip=[]){
 if(!Object.hasOwn(themes,theme))return;
 const media=require('./media');
 fs.mkdirSync(root,{recursive:true});
 const query=themes[theme][0],stop=AbortSignal.any([signal,AbortSignal.timeout(24000)]);
 const html=await request('https://tenor.com/search/'+query+'-gifs',2000000,stop);
 for(const row of references(html,theme).slice(0,4)){
  const key=crypto.createHash('sha256').update(row.page).digest('hex').slice(0,32);
  const id='tenor:'+key;
  if(skip.includes(id))continue;
  const base=path.join(root,key),tmp=base+'-'+crypto.randomUUID();
  try{
   if(resolve(id))return {...JSON.parse(fs.readFileSync(base+'.json','utf8')),id};
   const url=gifURL(await request(row.page,2000000,stop));if(!url)continue;
   const data=await request(url,9000000,stop,true);
   const w=data.readUInt16LE(6),h=data.readUInt16LE(8);
   if(w<240||h<125||w*h>1600000||w/h<.85||w/h>2.45)continue;
   fs.writeFileSync(tmp+'.gif',data);
   await media.run(['-v','error','-threads','2','-f','gif','-i',tmp+'.gif','-an','-t','3.5','-vf','fps=24,scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1','-c:v','libx264','-threads','2','-pix_fmt','yuv420p','-crf','16',tmp+'.mp4'],undefined,undefined,undefined,stop,['gif']);
   const info=await media.probe(tmp+'.mp4',stop);
   if(info.duration<.9||info.audio)continue;
   const {data:frames}=await media.run(['-i',tmp+'.mp4','-vf','fps=8,scale=48:32,format=gray','-f','rawvideo','pipe:1'],undefined,undefined,undefined,stop);
   const motion=windowOfAction(frames,/monster/.test(row.alt));if(!motion)continue;
   const item={id,theme,page:row.page,description:row.alt,query,...motion};
   fs.writeFileSync(base+'.json',JSON.stringify(item));fs.renameSync(tmp+'.mp4',base+'.mp4');return item;
  }catch(e){if(stop.aborted)throw e}
  finally{for(const ext of ['.gif','.mp4'])fs.rmSync(tmp+ext,{force:true})}
 }
}
function windowOfAction(frames,spoken=false){
 const n=48*32,m=[];
 for(let i=n;i+n<=frames.length;i+=n){
  let change=0;for(let j=i;j<i+n;j++)if(Math.abs(frames[j]-frames[j-n])>18)change++;
  m.push(change/n);
 }
 const length=Math.min(11,m.length);let best=0,at=0;
 for(let i=0;i+length<=m.length;i++){
  const score=m.slice(i,i+length).reduce((a,v)=>a+Math.min(.2,v),0);
  if(score>best){best=score;at=i}
 }
 if(best<(spoken ? .022:.12)||length<6)return;
 return {seek:at/8,length:length/8};
}
module.exports={search,resolve,gifURL,windowOfAction,references};
