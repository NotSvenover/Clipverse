import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const [dir,library,voice='af_heart']=process.argv.slice(2);
const require=createRequire(path.resolve(library||'.','package.json'));
const {KokoroTTS}=await import(pathToFileURL(require.resolve('kokoro-js')));
const model=await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX',{dtype:'q8',device:'cpu'});
const lines=JSON.parse(fs.readFileSync(path.join(dir,'script.json')));
for(const [i,{text,spoken,speed=1.02}] of lines.entries()){
 if(process.argv[5]!==undefined && !process.argv.slice(5).includes(String(i)))continue;
 const out=await model.generate(spoken||text,{voice,speed});
 if(out.sampling_rate!==24000)throw Error('Expected 24 kHz voice');
 fs.writeFileSync(path.join(dir,i+'.raw'),Buffer.from(out.audio.buffer,out.audio.byteOffset,out.audio.byteLength));
 console.log(i,out.audio.length/24000);
}
