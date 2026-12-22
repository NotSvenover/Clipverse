// node scripts/source-comedy.cjs recording.mp4 captions.en.json3 "Creator" output-folder
// Local run only. Does not publish or modify the studio database.
const path=require('node:path');
const fs=require('node:fs/promises');
const comedy=require('../lib/source-comedy');
const media=require('../lib/media');
async function main([input,subtitles,creator,out]){
 if(!input||!subtitles||!creator||!out)throw Error('Geef video, Engelse JSON3-ondertitels, maker en uitvoermap op.');
 const file=path.resolve(input),dir=path.resolve(out);
 const {events}=JSON.parse(await fs.readFile(subtitles,'utf8'));
 if(!Array.isArray(events))throw Error('Geen JSON3-ondertitels.');
 const source={file,name:path.basename(file),creator,media:await media.probe(file)};
 const hits=[];
 for(let pos=0;pos<source.media.duration;pos+=240){
  const {data}=await media.run(['-threads','2','-ss',String(pos),'-i',file,'-t','240','-vn','-ac','1','-ar','16000','-f','f32le','pipe:1']);
  const found=await require('../lib/laughter').scan(media.audioFeatures(data).samples);
  if(!found)break;
  hits.push(...found.map(h=>({...h,time:h.time+pos})));
 }
 const [pick]=comedy.select(events,hits,source);
 if(!pick)throw Error('Geen complete grap met een lachmarkering gevonden.');
 const clip=await comedy.compose(source,pick);
 await fs.mkdir(dir,{recursive:true});
 const result=await media.render(file,clip,dir);
 await fs.writeFile(path.join(dir,clip.id+'.json'),JSON.stringify(clip,null,2));
 console.log(path.join(dir,result.output),clip.hook,result.warnings);
}
main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1});
