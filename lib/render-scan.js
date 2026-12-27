'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const media=require('./media');
const {overlaySamples}=require('./overlay-scan');
const {quietFilter}=require('./export-audio');

// Each output uses the same explicit decoder. Sample the full-resolution
// stream independently for panel and logo checks. Scaling one thumbnail
// from the other would change both edge contrast and dark pixel counts.
async function readSamples(file,info,duration,needPanels,signal){
  const edges='lt(t,0.12)+gt(t,'+Math.max(0,duration-.35)+')';
  const audio=['-map','0:a:0','-af',`${quietFilter},volumedetect,aselect='${edges}',ashowinfo`];
  const sample=overlaySamples(info.duration);
  const panelFile=needPanels?path.join(media.scratchDirectory(),randomUUID()+'.panels'):null;
  const panelArgs=panelFile?['-map','0:V:0','-vf','fps=2,scale=90:160','-pix_fmt','gray','-an',
    '-frames:v','583','-threads','1','-f','rawvideo',panelFile]:[];
  try{
    const {log,data:overlay}=await media.run([
      '-v','info','-nostats','-xerror','-n','-i',file,
      // No frame limit on this output. Black frames, freezes, corruption,
      // clock endpoints and silence must be checked through the last packet.
      '-map','0:V:0','-vf',
      `scale=270:480,blackdetect=d=0.25:pix_th=0.1,freezedetect=n=-55dB:d=1.25,select='${edges}',showinfo`,
      ...(info.audio?audio:[]),'-fps_mode','passthrough','-threads','1','-f','null','-',
      ...panelArgs,
      '-map','0:V:0',...sample.args
    ],undefined,sample.limit,undefined,signal);
    signal?.throwIfAborted();
    if(overlay.length%(270*480))throw Error('Onvolledig beeld in de watermerkcontrole.');
    const panels=panelFile?await fs.readFile(panelFile,{signal}):null;
    if(panels&&(!panels.length||panels.length%(90*160)||panels.length>8*1024*1024))
      throw Error('Onvolledige controle van de beeldindeling.');
    return {log,overlay,step:sample.step,panels};
  }finally{
    if(panelFile)await fs.rm(panelFile,{force:true});
  }
}

module.exports={readSamples};
