const fs=require('node:fs/promises');
const {file,digest}=require('../lib/alignment');
const hash=data=>require('node:crypto').createHash('sha256').update(data).digest('hex');
(async()=>{
 await fs.mkdir(require('node:path').dirname(file),{recursive:true});
 const existing=await fs.readFile(file).catch(e=>{if(e.code!=='ENOENT')throw e});
 if(existing){
  if(hash(existing)!==digest)throw Error('Onverwacht model. Bestaand bestand behouden.');
  return;
 }
 const r=await fetch('https://huggingface.co/Xenova/wav2vec2-base-960h/resolve/a19f851b3d42865797e410752b4c570c871e4825/onnx/model_quantized.onnx',{signal:AbortSignal.timeout(180000)});
 if(!r.ok)throw Error('Wav2Vec2 HTTP '+r.status);
 const bytes=Buffer.from(await r.arrayBuffer());
 if(hash(bytes)!==digest)throw Error('Ongeldig Wav2Vec2-bestand.');
 await fs.writeFile(file,bytes,{flag:'wx'});
 console.log('Engelse woordtiming geïnstalleerd.');
})().catch(e=>{console.error(e.message);process.exitCode=1});
