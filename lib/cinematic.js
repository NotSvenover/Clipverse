const fs = require('node:fs/promises');
const path = require('node:path');
const media = require('./media');
const { assTime } = media;

const musicFormats = 'wav,mp3,flac,ogg,aac,mov';
const round = value => Math.round(value * 1000) / 1000;
function number(value, min, max, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw Error(label + ' valt buiten het toegestane bereik.');
  }
  return value;
}

function measureMusic(data, rate = 8000) {
  const size = Math.floor(rate / 100);
  const energy = [];
  const flux = [];
  let previous = 0;
  for (let offset = 0; offset + size * 2 <= data.length; offset += size * 2) {
    let square = 0, change = 0;
    for (let i = offset; i < offset + size * 2; i += 2) {
      const sample = data.readInt16LE(i) / 32768;
      square += sample ** 2;
      change += (sample - previous) ** 2;
      previous = sample;
    }
    energy.push(Math.sqrt(square / size));
    flux.push(Math.sqrt(change / size) + energy.at(-1));
  }
  const onsets = [];
  for (let i = 1; i < flux.length; i++) {
    const baseline = flux.slice(Math.max(0, i - 16), i).reduce((sum, value) => sum + value, 0) / Math.min(i, 16);
    if (flux[i] - baseline < .025 || flux[i] < baseline * 1.65) continue;
    if (i - (onsets.at(-1)?.index ?? -100) < 22) continue;
    onsets.push({index: i, strength: flux[i] - baseline});
  }
  const intervals = onsets.slice(1).map((onset, i) => onset.index - onsets[i].index);
  let period = 0, matches = 0;
  for (let step = 28; step <= 100; step++) {
    const count = intervals.filter(gap => Math.abs(gap - step) <= 3).length;
    if (count > matches) { period = step; matches = count; }
  }
  const beats = matches >= 4 && matches >= intervals.length * .55
    ? onsets.filter((_, i) => [intervals[i - 1], intervals[i]].some(gap => Math.abs(gap - period) <= 3))
      .map(onset => onset.index / 100)
    : [];
  const peaks = Array.from({length: 360}, (_, i) => {
    const start = Math.floor(i * energy.length / 360);
    const end = Math.max(start + 1, Math.floor((i + 1) * energy.length / 360));
    return round(Math.max(0, ...energy.slice(start, end)));
  });
  let drop=null, best=0;
  const average=a=>a.reduce((sum,n)=>sum+n,0)/a.length;
  for(const beat of beats){
    const i=Math.round(beat*100);
    if(i<150||i+100>energy.length)continue;
    const before=average(energy.slice(i-150,i)),after=average(energy.slice(i,i+100));
    if(after>before*1.6&&after-before>.035&&after-before>best){
      best=after-before;drop=beat;
    }
  }
  const gaps=beats.slice(1).map((b,i)=>b-beats[i]).filter(g=>Math.abs(g*100-period)<=3).sort((a,b)=>a-b);
  const bpm=gaps.length?Math.round(60/gaps[Math.floor(gaps.length/2)]):null;
  return {duration: data.length / 2 / rate, peaks, beats,bpm,drop};
}

async function readMusic(file, signal, {effect=false}={}) {
  const {data} = await media.run(['-i', file, '-t', '180.1', '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1'],
    undefined, 3 * 1024 ** 2, undefined, signal, musicFormats);
  const measured = measureMusic(data);
  if (measured.duration < (effect ? .04 : 1) || measured.duration > 180) throw Error(effect ? 'Kies een geluid van 0,04 tot 180 seconden.' : 'Kies een muziektrack van 1 tot 180 seconden.');
  return measured;
}

function captionsIn(transcript, from, to) {
  return transcript.flatMap(segment => {
    if (segment.end <= from || segment.start >= to) return [];
    const words = segment.words?.filter(word => word.start >= from && word.end <= to) || [];
    if (!words.length) {
      const text = segment.text.trim().split(/\s+/);
      return text.length <= 3 && segment.start >= from && segment.end <= to ? [segment] : [];
    }
    const bursts = [];
    for (let i = 0; i < words.length;) {
      const group = [words[i++]];
      while (i < words.length && group.length < 3 && words[i].start - group.at(-1).end < .22) group.push(words[i++]);
      bursts.push({start: round(group[0].start), end: round(group.at(-1).end), text: group.map(word => word.text).join(' ')});
    }
    return bursts;
  }).slice(0, 100).map(({start,end,text}) => ({start,end,text}));
}

async function suggest(source, body, music, signal, transcriptFor) {
  const start = number(body.start, 0, source.media.duration - .35, 'Beginpunt');
  const end = number(body.end, start + .35, Math.min(start + 120, source.media.duration), 'Eindpunt');
  const transcript = await transcriptFor(start, Math.min(end, start + (music ? 16 : 30)));
  const speechEnd = transcript.filter(s => s.end > start + 4 && s.end <= start + 12)
    .sort((a,b) => Math.abs(a.end-start-7)-Math.abs(b.end-start-7))[0]?.end;
  const intro = Math.min(end, speechEnd ?? start + 7);
  const intendedDrop = start + 14.7 + (intro-start-7)*.65;
  const crossing = transcript.find(segment => segment.start<intendedDrop && segment.end>intendedDrop);
  const drop = Math.min(end, Math.max(intro+2, crossing ? crossing.end+.25 : intendedDrop));
  if (!music || end - drop < 3) {
    return {shots: [{start, end: Math.min(end,start + 30), phase:'dialogue'}],
      captions: captionsIn(transcript,start,Math.min(end,start+30)), message: music
        ? 'Selecteer meer bronmateriaal voor de montage. Een dialoogversie staat klaar.'
        : 'Zonder muziek staat een schone dialoogversie klaar. Je kunt zelf shots toevoegen.'};
  }
  const {log} = await media.run(['-ss', String(drop), '-i', source.file, '-t', String(end-drop), '-an',
    '-vf', "scale=320:-2,select='gt(scene,0.28)',showinfo", '-f', 'null', '-'],
    undefined, undefined, undefined, signal);
  const cuts = Array.from(log.matchAll(/pts_time:([\d.]+)/g), match => round(drop + Number(match[1])))
    .filter(at => at > drop + .08 && at < end - .35);
  cuts.push(end);
  const shots = [{start, end: round(intro), phase:'dialogue'}, {start:round(intro), end:round(drop), phase:'reaction'}];
  let remaining = 15.3;
  for (let i = 0; i < cuts.length - 1 && remaining >= .5 && shots.length < 15; i++) {
    const length = Math.min(1.65, remaining, cuts[i+1] - cuts[i]);
    if (length < .6) continue;
    shots.push({start:round(cuts[i]), end:round(cuts[i] + length), phase:'beat'});
    remaining -= length;
  }
  if (shots.length < 4) return {shots:[{start,end:Math.min(end,start+30),phase:'dialogue'}],
    captions:captionsIn(transcript,start,Math.min(end,start+30)),
    message:'Te weinig afzonderlijke shots gevonden. Kies zelf close-ups en ruimere shots of kies Schone dialoogknip.'};
  return {shots, captions:captionsIn(transcript,start,drop),
    message:'Voorgesteld op basis van gemeten beeldwissels binnen dit bronvenster. Controleer of alle shots bij hetzelfde onderwerp horen.'};
}

function prepare(source, body, music) {
  if (!Array.isArray(body.shots) || !body.shots.length || body.shots.length > 18) throw Error('Kies 1 tot 18 shots.');
  const shots = body.shots.map(({start,end,phase}) => {
    number(start,0,source.media.duration - .35,'Shotbegin');
    number(end,start + .35,source.media.duration,'Shoteinde');
    if (!['dialogue','reaction','beat'].includes(phase)) throw Error('Onbekende shotfase.');
    return {start,end,phase};
  });
  const selectedDuration = shots.reduce((sum, shot) => sum + shot.end - shot.start, 0);
  if (selectedDuration > 90) throw Error('Een montage mag maximaal 90 seconden duren.');
  const breakAt = shots.findIndex(shot => shot.phase === 'beat');
  const marker = music ? number(body.drop ?? 0,0,music.duration-.15,'Dropmarker') : 0;
  const drop = breakAt < 0 ? 0 : marker;
  const intensity = number(body.intensity ?? .65,0,1,'Intensiteit');
  const grade = number(body.grade ?? .75,0,1,'Kleurcorrectie');
  const captions = Array.isArray(body.captions) ? body.captions : [];
  if (captions.length > 100) throw Error('Gebruik maximaal 100 ondertitels.');
  for (const caption of captions) {
    number(caption.start,0,source.media.duration,'Ondertitelbegin');
    number(caption.end,caption.start+.04,source.media.duration,'Ondertiteleinde');
    if (typeof caption.text !== 'string' || !caption.text.trim() || caption.text.length > 80 || caption.text.trim().split(/\s+/).length > 3) throw Error('Gebruik 1 tot 3 woorden per ondertitel.');
  }
  let duration = 0, dropAt = 0, snapped = 0;
  const selectedShots = shots.map(shot => ({...shot}));
  shots.forEach((shot, index) => {
    if (index === breakAt) dropAt = duration;
    let length = shot.end - shot.start;
    if (music && body.snap && breakAt >= 0 && index >= breakAt && index < shots.length - 1) {
      const target = drop + duration - dropAt + length;
      const beat = music.beats.filter(at => at <= target && target - at <= .34 &&
        at - drop - duration + dropAt >= .65)
        .sort((a,b) => Math.abs(a-target)-Math.abs(b-target))[0];
      if (beat !== undefined) { length += beat - target; snapped++; }
    }
    shot.at = duration;
    shot.end = shot.start + length;
    duration += length;
  });
  if (duration > 90) throw Error('Met beatsnapping duurt de montage langer dan 90 seconden.');
  return {shots,selectedShots,captions,drop,marker,dropAt,duration,snapped,grade,intensity,snap:Boolean(body.snap),
    vertical:body.ratio==='vertical', music: Boolean(music), duck:body.duck!==false,
    impact:body.impact===true, mask:body.mask===true,
    warnings:[...(music && body.snap && !music.beats.length ? ['Geen betrouwbaar regelmatig beatpatroon gemeten. Shotgrenzen zijn behouden.'] : []),
      ...(music && (duration-dropAt > music.duration-drop) ? ['De track eindigt vóór het beeld. Daarna blijft alleen bronaudio over.'] : []),
      ...(!music && breakAt >= 0 ? ['Zonder muziek worden de gekozen shots zonder beatsnapping gemonteerd.'] : [])]};
}

function subtitles(plan, width, height) {
  const events = [];
  for (const shot of plan.shots) {
    if (shot.phase === 'beat') continue;
    let reactionCaption = false;
    for (const caption of plan.captions) {
      if (caption.start < shot.start - .002 || caption.end > shot.end + .002) continue;
      if (shot.phase === 'reaction' && reactionCaption) continue;
      reactionCaption = true;
      const words = caption.text.toUpperCase().replace(/[{}\\\r\n]/g,'').trim().split(/\s+/)
        .map(word => plan.mask ? word.replace(/\b(FUCK\w*|SHIT\w*|KUT\w*|TYFUS\w*|GODVERDOMME)\b/g, match => match[0] + '*'.repeat(match.length-1)) : word);
      if (events.length % 4 === 3) words[0] = '{\\c&H4040FF&}' + words[0] + '{\\c}';
      events.push('Dialogue: 0,' + assTime(shot.at + caption.start-shot.start) + ',' +
        assTime(shot.at + caption.end-shot.start) + ',Default,,0,0,0,,' + words.join(' '));
    }
  }
  return [
    '[Script Info]', 'ScriptType: v4.00+', 'PlayResX: '+width, 'PlayResY: '+height,
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Default,Arial,'+Math.max(14,Math.round(Math.min(width,height)*.033))+',&H00FFFFFF,&H00FFFFFF,&H00101010,&H00000000,-1,0,0,0,100,100,1,0,1,2,1,5,45,45,0,1',
    '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text', ...events
  ].join('\n');
}

async function render(source, music, plan, dir, signal, progress) {
  const width = plan.vertical ? 1080 : Math.max(2,Math.round(source.media.width*(source.media.sar||1)/2)*2);
  const height = plan.vertical ? 1920 : Math.max(2,Math.round(source.media.height/2)*2);
  const args = ['-y'];
  const filters = [];
  for (const [i, shot] of plan.shots.entries()) {
    const seconds = shot.end - shot.start;
    args.push('-ss',String(shot.start),'-t',String(seconds),'-i',source.file);
    const warm = shot.phase === 'beat';
    const grade = plan.grade;
    const red = (warm ? .09 : -.044)*grade;
    const blue = (warm ? -.07 : .057)*grade;
    const contrast = 1 + (warm ? .24 : .13)*grade;
    const saturation = 1 + (warm ? .17 : -.40)*grade;
    const base = `[${i}:V:0]setpts=PTS-STARTPTS,fps=30,scale=w='max(2,trunc(iw*sar/2)*2)':h=ih,setsar=1,eq=contrast=${contrast}:saturation=${saturation},colorbalance=rs=${red}:bs=${blue}`;
    const fit = `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2`;
    const impact = plan.impact && warm && (i === 0 || plan.shots[i-1].phase !== 'beat');
    if (plan.vertical) {
      const sigma = 16 + 12*plan.intensity;
      filters.push(base + `,split[b${i}][f${i}]`,
        `[b${i}]scale=270:480:force_original_aspect_ratio=increase:force_divisible_by=2,crop=270:480,gblur=sigma=${sigma},eq=brightness=-.15,scale=${width}:${height}[bg${i}]`,
        `[f${i}]${fit}[fg${i}]`,
        `[bg${i}][fg${i}]overlay=(W-w)/2:(H-h)/2:shortest=1[frame${i}]`);
    } else {
      filters.push(base + `,${fit},pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2[frame${i}]`);
    }
    const flash = impact ? `eq=brightness='${.16*plan.intensity}*max(0,1-t/0.12)':eval=frame,` : '';
    filters.push(`[frame${i}]${flash}setsar=1,format=yuv420p[v${i}]`);
    const gain = warm && music ? 1 - .22*plan.intensity : 1;
    const audio = source.media.audio ? `[${i}:a:0]asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,apad,` : 'anullsrc=r=48000:cl=stereo,';
    filters.push(audio + `atrim=duration=${seconds},volume=${gain},afade=t=in:d=0.008,afade=t=out:st=${seconds-.008}:d=0.008[a${i}]`);
  }
  const inputs = plan.shots.map((_,i) => `[v${i}][a${i}]`).join('');
  filters.push(inputs + `concat=n=${plan.shots.length}:v=1:a=1[seq][dialogue]`);
  const fade = Math.min(.38,plan.duration/3);
  filters.push(`[seq]ass=captions.ass,fade=t=out:st=${plan.duration-fade}:d=${fade}[video]`);
  let audio = '[dialogue]';
  if (music) {
    const lead = Math.min(plan.dropAt,plan.drop);
    args.push('-ss',String(plan.drop-lead),'-i',music.file);
    filters.push(`[${plan.shots.length}:a:0]asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=${.23+.40*plan.intensity},adelay=${Math.round((plan.dropAt-lead)*1000)}:all=1[track]`);
    let track = '[track]';
    if (plan.duck && source.media.audio) {
      filters.push('[dialogue]asplit[voice][side];[track][side]sidechaincompress=threshold=0.025:ratio=8:attack=18:release=280[ducked]');
      audio = '[voice]';
      track = '[ducked]';
    }
    filters.push(audio+track+'amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.94:latency=1[mixed]');
    audio = '[mixed]';
  }
  filters.push(audio + `afade=t=out:st=${plan.duration-fade}:d=${fade}[audio]`);
  await fs.writeFile(path.join(dir,'captions.ass'),subtitles(plan,width,height));
  await fs.writeFile(path.join(dir,'montage.filter'),filters.join(';\n'));
  progress();
  const result = await media.withVideoEncoder(encoder => media.run([...args,'-filter_complex_script','montage.filter',
    '-map','[video]','-map','[audio]',...encoder,'-c:a','aac','-b:a','192k','-movflags','+faststart',
    'montage.mp4'],undefined,undefined,dir,signal,music ? Array(plan.shots.length).fill(null).concat(musicFormats) : false),signal);
  return { width, height, encoder:result.encoder };
}
module.exports = {measureMusic,readMusic,suggest,prepare,render,captionsIn};
