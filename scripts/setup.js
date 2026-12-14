// Project-owned downloader; never executes downloaded installation scripts.
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const zlib=require('node:zlib');
const dir=path.join(__dirname,'..','data','tools');
const hash='04e1307997530f9cf2fe35cba2ca7e8875ca91da02f89d6c7243df819c94ad00';
(async()=>{
 if(process.platform!=='win32'||process.arch!=='x64')throw Error('Deze launcher ondersteunt Windows x64.');
 await fs.mkdir(dir,{recursive:true});
 const file=path.join(dir,'ffmpeg.exe');
 const exists=await fs.readFile(file).catch(()=>null);
 if(exists&&crypto.createHash('sha256').update(exists).digest('hex')===hash){
  for(const name of ['win32-x64.LICENSE','win32-x64.README']){
   try{await fs.access(path.join(dir,name));}catch{const r=await fetch('https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/'+name);if(!r.ok)throw Error(`Licentiedownload ${r.status}`);await fs.writeFile(path.join(dir,name),await r.text());}
  }
  console.log('FFmpeg checksum correct.');return;
 }
 if(exists)throw Error('Bestaande FFmpeg heeft andere checksum; bestand blijft behouden.');
 const base='https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/';
 const r=await fetch(base+'ffmpeg-win32-x64.gz');if(!r.ok)throw Error(`FFmpeg download: HTTP ${r.status}`);
 const binary=zlib.gunzipSync(Buffer.from(await r.arrayBuffer()));
 if(crypto.createHash('sha256').update(binary).digest('hex')!==hash)throw Error('FFmpeg checksum wijkt af.');
 for(const name of ['win32-x64.LICENSE','win32-x64.README']){const r=await fetch(base+name);if(!r.ok)throw Error(`Licentiedownload ${r.status}`);await fs.writeFile(path.join(dir,name),await r.text());}
 await fs.writeFile(file,binary,{flag:'wx'});console.log('FFmpeg 6.1.1 lokaal opgeslagen en checksum gecontroleerd.');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
