const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const root='https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/';
const model='face_detection_yunet_2026may.onnx';
const sha='ebafce4e3c118d6554634be5c27ab333b4c047a9a8c3faf1d7cf93101c22f0f0';
const dir=path.join(__dirname,'..','data','models');
async function load(url){
 const response=await fetch(url,{signal:AbortSignal.timeout(60000)});
 if(!response.ok)throw Error('YuNet download: HTTP '+response.status);
 return Buffer.from(await response.arrayBuffer());
}
(async()=>{
 await fs.mkdir(dir,{recursive:true});
 const file=path.join(dir,model);
 let binary=await fs.readFile(file).catch(()=>null);
 if(!binary)binary=await load(root+model);
 if(crypto.createHash('sha256').update(binary).digest('hex')!==sha)throw Error('YuNet checksum wijkt af.');
 const license=path.join(dir,'YuNet-LICENSE');
 if(!await fs.stat(license).catch(()=>null)){
  await fs.writeFile(license,await load('https://raw.githubusercontent.com/opencv/opencv_zoo/main/models/face_detection_yunet/LICENSE'));
 }
 if(!await fs.stat(file).catch(()=>null))await fs.writeFile(file,binary,{flag:'wx'});
 console.log('YuNet modelchecksum correct.');
})().catch(error=>{console.error(error.message);process.exitCode=1;});
