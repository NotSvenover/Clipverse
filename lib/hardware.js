const os=require('node:os'),{spawn}=require('node:child_process'),fs=require('node:fs'),path=require('node:path');
const snapshot=()=>os.cpus().reduce(([idle,total],c)=>[idle+c.times.idle,total+Object.values(c.times).reduce((a,b)=>a+b,0)],[0,0]);
let last=snapshot(),cached,expires=0;
function usage(){
 if(cached&&Date.now()<expires)return cached;
 expires=Date.now()+4000;
 cached=new Promise(resolve=>{
  const dir=require('./media').scratchDirectory(),file=path.join(dir,require('node:crypto').randomUUID()+'.gpu');
  let fd;
  const finish=()=>{
   const now=snapshot(),diff=now[1]-last[1],cpu=diff?Math.round(100*(1-(now[0]-last[0])/diff)):null;
   last=now;
   try{
    const out=fs.readFileSync(file,'utf8').trim();
    if(!out)return resolve({cpu});
    const [name,load,used,total]=out.split('\n')[0].split(',').map(s=>s.trim());
    resolve({cpu,name,load:+load,used:+used,total:+total});
   }catch{resolve({cpu})}
   finally{fs.rm(file,{force:true},()=>{});}
  };
  try{
   fs.mkdirSync(dir,{recursive:true});
   fd=fs.openSync(file,'wx');
   const proc=spawn('nvidia-smi',['--query-gpu=name,utilization.gpu,memory.used,memory.total','--format=csv,noheader,nounits'],{stdio:['ignore',fd,'ignore'],windowsHide:true,timeout:3000});
   proc.on('error',()=>{});proc.once('close',finish);
  }catch{finish()}finally{if(fd!==undefined)fs.closeSync(fd)}
 });
 return cached;
}
module.exports={usage};
