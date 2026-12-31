'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const media=require('./media');
const {overlaySamples}=require('./overlay-scan');
const {quietFilter}=require('./export-audio');

async function checkPanels(file,signal,onPanels){
  const frame=90*160;
  const {size}=await fs.stat(file);
  if(!size||size%frame)throw Error('Onvolledige controle van de beeldindeling.');
  if(size<=8*1024**2){
    const data=await fs.readFile(file,{signal});
    onPanels(data);
    return data;
  }
  const handle=await fs.open(file,'r');
  try{
    const block=Buffer.alloc(frame*128);
    for(let start=0;start<size;start+=block.length){
      const length=Math.min(size-start,block.length);
      let read=0;
      while(read<length){
        signal?.throwIfAborted();
        const {bytesRead}=await handle.read(block,read,length-read,start+read);
        if(!bytesRead)throw Error('Onvolledige controle van de beeldindeling.');
        read+=bytesRead;
      }
      onPanels(block.subarray(0,length));
    }
    return null;
  }finally{await handle.close()}
}

// Each output uses the same explicit decoder. Sample the full-resolution
// stream independently for panel and logo checks. Scaling one thumbnail
// from the other would change both edge contrast and dark pixel counts.
async function readSamples(file,info,duration,needPanels,signal,poster){
  const edges='lt(t,0.12)+gt(t,'+Math.max(0,duration-.35)+')';
  const audio=['-map','0:a:0','-af',`${quietFilter},volumedetect,aselect='${edges}',ashowinfo`];
  const sample=overlaySamples(info.duration);
  const panelFile=needPanels?path.join(media.scratchDirectory(),randomUUID()+'.panels'):null;
  const panelArgs=panelFile?['-map','0:V:0','-vf','fps=2,scale=90:160','-pix_fmt','gray','-an',
    '-frames:v',String(Math.ceil(info.duration*2)+1),'-threads','1','-f','rawvideo',panelFile]:[];
  // Output seeking only affects this last stream. The QC outputs must
  // keep decoding past the poster even when it is the very first frame.
  const posterArgs=poster?['-map','0:V:0','-ss',String(poster.at),'-frames:v','1',
    '-vf','scale=270:480:force_original_aspect_ratio=decrease',poster.file]:[];
  // The crash journal reserves the first automatic poster with open('wx').
  // Its identity must survive the encode, so fill that empty file in place.
  const reserved=poster&&await fs.lstat(poster.file).catch(e=>{if(e.code!=='ENOENT')throw e});
  if(reserved&&(!reserved.isFile()||reserved.size||reserved.nlink!==1))
    throw Error('Onverwacht bestand op de plek van de miniatuur.');
  try{
    const {log,data:overlay}=await media.run([
      '-v','info','-nostats','-xerror',reserved?'-y':'-n','-i',file,
      // No frame limit on this output. Black frames, freezes, corruption,
      // clock endpoints and silence must be checked through the last packet.
      '-map','0:V:0','-vf',
      `scale=270:480,blackdetect=d=0.25:pix_th=0.1,freezedetect=n=-55dB:d=1.25,select='${edges}',showinfo`,
      ...(info.audio?audio:[]),'-fps_mode','passthrough','-threads','1','-f','null','-',
      ...panelArgs,
      '-map','0:V:0',...(poster?['-threads','1']:[]),...sample.args,...posterArgs
    ],undefined,sample.limit,undefined,signal);
    signal?.throwIfAborted();
    if(poster&&!(await fs.stat(poster.file)).size)throw Error('Geen miniatuur ontvangen voor deze export.');
    if(overlay.length%(270*480))throw Error('Onvolledig beeld in de watermerkcontrole.');
    // Keep dark runs across blocks. Small scans retain the original pixels
    // for diagnostics, while large scans return the same findings only.
    const runs=new Map([[12,0],[104,0]]);
    const panels=panelFile?await checkPanels(panelFile,signal,data=>{
      for(const [top,previous] of runs){
        let run=previous;
        if(run>=3)continue;
        for(let i=0;i+14400<=data.length;i+=14400){
          const panel=data.subarray(i+90*top,i+90*(top+44));
          let bright=0;
          for(const v of panel)if(v>26)bright++;
          run=bright<panel.length*.035?run+1:0;
          if(run>=3)break;
        }
        runs.set(top,run);
      }
    }):null;
    const darkPanels=[...runs].filter(([,run])=>run>=3).map(([top])=>top);
    return {log,overlay,step:sample.step,panels,darkPanels};
  }finally{
    if(panelFile)await fs.rm(panelFile,{force:true});
  }
}

module.exports={readSamples};
