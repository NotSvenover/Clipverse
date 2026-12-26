'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const media=require('./media');
const creative=require('./creative-process');
const timeline=require('./creative-timeline');
const script=file=>path.resolve(__dirname,'../scripts',file);

async function proxy(source,dest,start,length,signal){
 await media.run(['-ss',String(start),'-i',source,'-t',String(length),'-map','0:V:0','-map','0:a:0?',
  '-map_metadata','-1','-map_chapters','-1','-vf','scale=640:640:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,fps=24',
  '-c:v','libx264','-preset','veryfast','-crf','20','-maxrate','1600k','-bufsize','3200k','-pix_fmt','yuv420p',
  '-c:a','aac','-b:a','112k','-movflags','+faststart',dest],undefined,undefined,undefined,signal);
}
// The reviewed Herk script assumes silence removal. Every kept and dropped
// range here comes from the user's actual cut list, so label it accordingly.
function translate(text){
 return text.replace(/<title>.*?<\/title>/,'<title>Controle van de montage</title>')
  .replace('<html lang="en">','<html lang="nl">').replace('<h1>Cut-Silences review</h1>','<h1>Bron en montage</h1>')
  .replace(/<div class="sub">.*?<\/div>/,'<div class="sub">De rode stukken vallen buiten je montage. De tijden horen bij het bronfragment.</div>')
  .replace('>original<','>bron<').replace('>edited<','>montage<').replace('>silence removed<','>niet gebruikt<')
  .replace('>tightened<','>buiten montage<').replace('>cuts<','>weggelaten delen<')
  .replaceAll('kept speech','gebruikt').replaceAll('silence cut','niet gebruikt')
  .replace('· click a red mark (or a row below) to jump the ORIGINAL player to just before that pause','· Kies een rood stuk om de knip terug te kijken.')
  .replace('ORIGINAL (with silences)','Bronfragment').replace('EDITED (silences cut)','Jouw montage')
  .replace(/<div class="hint">Tip:.*?<\/div>/,'<div class="hint">Hoor je de hele zin en zie je de reactie? Vergelijk ook de laatste seconde.</div>')
  .replace('20 largest pauses removed','Weggelaten stukken').replace('>from<','>van<').replace('>to<','>tot<')
  .replace('>removed<','>duur<').replace('>reason<','>reden<')
  .replace('</style>','body{background:#0d0e17}.videos{gap:16px}.videos video{max-height:54vh;width:100%;object-fit:contain}button{min-height:44px} @media(max-width:620px){body{padding:10px}.videos{display:grid;grid-template-columns:1fr}.stats{flex-wrap:wrap}table{font-size:11px}th,td{padding:3px}}</style>');
}
async function build({tools,stage,source,clip,renderFile,signal,check,progress=()=>{}}){
 if(!(await fs.lstat(stage)).isDirectory()||(await fs.readdir(stage)).length)throw Error('Kies een lege werkmap voor de montagecontrole.');
 const out=file=>path.join(stage,file);
 const call=(label,exe,args)=>creative.run(tools,stage,signal,check,label,exe,args);
 const json=(file,value)=>fs.writeFile(out(file),JSON.stringify(value,null,2));
 const info=await media.probe(renderFile,signal);
 if(info.duration>181)throw Error('Kies voor deze korte controle maximaal drie minuten beeld.');
 const plan=timeline.plan(clip,info,source.media.duration);
 const montage=out('montage.mp4'),original=out('bron.mp4');
 progress('Controlekopie maken',20);
 check();await proxy(renderFile,montage,0,info.duration,signal);
 const edited=await media.probe(montage,signal);
 if(Math.abs(info.duration-edited.duration)>.13)throw Error('De controlekopie wijkt te veel af van de montage.');
 progress('Stiltes en beeldwissels zoeken',34);
 await call('OpenMontage',tools.python,['-I','-B',script('inspect-montage.py'),tools.root,edited.audio?'audio':'mute']);
 const raw=JSON.parse(await fs.readFile(out('marks.json'),'utf8'));
 const marks=timeline.mark(plan,raw);
 let basis=edited;
 if(plan.compare){
  progress('Knippen vergelijken met de bron',51);
  check();await proxy(source.file,original,plan.edl.source_offset,plan.edl.source_duration,signal);
  basis=await media.probe(original,signal);
  if(Math.abs(basis.duration-plan.edl.source_duration)>.13)throw Error('Het bronfragment is onvolledig. Controleer het bronbestand.');
  await json('edl.json',plan.edl);
  await call('Herk Edit Kit',tools.node,[tools.herk,'edl.json','--original','bron.mp4','--edited','montage.mp4','--output','vergelijk.html']);
  const html=translate(await fs.readFile(out('vergelijk.html'),'utf8'));
  if(!html.includes('src="bron.mp4"')||!html.includes('src="montage.mp4"')||html.includes('silences cut'))throw Error('Controleweergave is onvolledig.');
  await fs.writeFile(out('vergelijk.html'),html);
 }
 progress('Bewerkbare tijdlijn controleren',64);
 await json('cut.json',timeline.film(plan,marks,basis));
 await call('OpenFilm',tools.node,[script('openfilm-edit.mjs'),tools.root]);
 progress('Eerste seconden op telefoon controleren',73);
 const assets=out('telefoon/assets');
 const seconds=Math.max(1/24,Math.min(3,Math.floor(info.duration*24)/24));
 await fs.mkdir(assets,{recursive:true});
 await fs.copyFile(tools.gsap,path.join(assets,'gsap.min.js'));
 await fs.writeFile(out('telefoon/index.html'),timeline.opening(clip,seconds));
 await media.run(['-i',montage,'-t',String(seconds),'-map','0:v:0','-c:v','copy','-an',path.join(assets,'first.mp4')],undefined,undefined,undefined,signal);
 await call('HyperFrames',tools.node,[tools.hf,'lint','telefoon','--json']);
 await call('HyperFrames',tools.node,[tools.hf,'render','telefoon','--quality','draft','--workers','1','--no-browser-gpu',
  '--low-memory-mode','--fps','24','--output',out('overlay.mp4')]);
 await media.run(['-i',out('overlay.mp4'),'-i',montage,'-map','0:v:0','-map','1:a:0?','-c','copy','-t',String(seconds),
  '-movflags','+faststart',out('opening.mp4')],undefined,undefined,undefined,signal);
 const phone=await media.probe(out('opening.mp4'),signal);
 if(phone.width!==360||phone.height!==640||phone.audio!==edited.audio||Math.abs(phone.duration-seconds)>.14)
  throw Error('De telefooncontrole komt niet overeen met de opening.');
 progress('Tijdlijn en beeld controleren',96);
 const files=['montage.mp4','opening.mp4','film.html','.openfilm/markers.json','marks.json','LEES-MIJ.txt'];
 if(plan.compare)files.push('bron.mp4','vergelijk.html','edl.json');
 const help=['Clipverse • Montagecontrole','',
  'montage.mp4 is de controlekopie, inclusief je bewerking. Exporteer altijd het origineel vanuit Clipverse.',
  'opening.mp4 toont een schatting van de vrije ruimte op de telefoon. De lijnen horen alleen bij de controle.',
  'OpenMontage markeert stiltes en beeldwissels. Het verwijdert niets.',
  plan.compare?'vergelijk.html toont de bron en montage naast elkaar. Rood betekent buiten de selectie.':'',
  plan.compare?'film.html is de OpenFilm-kniplijst van je bronfragment. Volgorde en snelheid zijn bewerkbaar. Titels, uitsnedes, effecten en extra audiosporen blijven bewerkbaar in Clipverse.':
   'film.html bevat de afgewerkte controlekopie met markeringen. '+plan.message,
  'Pak de map volledig uit. Gebruik deze kopieën alleen om de montage te beoordelen.'].filter(Boolean);
 await fs.writeFile(out('LEES-MIJ.txt'),help.join('\r\n\r\n'));
 // Limit the cache to checked deliverables. Temporary analysis logs and framework assets stay out.
 await fs.rm(out('telefoon'),{recursive:true,force:true});
 for(const item of ['scenes.json','pauses.json','cut.json','overlay.mp4'])await fs.rm(out(item),{force:true});
 return {marks,compare:plan.compare,seconds:info.duration,hint:plan.message,audio:edited.audio,
  sequence:plan.aligned?plan.edits:[],speed:plan.speed,offset:plan.edl.source_offset,
  detector:raw.detector,files,platform:['shorts','reels'].includes(clip.safeZone)?clip.safeZone:'tiktok'};
}
module.exports={build,translate};
