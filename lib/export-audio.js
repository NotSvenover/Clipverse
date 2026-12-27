'use strict';
// A single pass over the first delivered track, alongside the overlay samples.
// These local measurements do not certify dialogue clarity, lip sync, or reach.
const quietFilter='silencedetect=n=-43dB:d=1.5';
function output(duration){
 const edges="aselect='lt(t,0.12)+gt(t,"+Math.max(0,duration-.35)+")'";
 return ['-map','0:a:0','-vn','-af',[quietFilter,'ebur128=peak=true:framelog=verbose',edges,'ashowinfo'].join(','),
  '-threads','1','-f','null','-'];
}

function measure(log,duration){
 if(!(duration>0&&Number.isFinite(duration)))return null;
 // Only trust the terminal filter report, never a metadata tag or a live reading.
 const reports=log.split(/^\[Parsed_ebur128_\d+ @ (?:0x)?[a-f\d]+\] Summary:\s*$/im);
 if(reports.length===1)return null;
 const summary=reports.at(-1);
 const level=/^\s*Integrated loudness:\s*I:\s*(-?\d+(?:\.\d+)?) LUFS\s*$/m.exec(summary);
 const peak=/^\s*True peak:\s*Peak:\s*(-inf|-?\d+(?:\.\d+)?) dBFS\s*$/m.exec(summary);
 if(!level||!peak||!Number.isFinite(+level[1]))return null;
 const silent=peak[1]==='-inf';
 if(!silent&&!Number.isFinite(+peak[1]))return null;
 const intervals=[];
 if(!silent)for(const m of log.matchAll(/^\[silencedetect @ (?:0x)?[a-f\d]+\] silence_end: (-?[\d.e+-]+) \| silence_duration: ([\d.e+-]+)\s*$/gim)){
  const end=Math.min(duration,+m[1]),start=Math.max(0,+m[1]-Number(m[2]));
  if(Number.isFinite(+m[1])&&Number.isFinite(+m[2])&&+m[2]>=1.5&&end>start){
   intervals.push({start:Math.floor(start*1000)/1000,end:Math.min(duration,Math.ceil(end*1000)/1000)});
  }
 }
 const times=Array.from(log.matchAll(/^\[Parsed_ashowinfo_\d+ @ (?:0x)?[a-f\d]+\] .*?\bpts_time:(-?[\d.e+-]+)\s/gim),m=>Number(m[1])).filter(Number.isFinite);
 if(!times.length)return null;
 return {silent,lufs:silent||+level[1]<=-70?null:Number(level[1]),peak:silent?null:Number(peak[1])||0,
  headUnconfirmed:times[0]>.15,tailUnconfirmed:times.at(-1)<duration-.35,quiet:intervals};
}

function cautions(sound){
 if(!sound)return ['Audiometing mislukt. Beluister de export zelf.'];
 if(sound.silent)return ['Het audiospoor is volledig stil. Controleer de mix.'];
 const notes=[];
 if(sound.peak>=0)notes.push('Audiopiek op of boven 0 dBTP. Luister naar mogelijke vervorming.');
 if(sound.headUnconfirmed)notes.push('Audio aan het begin niet bevestigd. Controleer de eerste woorden.');
 if(sound.tailUnconfirmed)notes.push('Audio aan het einde niet bevestigd. Controleer de laatste woorden.');
 return notes;
}
module.exports={output,measure,cautions,quietFilter};
