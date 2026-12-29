'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {localPath,inspect}=require('./desktop-library');
const {probe}=require('./media');
const {identity,unchanged}=require('./archive-file');
const {timedWords}=require('./short-captions');

// The private, operator-managed manifest in DATA is the only approval source.
// Never accept a file, an approval or a crop from a client or scan a folder.
// Only persist the range id and timeline placement. Resolve the id again when
// rendering, and use video only. Review permission does not imply publication.
const exact=(obj,keys)=>obj&&typeof obj==='object'&&Object.keys(obj).length===keys.length&&
 keys.every(key=>Object.hasOwn(obj,key));
const phrase=s=>typeof s==='string'&&s.length<=60&&/^[\p{L}\p{N}]+(?: [\p{L}\p{N}]+)*$/u.test(s);
const contains=(line,term)=>(' '+line+' ').includes(' '+term+' ');
const validId=s=>typeof s==='string'&&/^[a-z0-9][a-z0-9_-]{1,63}$/.test(s);

// Check each directory before descending; a junction can redirect even a
// syntactically ordinary desktop path to a share. Do not follow leaf links.
async function regular(file){
 if(!localPath(file))return;
 let dir=path.parse(file).root;
 for(const part of file.slice(dir.length).split(path.sep).slice(0,-1)){
  dir=path.join(dir,part);
  if(!(await fs.lstat(dir)).isDirectory())return;
 }
 const stat=await fs.lstat(file);
 if(stat.isFile()&&stat.nlink===1&&stat.size>0&&!path.relative(file,await fs.realpath(file)))return stat;
}
async function config(data,name){
 if(!localPath(data))return;
 const file=path.join(data,name),stat=await regular(file);
 if(stat?.size<=128*1024)return JSON.parse(await fs.readFile(file,'utf8'));
}
function validRange(r){
 if(!exact(r,['id','seek','duration','crop','clean'])||r.clean!==true||!validId(r.id)||
    !Number.isFinite(r.seek)||r.seek<0||!Number.isFinite(r.duration)||r.duration<.6||r.duration>4||
    !exact(r.crop,['x','y','w','h']))return false;
 const {x,y,w,h}=r.crop;
 return [x,y,w,h].every(n=>Number.isSafeInteger(n)&&n>=0&&n%2===0)&&w>=128&&h>=128;
}
function validEntry(a){
 if(!exact(a,['label','library','file','approved','scope','size','sha256','entities','links','followup','ranges'])||
    a.approved!==true||a.scope!=='silent-review'||!phrase(a.label)||
    !['desktop','local'].includes(a.library)||typeof a.file!=='string'||a.file.length>240||
    !/\.mp4$/i.test(a.file)||a.file.split('/').some(s=>!s||/[\\:]|[. ]$/.test(s))||
    !Number.isSafeInteger(a.size)||a.size<=0||a.size>256*1024**2||
    typeof a.sha256!=='string'||!/^[a-f0-9]{64}$/.test(a.sha256)||
    !Array.isArray(a.ranges)||!a.ranges.length||a.ranges.length>2||!a.ranges.every(validRange)||
    !Array.isArray(a.entities)||a.entities.length!==2||!a.entities.every(s=>phrase(s)&&s.length>=3)||
    !Array.isArray(a.links)||!a.links.length||a.links.length>12||!a.links.every(phrase))return false;
 const [one,two]=a.entities.map(s=>s.toLowerCase());
 if(contains(one,two)||contains(two,one))return false;
 const [first,second]=a.ranges;
 if(second&&second.seek<first.seek+first.duration)return false;
 // An optional reply is never an independent trigger. Require a second
 // named question and a specific subsequent line in this same exchange.
 const f=a.followup;
 return f===null||!!second&&exact(f,['question','reply'])&&phrase(f.question)&&phrase(f.reply)&&
  f.reply.split(' ').length>=3&&[one,two].some(s=>contains(f.question.toLowerCase(),s));
}
async function library(data){
 const doc=await config(data,'approved-dialogue-archive.json');
 if(!exact(doc,['version','entries'])||doc.version!==1||!Array.isArray(doc.entries)||doc.entries.length>64)return [];
 const ids=new Set();
 for(const a of doc.entries){
  if(!validEntry(a))return [];
  for(const {id} of a.ranges){
   if(ids.has(id))return [];
   ids.add(id);
  }
 }
 return doc.entries;
}
async function verified(data,a,signal){
 const root=a.library==='local'?path.join(data,'dialogue-archive'):(await config(data,'desktop-library.json'))?.root;
 if(!localPath(root))return;
 const file=path.join(root,a.file),before=await regular(file);
 if(before?.size!==a.size)return;
 const {mp4,sha256}=await inspect(file,a);
 if(!mp4)return;
 // probe() restricts FFmpeg protocols to local inputs. A plausible extension
 // and a hash alone do not prove the reviewed crop and trim still fit.
 const info=await probe(file,signal);
 if(info.format!=='video/mp4'||info.streams.videoCount!==1||info.streams.attachedPictures||
    info.startTime!==0||info.sar!==1||a.ranges.some(({seek,duration,crop:c})=>
     seek+duration>info.duration||c.x+c.w>info.width||c.y+c.h>info.height))return;
 const after=await regular(file);
 if(after&&unchanged(after,identity(before,a.sha256),sha256))return file;
}
function asset(a,r,file){
 return {id:r.id,label:a.label,file,seek:r.seek,duration:r.duration,crop:r.crop,mute:true};
}
async function resolve({data,id,signal}={}){
 if(!validId(id))return;
 try{
  signal?.throwIfAborted();
  for(const a of await library(data)){
   const r=a.ranges.find(x=>x.id===id);
   if(!r)continue;
   const file=await verified(data,a,signal);
   if(file)return asset(a,r,file);
  }
 }catch{signal?.throwIfAborted();}
}

const normalize=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const misleading=/\b(?:fake|spoof|parody|impersonator|deepfake|lookalike|not|never)\b/;
function speech(c,duration){
 if(!c||!Number.isFinite(c.start)||!Number.isFinite(c.end)||c.start<0||c.end>duration+.001||
    c.end<=c.start||c.end-c.start>5||typeof c.text!=='string'||c.text.length>240||
    c.laugh||c.translated||c.blocked||c.sensitive||c.privacyReview||c.uncertain||c.quality<.5||
    c.timing==='estimated'||c.estimated||c.words&&(!timedWords(c)||c.words.some(w=>w.estimated||w.uncertain||w.checkText))||
    /[.!?…]\s*[\p{L}\p{N}]/u.test(c.text.replace(/\bvs\./gi,'vs '))||
    /[^\p{L}\p{N} '’“”,.!?…-]/u.test(c.text))return;
 return normalize(c.text);
}
function adjacent(prev,row){
 return prev?.line&&row.line&&row.start-prev.end<=.4&&row.start>=prev.end-.001&&
  !prev.stop&&!prev.chapterEnd&&!row.chapterStart&&
  (prev.speaker==null||row.speaker==null||prev.speaker===row.speaker);
}
function openings(a,rows){
 const [x,y]=a.entities.map(s=>s.toLowerCase());
 const terms=a.links.flatMap(link=>[x+' '+link.toLowerCase()+' '+y,y+' '+link.toLowerCase()+' '+x]);
 const hits=[];
 for(const [i,row] of rows.entries()){
  if(!row.line)continue;
  let text='';
  for(let j=i;j<Math.min(i+4,rows.length);j++){
   const r=rows[j],prev=rows[j-1];
   if(!r.line||r.end-row.start>5||j>i&&!adjacent(prev,r))break;
   text+=(j>i?' ':'')+r.line;
   // The pair must start on this cue. Do not borrow unrelated early words.
   const offset=terms.map(t=>(' '+text+' ').indexOf(' '+t+' ')).find(k=>k>=0&&k<row.line.length);
   if(offset!=null){
    if(misleading.test(text)||adjacent(rows[i-1],row)&&misleading.test(rows[i-1].line))break;
    if(!offset)hits.push(row.start);
    else if(row.words){
     // Use actual word boundaries for a name later in a long sentence.
     let pos=0;
     for(const word of row.words){
      if(pos===offset){hits.push(word.start);break;}
      pos+=normalize(word.text).length+1;
     }
    }else if(row.line.slice(0,offset).trim().split(' ').length<=2)hits.push(row.start);
    break;
   }
  }
 }
 return hits;
}
function callback(a,rows,start){
 if(!a.followup)return;
 const question=a.followup.question.toLowerCase(),reply=a.followup.reply.toLowerCase();
 let asked;
 for(const [i,row] of rows.entries()){
  if(row.start<=start||row.start>start+30)continue;
  if(!row.line||row.chapterStart||rows[i-1]?.chapterEnd||
     /\b(?:vs|versus|unrelated|new topic|moving on|next question|switching topics)\b/.test(row.line))return;
  const prev=rows[i-1];
  if(row.line===question||adjacent(prev,row)&&prev.line+' '+row.line===question)asked=row.end;
  if(asked&&row.start>=asked&&row.start-asked<=10&&row.line===reply)return row.start;
 }
}
async function match({data,captions,duration,signal}={}){
 if(!Number.isFinite(duration)||duration<=0||!Array.isArray(captions)||!captions.length||captions.length>500)return [];
 try{
  signal?.throwIfAborted();
  const entries=await library(data);
  if(!entries.length)return [];
  const rows=captions.map(c=>({...c,line:speech(c,duration),stop:/[.!?…]$/.test(c?.text)&&!/\bvs\.$/i.test(c.text)}));
  if(rows.some((r,i)=>i&&r.start<rows[i-1].start))return [];
  const candidates=entries.map(a=>({a,hits:openings(a,rows)})).filter(c=>c.hits.length);
  // Avoid guessing which event was intended if two assets fit one exchange.
  if(candidates.length!==1)return [];
  const [{a,hits}]=candidates,file=await verified(data,a,signal);
  if(!file)return [];
  const first=hits[0]<.25?0:hits[0],result=[];
  const next=hits.find(at=>at>=first+a.ranges[0].duration+4)??callback(a,rows,hits[0]);
  for(const [index,r] of a.ranges.entries()){
   const at=index?next:first;
   if(at==null||index&&at<first+a.ranges[0].duration+4||at+r.duration>duration-.5)break;
   result.push({...asset(a,r,file),at});
  }
  return result;
 }catch{signal?.throwIfAborted();return [];}
}
module.exports={match,resolve};
