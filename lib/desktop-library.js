const fs=require('node:fs/promises');
const path=require('node:path');
const {constants}=require('node:fs');
const {createHash}=require('node:crypto');
const reserved=/^(con|prn|aux|nul|conin\$|conout\$|com[\d¹²³]|lpt[\d¹²³]) *(?:\.|$)/i;

function label(value,fallback){
 const name=String(value||'').replace(/[<>:"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim().slice(0,72).replace(/[\ud800-\udbff]$/,'').replace(/[. ]+$/g,'');
 return !name||reserved.test(name)?fallback:name;
}
function filename(clip,name){
 const title=label(clip.hook||clip.title,'Clip');
 const key=label(clip.id,'clip').slice(0,8);
 return label(name,title+' - '+key+' v'+Number(clip.revision))+'.mp4';
}
function destination(root,clip,source,date,options={}){
 const stamp=date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
 const creator=label(source?.creator||source?.owner,'Overig');
 return path.join(root,'Montages',label(options.folder,path.join(stamp,creator)),filename(clip,options.name));
}

// Only an ordinary absolute local path. Reject device names, network paths,
// alternate streams and traversal before asking the OS about a relink.
function localPath(file){
 if(typeof file!=='string'||!path.isAbsolute(file)||/^[\\/]{2}/.test(file))return false;
 if(process.platform==='win32'&&!/^[a-z]:[\\/]/i.test(file))return false;
 return file.slice(path.parse(file).root.length).split(/[\\/]/).every(part=>
  part&&!reserved.test(part)&&!/[<>:"|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]|[. ]$/.test(part));
}
function check(ok){
 if(!ok)throw Object.assign(Error('Bestand of map kon niet veilig worden gecontroleerd.'),{code:'EUNVERIFIED'});
}
async function canonical(file){
 check(localPath(file));
 check(path.relative(path.resolve(file),await fs.realpath(file))==='');
}
async function inspect(file,expected){
 check(localPath(file)&&/\.mp4$/i.test(file));
 const entry=await fs.lstat(file,{bigint:true});
 check(entry.isFile()&&entry.size>0n&&(!expected||entry.size===BigInt(expected.size)));
 await canonical(file);
 const handle=await fs.open(file,'r');
 try{
  const same=stat=>['dev','ino','size','mtimeNs','ctimeNs'].every(k=>stat[k]===entry[k]);
  check(same(await handle.stat({bigint:true})));
  const hash=createHash('sha256');
  const head=Buffer.alloc(12);
  let bytes=0;
  for await(const chunk of handle.createReadStream({autoClose:false,highWaterMark:512*1024})){
   if(bytes<head.length)chunk.copy(head,bytes);
   bytes+=chunk.length;
   hash.update(chunk);
  }
  const sha256=hash.digest('hex');
  check(BigInt(bytes)===entry.size&&(!expected||sha256===expected.sha256));
  check(same(await handle.stat({bigint:true}))&&same(await fs.lstat(file,{bigint:true})));
  await canonical(file);
  return {sha256,size:bytes,mtime:entry.mtime,mp4:head.toString('ascii',4,8)==='ftyp'};
 }finally{await handle.close()}
}
async function ensureFolder(dir){
 check(localPath(dir));
 // Create each missing component only after checking its parent. In particular
 // do not follow a junction placed below the configured library directory.
 const parent=path.dirname(dir);
 if(parent!==path.parse(dir).root)await ensureFolder(parent);
 let entry;
 try{entry=await fs.lstat(dir)}
 catch(problem){
  if(problem.code!=='ENOENT')throw problem;
  try{await fs.mkdir(dir)}catch(error){if(error.code!=='EEXIST')throw error}
  entry=await fs.lstat(dir);
 }
 check(entry.isDirectory()&&!entry.isSymbolicLink());
 await canonical(dir);
}
async function copyVerified(file,target,expected,{rename=true}={}){
 check(localPath(target)&&/\.mp4$/i.test(target));
 await ensureFolder(path.dirname(target));
 for(let n=1;n<=100;n++){
  const candidate=n===1?target:target.slice(0,-4)+' ('+n+').mp4';
  try{await fs.copyFile(file,candidate,constants.COPYFILE_EXCL)}
  catch(error){
   if(error.code!=='EEXIST')throw error;
   // A previous run might have finished copying before the receipt was saved.
   try{await inspect(candidate,expected);return candidate}
   catch(problem){if(!rename||problem.code!=='EUNVERIFIED')throw problem}
   continue;
  }
  await inspect(candidate,expected);
  return candidate;
 }
 throw Object.assign(Error('Geen vrije bestandsnaam gevonden.'),{code:'EEXIST'});
}
async function archive(root,dir,clip,source,options={},verified){
 const exp=clip.export;
 if(!root||clip.trashedAt||!exp||exp.revision!==clip.revision||!/^clip-[\w-]+\.mp4$/i.test(exp.file)||exp.file!=='clip-'+clip.id+'-'+clip.revision+'.mp4')return;
 const file=path.join(dir,exp.file);
 const fingerprint=verified||await inspect(file);
 const target=destination(root,clip,source,fingerprint.mtime,options);
 return copyVerified(file,target,fingerprint);
}
module.exports={archive,destination,filename,label,localPath,inspect,copyVerified};
