const path = require('node:path');
const media = require('./media');

function number(value,min,max,label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw Error('Ongeldige waarde voor ' + label + '.');
  return value;
}

function settings(body, source, logo) {
  const operation = body.operation || 'none';
  if (!['none','blur','restore','crop'].includes(operation)) throw Error('Onbekende gebiedsbewerking.');
  let region = null;
  if (operation !== 'none') {
    if (body.authorized !== true) throw Error('Bevestig dat je dit beeld mag bewerken.');
    const {width,height,duration} = source.media;
    if (width < 32 || height < 32) throw Error('Het bronbeeld is te klein voor gebiedsbewerking.');
    const start = number(body.start,0,duration,'begin'), end = number(body.end,start,duration,'einde');
    if (end <= start) throw Error('Het einde moet na het begin liggen.');
    const w = 2 * Math.floor(number(body.width,0.01,.99,'breedte') * width / 2);
    const h = 2 * Math.floor(number(body.height,0.01,.99,'hoogte') * height / 2);
    if (w < 8 || h < 8 || w > width-4 || h > height-4) throw Error('Het gebied is te klein of ligt te dicht tegen de beeldrand.');
    if (!Array.isArray(body.frames) || !body.frames.length || body.frames.length > 32) throw Error('Gebruik 1 tot 32 positie-keyframes.');
    const inset = operation === 'restore' ? 2 : 0;
    const frames = body.frames.map(frame => ({
      time:number(frame?.time,start,end,'keyframetijd'),
      x:2*Math.round(number(frame?.x,0,1,'X') * (width-w-inset*2)/2)+inset,
      y:2*Math.round(number(frame?.y,0,1,'Y') * (height-h-inset*2)/2)+inset
    })).sort((a,b)=>a.time-b.time);
    if (frames.some((frame,index)=>index && frame.time===frames[index-1].time)) throw Error('Gebruik unieke keyframetijden.');
    region = {operation,start,end,w,h,frames};
  }
  const layer = logo && {
    file:logo.file,
    start:number(body.logoStart??0,0,source.media.duration,'logobegin'),
    end:number(body.logoEnd??source.media.duration,0,source.media.duration,'logoeinde'), x:number(body.logoX,0,1,'logo X'), y:number(body.logoY,0,1,'logo Y'),
    size:number(body.logoSize,.03,.8,'logogrootte'), opacity:number(body.logoOpacity,0,1,'logodekking')
  };
  if(layer&&layer.start>=layer.end)throw Error('Kies een geldig logobereik.');
  return {region,layer};
}

function position(frames, axis) {
  let expression = String(frames.at(-1)[axis]);
  for (let index=frames.length-2; index>=0; index--) {
    const a=frames[index], b=frames[index+1];
    expression = 'if(lt(t,'+b.time+'),'+a[axis]+'+('+ (b[axis]-a[axis])+')*max(0,t-'+a.time+')/'+(b.time-a.time)+','+expression+')';
  }
  return expression;
}

async function render(source, edits, output, signal, attribution=source) {
  const {region,layer} = edits;
  const {width,height} = source.media;
  const filters = ['[0:V:0]setpts=PTS-STARTPTS[base]'];
  let input = '[base]';
  if (region) {
    const {operation,w,h,frames,start,end} = region;
    const x = position(frames,'x'), y = position(frames,'y');
    const enable = "enable='gte(t,"+start+")*lt(t,"+end+")'";
    if (operation === 'restore') {
      filters.push(input+"delogo=x='"+x+"':y='"+y+"':w="+w+":h="+h+':'+enable+'[region]');
    } else {
      const area = 'crop='+w+':'+h+":x='"+x+"':y='"+y+"'";
      filters.push(input+'split[back][selection]');
      if (operation === 'blur') {
        filters.push('[selection]'+area+',gblur=sigma=18[patch]',
          "[back][patch]overlay=x='"+x+"':y='"+y+"':"+enable+'[region]');
      } else {
        const canvasW=width-width%2, canvasH=height-height%2;
        filters.push('[selection]'+area+',scale='+canvasW+':'+canvasH+':force_original_aspect_ratio=decrease:force_divisible_by=2,pad='+canvasW+':'+canvasH+':(ow-iw)/2:(oh-ih)/2,setsar=1[patch]',
          '[back][patch]overlay=0:0:'+enable+'[region]');
      }
    }
    input = '[region]';
  }
  if (layer) {
    const maxW=Math.max(2,Math.round(width*layer.size)), maxH=Math.max(2,Math.round(height*layer.size));
    filters.push('[1:v]scale='+maxW+':'+maxH+':force_original_aspect_ratio=decrease,format=rgba,colorchannelmixer=aa='+layer.opacity+'[logo]',
      input+'[logo]overlay=(W-w)*'+layer.x+':(H-h)*'+layer.y+":eof_action=repeat:enable='gte(t,"+layer.start+")*lt(t,"+layer.end+")'[branded]");
    input = '[branded]';
  }
  filters.push(input+'pad=ceil(iw/2)*2:ceil(ih/2)*2[out]');
  const description = ['CLIPVERSE · aparte bewerkte kopie', attribution.creator, attribution.originalUrl || attribution.url,
    region && 'Gebied: '+region.operation, layer && 'Eigen logolaag'].filter(Boolean).join(' | ').slice(0,2000);
  return media.withVideoEncoder(codec=>media.run(['-y','-i',source.file,...(layer?['-i',layer.file]:[]),
    '-filter_complex',filters.join(';'),'-map','[out]','-map','0:a:0?','-map_metadata','0','-metadata','comment='+description,
    '-metadata:s:v:0','rotate=0',...codec,'-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart',path.resolve(output)],
    undefined,undefined,undefined,signal,['mov,matroska,webm,avi','png_pipe']),signal);
}

module.exports = {settings, render};
