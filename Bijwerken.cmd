@echo off
setlocal
cd /d "%~dp0" || exit /b 1
where node >nul 2>nul || (echo Installeer eerst Node.js 24 of hoger. & pause & exit /b 1)
(
node -e "require('node:vm').runInThisContext(require('fs').readFileSync('Bijwerken.cmd','utf8').replace(/^.*?\/\/ NODE\r?\n/s,''))" -- "%~1"
if errorlevel 1 (pause & exit /b 1)
if /i not "%~1"=="--check" pause
exit /b 0
)
// NODE
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const root=process.cwd(), exists=fs.existsSync, check=process.argv[1]==='--check';
const cv=exists('server.js')&&exists('start-clipverse.cmd'),un=exists('universe.cjs')&&exists('Start Universe.cmd');
const repo=cv?'Clipverse':'Agent-Universe-Public',slug='NotSvenover/'+repo;
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const hash=b=>crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const read=f=>exists(f)?fs.readFileSync(f):null;
const same=(a,b)=>a&&b&&a.equals(b);
async function download(url){
 const r=await fetch(url,{signal:AbortSignal.timeout(30000),redirect:'error'});
 if(!r.ok)throw Error('GitHub antwoordt met '+r.status+'. Probeer later opnieuw.');
 return Buffer.from(await r.arrayBuffer());
}
async function ask(){
 const rl=require('node:readline/promises').createInterface({input:process.stdin,output:process.stdout});
 try{return (await rl.question('Zijn taken klaar en is de app gestopt? Bijwerken [j/N] ')).trim().toLowerCase()==='j'}
 finally{rl.close()}
}
function safe(f){
 if(!/^[a-zA-Z0-9._ -]+(\/[a-zA-Z0-9._ -]+)?$/.test(f)||f.split('/').some(x=>x.startsWith('.')&&x!=='.gitignore'||/[. ]$/.test(x)))return false;
 if(f.includes('/')&&!(cv?/^(scripts|lib|test|public)\//:/^providers\//).test(f))return false;
 if(f!=='public/viral-snapshot.json'&&!/(\.gitignore|\.(js|cjs|mjs|cmd|ps1|py|html|css|md)|(^|\/)package(-lock)?\.json)$/.test(f))return false;
 for(const p of [path.dirname(f),f])if(fs.lstatSync(p,{throwIfNoEntry:false})?.isSymbolicLink())throw Error('Bestandskoppeling gevonden bij '+p);
 return true;
}
async function update(){
 if(cv===un)throw Error('Plaats Bijwerken.cmd naast start-clipverse.cmd of Start Universe.cmd.');
 const clone=exists('.git');
 console.log('Controleren op updates voor '+repo+' ...');
 const api='https://api.github.com/repos/'+slug;
 const sha=JSON.parse(await download(api+'/commits/main')).sha;
 if(!/^[0-9a-f]{40}$/.test(sha))throw Error('Onbekende versie.');
 const lock=cv?'package-lock.json':'providers/package-lock.json',old=read(lock);
 const marker=path.join(process.env.LOCALAPPDATA,'ClipverseUpdates',crypto.createHash('sha256').update(root).digest('hex'));
 const modules=path.join(path.dirname(lock),'node_modules');
 function dependencies(){
  if(!exists(marker))return;
  console.log('Afhankelijkheden bijwerken ...');
  execFileSync('cmd.exe',['/d','/c','npm.cmd ci --ignore-scripts'],{cwd:path.dirname(lock),stdio:'inherit'});
  fs.unlinkSync(marker);
 }
 if(!check&&exists(marker)){if(!await ask())return;dependencies()}
 if(clone){
  if(git('branch','--show-current')!=='main'||git('status','--porcelain','--untracked-files=no'))throw Error('Bewaar eerst je eigen wijzigingen en schakel naar main.');
  if(git('rev-parse','HEAD')===sha)return console.log('Je hebt de nieuwste versie.');
  console.log('Nieuwe versie '+sha.slice(0,7)+'.');
  if(check||!await ask())return;
  git('fetch','--no-tags','https://github.com/'+slug+'.git','main');
  if(git('rev-parse','FETCH_HEAD')!==sha)throw Error('Versie gewijzigd. Probeer opnieuw.');
  if(git('merge-base','HEAD',sha)!==git('rev-parse','HEAD'))throw Error('Lokale commits gevonden. Automatische update gestopt.');
  const bootstrap=!git('ls-files','Bijwerken.cmd');
  const copy=bootstrap&&read('Bijwerken.cmd');
  if(bootstrap){
   git('cat-file','-e',sha+':Bijwerken.cmd');
   fs.unlinkSync('Bijwerken.cmd');
  }
  try{git('merge','--ff-only','--no-overwrite-ignore',sha)}
  finally{if(copy&&!exists('Bijwerken.cmd'))fs.writeFileSync('Bijwerken.cmd',copy)}
 }else{
  const {tree,truncated}=JSON.parse(await download(api+'/git/trees/'+sha+'?recursive=1'));
  if(truncated||!tree?.length)throw Error('Onvolledige bestandenlijst.');
  const changes=[];
  for(const entry of tree){
   if(entry.type==='tree')continue;
   const f=entry.path;
   if(!safe(f)||!['100644','100755'].includes(entry.mode))throw Error('Onverwacht bestand '+f);
   const before=read(f);
   if(!before||hash(before)!==entry.sha)changes.push({f,before,entry});
  }
  if(!changes.length)return console.log('Je hebt de nieuwste versie.');
  console.log('Gewijzigde of ontbrekende bestanden ('+changes.length+')',changes.map(c=>c.f).join(', '));
  console.log('Ook eigen wijzigingen hierin worden vervangen. De oude bestanden krijgen een reservekopie.');
  if(check||!await ask())return;
  const todo=[...changes];
  await Promise.all(Array.from({length:5},async()=>{
   while(todo.length){
    const c=todo.pop();
    c.next=await download('https://raw.githubusercontent.com/'+slug+'/'+sha+'/'+encodeURI(c.f));
    if(hash(c.next)!==c.entry.sha)throw Error('Bestandscontrole mislukt voor '+c.f);
   }
  }));
  const backup=path.join(process.env.LOCALAPPDATA,'ClipverseUpdates',repo+'-'+Date.now());
  console.log('Reservekopie: '+backup);
  for(const c of changes)if(c.before){
   const dest=path.join(backup,c.f);
   fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,c.before,{flag:'wx'});
  }
  const done=[];
  try{
   for(const c of changes){
    if(!safe(c.f)||!(c.before?same(read(c.f),c.before):!exists(c.f)))throw Error('Bestand gewijzigd tijdens update: '+c.f);
    fs.mkdirSync(path.dirname(c.f),{recursive:true});
    const tmp=c.f+'.'+crypto.randomUUID();
    fs.writeFileSync(tmp,c.next,{flag:'wx'});
    fs.renameSync(tmp,c.f);done.push(c);
   }
  }catch(e){
   for(const c of done.reverse())if(c.before)fs.writeFileSync(c.f,c.before);else fs.unlinkSync(c.f);
   throw e;
  }
 }
 if(!same(old,read(lock))&&exists(modules)){
  fs.mkdirSync(path.dirname(marker),{recursive:true});fs.writeFileSync(marker,'pending');dependencies();
 }
 console.log('Bijgewerkt naar '+sha.slice(0,7)+'. Start de app via '+(cv?'start-clipverse.cmd':'Start Universe.cmd')+'.');
}
update().catch(e=>{console.error('Bijwerken gestopt. '+e.message);process.exitCode=1});
