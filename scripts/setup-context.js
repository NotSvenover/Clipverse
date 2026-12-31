'use strict';
// Same model source as setup-faces. No downloads during analysis.
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash}=require('node:crypto');
const base='opencv/opencv_zoo/main/models/object_detection_nanodet/';
const name='object_detection_nanodet_2022nov.onnx';
const sha='4b82da9944b88577175ee23a459dce2e26e6e4be573def65b1055dc2d9720186';
const dir=path.join(__dirname,'..','data','models');
async function load(url){
 const r=await fetch(url,{signal:AbortSignal.timeout(60000)});
 if(!r.ok)throw Error('NanoDet HTTP '+r.status);
 return Buffer.from(await r.arrayBuffer());
}
async function setup(){
 await fs.mkdir(dir,{recursive:true});
 const file=path.join(dir,name),license=path.join(dir,'NanoDet-LICENSE');
 const old=await fs.readFile(file).catch(e=>{if(e.code!=='ENOENT')throw e});
 const data=old||await load('https://media.githubusercontent.com/media/'+base+name);
 if(createHash('sha256').update(data).digest('hex')!==sha)throw Error('NanoDet checksum wijkt af.');
 if(!await fs.stat(license).catch(()=>null))await fs.writeFile(license,await load('https://raw.githubusercontent.com/'+base+'LICENSE'),{flag:'wx'});
 if(!old)await fs.writeFile(file,data,{flag:'wx'});
 console.log('NanoDet gecontroleerd, lokale beeldherkenning beschikbaar.');
}
if(require.main===module)setup().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={sha,name};
