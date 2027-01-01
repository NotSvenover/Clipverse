const ratios={'9:16':[9,16],'16:9':[16,9],'1:1':[1,1],'4:5':[4,5],'4:3':[4,3]};
function options(input,old={}){
 const choice=(key,allowed)=>[input[key],old[key]].find(v=>allowed.includes(v))??allowed[0];
 const number=(key,min,max,base)=>Math.max(min,Math.min(max,[input[key],old[key]].find(Number.isFinite)??base));
 return {outputRatio:choice('outputRatio',[...Object.keys(ratios),'original']),
 outputSize:choice('outputSize',[1080,720,1440,2160]),outputFps:choice('outputFps',[0,24,25,30,50,60]),
 bitrate:number('bitrate',0,80,0),contrast:number('contrast',.5,1.5,1),
 brightness:number('brightness',-.25,.25,0),saturation:number('saturation',0,2,1)};
}
function dimensions(clip,source){
 const {outputRatio:r,outputSize:n}=options(clip);
 if(r==='original')return [2*Math.round(source.width/2),2*Math.round(source.height/2)];
 const [x,y]=ratios[r],unit=n/Math.min(x,y);
 return [2*Math.round(unit*x/2),2*Math.round(unit*y/2)];
}
function matches(info,clip,source){
 const [w,h]=dimensions(clip,source);
 return info.width===w&&info.height===h&&(!clip.outputFps||Math.abs(info.fps-clip.outputFps)<.1);
}
function applyFilter(filter,clip,source){
 const o=options(clip),[w,h]=dimensions(clip,source);
 let graph=filter[1];
 if(o.outputRatio!=='9:16'){
  // Keep the entire source visible. Reflow ASS rather than stretching an already composited portrait.
  if(filter[0]!=='-vf'||!graph.includes('ass='))throw Error('Kies volledig beeld voor dit uitvoerformaat.');
  const fit=o.outputRatio==='original'?'scale='+w+':'+h:
   'scale='+w+':'+h+':force_original_aspect_ratio=decrease:force_divisible_by=2,pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2,setsar=1';
  graph=fit+','+graph.slice(graph.indexOf('ass='));
 }else if(w!==1080)graph=graph.replace('ass=', 'scale='+w+':'+h+',ass=');
 if(o.contrast!==1||o.brightness||o.saturation!==1)
  graph=graph.replace('ass=', 'eq=brightness='+o.brightness+':contrast='+o.contrast+':saturation='+o.saturation+',ass=');
 filter[1]=graph;
}
// libass consumes integer milliseconds. FFmpeg evaluates PTS * tb * 1000
// as double, so a frame exactly on a cue can be truncated to the preceding
// millisecond. Use one microsecond only around ASS. Restore the video clock
// before later overlays and encoding. When exporting at a different rate,
// render text on the requested frames instead of repeating burned-in words.
function subtitleClock(graph,instruction,clip){
 const {outputFps}=options(clip);
 if(!graph.includes(instruction))throw Error('Het ondertitelspoor ontbreekt in de montage.');
 // An image layer is visible on the half-open interval of the output
 // clock. Converting fps after that gate can copy the wrong edge frame
 // or consume the last composed picture at EOF. Set the rate just once
 // for the composed image, on the main branch before the first gate.
 const base=/\[layerBase\d+\];/;
 const before=outputFps&&base.test(graph);
 // The background overlay ends at the final PTS, so an fps filter after it
 // can discard the last input frame. Convert before the two branches split.
 const split='split[bg][fg]';
 const backdrop=outputFps&&clip.layout==='blur'&&graph.includes(split)&&graph.includes('[back][front]overlay=');
 const rate=before?'fps=fps='+outputFps+':start_time=0:round=up:eof_action=pass':'fps='+outputFps+':eof_action=pass';
 if(backdrop)graph=graph.replace(split,rate+','+split);
 else if(before)graph=graph.replace(base,label=>','+rate+label);
 const inline=outputFps&&!before&&!backdrop?rate+',':'';
 return graph.replace(instruction,()=>inline+'settb=AVTB,setpts=PTS+1,'+instruction+',setpts=PTS-1');
}
function encoding(clip){
 const {outputFps,bitrate}=options(clip);
 return [...(outputFps?['-r',String(outputFps)]:[]),...(bitrate?['-maxrate',bitrate+'M','-bufsize',bitrate*2+'M']:[])];
}
// Leave headroom for transients that can overshoot when AAC is decoded.
// Evaluate peaks after resampling. Limiter auto-gain must stay off.
// When the AAC decoder supplies a partial final block, loudnorm may stamp
// the last buffer using the next 100 ms boundary. An output duration limit
// then discards audible samples. Restore the sample clock, retaining onset.
const normalize='loudnorm=I=-16:TP=-2:LRA=11,asetpts=N/SR/TB+STARTPTS,';
const limiter='alimiter=limit=0.76:level=0:latency=1';
function audioPlan(clip,professional){
 const enabled=clip.normalizeAudio!==false;
 const lines=clip.captions?.filter(c=>c.start<clip.end&&c.end>clip.start)||[];
 const attack=lines.some(c=>(c.words?.[0]?.start??c.start)<clip.start+.05) ? .005 : .045;
 const tailTime=lines.some(c=>(c.words?.at(-1)?.end??c.end)>clip.end-.12) ? .008 : .09;
 const fade=professional&&clip.preset!=='original'&&!clip.sourceAudio?
  'afade=t=in:d='+attack+',afade=t=out:st='+Math.max(0,clip.end-clip.start-tailTime)+':d='+tailTime:'anull';
 const before=clip.denoise?'afftdn=nf=-28,':'';
 const tail=fade+(enabled?',aresample=48000,'+limiter:'');
 return {filter:before+(enabled?normalize:'')+tail,fallback:before+tail,codec:['-c:a','aac','-b:a','256k','-ar','48000']};
}
module.exports={options,dimensions,matches,applyFilter,subtitleClock,encoding,audioPlan,limiter,normalize};
