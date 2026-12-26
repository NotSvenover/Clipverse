'use strict';
// Same engine as the desktop editor. This command never opens a database or publishes.
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {randomUUID}=require('node:crypto');
const media=require('../lib/media');
const {locate}=require('../lib/creative-process');
const {build}=require('../lib/creative-build');
async function main(args){
 if(args.length!==4)throw Error('node scripts/check-edit.js <bron> <render> <kniplijst.json> <uitvoermap>');
 const [file,renderFile,spec,out]=args.map(a=>path.resolve(a));
 const tools=locate();
 if(!tools)throw Error('Installeer eerst de lokale montagetools.');
 if(!(await fs.stat(spec)).isFile()||(await fs.stat(spec)).size>500000)throw Error('Gebruik een korte lokale kniplijst.');
 const {segments,start,end,speed,safeZone,safeInset}=JSON.parse(await fs.readFile(spec,'utf8'));
 const clip={segments,start,end,speed,safeZone,safeInset};
 if(safeZone!==undefined&&!['tiktok','shorts','reels'].includes(safeZone))throw Error('Onbekend platform.');
 if(safeInset!=null&&(!Number.isFinite(safeInset)||safeInset<0))throw Error('Ongeldige veilige zone.');
 const ac=new AbortController();
 process.once('SIGINT',()=>ac.abort());
 try{os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);}catch{}
 await fs.mkdir(out,{recursive:true});
 const stage=await fs.mkdtemp(path.join(out,'montage-'));
 const check=()=>{
  ac.signal.throwIfAborted();
  const space=require('node:fs').statfsSync(out);
  if(space.bavail*space.bsize<5*1024**3)throw Error('Houd minstens 5 GB vrije ruimte.');
 };
 check();
 process.env.CLIPVERSE_TEST_RUN='review-'+randomUUID();
 const scratch=path.join(__dirname,'../test-output',process.env.CLIPVERSE_TEST_RUN);
 media.configure({threads:()=>1,check});
 try{
  const source={file,media:await media.probe(file,ac.signal)};
  const result=await build({tools,stage,source,clip,renderFile,signal:ac.signal,check,
   progress:(label,value)=>console.error(value+'% '+label)});
  await fs.writeFile(path.join(stage,'result.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify({folder:stage,seconds:result.seconds,marks:result.marks.length,compare:result.compare}));
 }catch(error){
  console.error('Onvolledige controle in '+stage);throw error;
 }finally{
  await fs.rmdir(path.join(scratch,'api','tmp')).catch(()=>{});
  await fs.rmdir(path.join(scratch,'api')).catch(()=>{});
  await fs.rmdir(scratch).catch(()=>{});
 }
}
main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
