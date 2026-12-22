// Run once with node scripts/setup-laughter.js. Google YAMNet (Apache 2.0),
// ONNX conversion by mydubber-org. No recordings are sent to the model host.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
async function setup(){
 const dir=path.resolve(__dirname,'../data/models');
 await fs.mkdir(dir,{recursive:true});
 for(const name of ['LICENSE','yamnet.onnx']){
  const res=await fetch('https://huggingface.co/mydubber-org/yamnet-onnx/resolve/fc1697c7001385c7aead5a7411cf0474a4812a5d/'+name,{signal:AbortSignal.timeout(90000)});
  if(!res.ok)throw Error('YAMNet HTTP '+res.status);
  const bytes=Buffer.from(await res.arrayBuffer());
  const model=name==='yamnet.onnx';
  if(model&&crypto.createHash('sha256').update(bytes).digest('hex')!==require('../lib/laughter').digest)throw Error('YAMNet checksum');
  const dest=path.join(dir,model?name:'yamnet-LICENSE.txt');
  try{await fs.writeFile(dest,bytes,{flag:'wx'})}
  catch(e){if(e.code!=='EEXIST'||!(await fs.readFile(dest)).equals(bytes))throw e}
 }
 console.log('Lokale lachdetectie is klaar.');
}
setup().catch(e=>{console.error(e.message);process.exitCode=1});
