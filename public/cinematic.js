const cinematicStudio = (() => {
  const view = $('#cinematic');
  const field = name => $('#cin' + name);
  const video = field('Before');
  const list = field('Shots');
  const status = field('Status');
  const wave = field('Wave');
  const phases = {dialogue:'Dialoog',reaction:'Reactie',beat:'Beatshot'};
  let tracks = [], renders = [], shots = [], currentSource, watch, previewEnd, busy, lastReport;
  const seconds = value => String(Math.round(value * 1000) / 1000);
  const music = () => tracks.find(item => item.id === field('Music').value);
  const selectedRender = () => renders.find(item => item.id === field('History').value);
  const setStatus = message => { status.textContent = message || ''; };
  const course = (message, action) => async event => {
    event?.preventDefault();
    if (busy) return;
    busy = true;
    try {
      if (message) setStatus(message);
      await action(event);
    } catch (problem) {
      setStatus(problem.message);
    } finally {busy = false;}
  };
  function optionsFor(element, options, placeholder, preferred = element.value){
    const html = '<option value="">' + placeholder + '</option>' + options.map(({id,name}) =>
      '<option value="' + esc(id) + '">' + esc(name) + '</option>').join('');
    if (element.rendered !== html) {
      element.innerHTML = html;
      element.rendered = html;
    }
    element.value = options.some(item => item.id === preferred) ? preferred : '';
  }
  function selectSource(id) {
    const item = source(id);
    if (!item || currentSource === item.id) return;
    currentSource = item.id;
    field('Source').value = id;
    video.setAttribute('src','/api/sources/' + id + '/video');
    field('Start').max = field('End').max = item.media.duration;
    field('Start').value = 0;
    field('End').value = Math.min(60,item.media.duration);
    field('Captions').value = '';
    previewEnd = undefined;
    shots = [];
    showShots();
  }
  function open(id) {
    location.hash = 'cinematic';
    refreshView();
    if (id) selectSource(id);
    void loadTracks().catch(problem => setStatus(problem.message));
  }
  async function loadTracks(preferred) {
    tracks = await api('/api/cinematic/music');
    optionsFor(field('Music'),tracks,'Zonder muziek',preferred);
    selectTrack(preferred ? 0 : Number(field('Drop').value));
  }
  function selectTrack(drop = 0) {
    const track = music(), audio = field('Audio');
    const url = track && '/api/cinematic/music/' + track.id;
    if (url && audio.getAttribute('src') !== url) audio.setAttribute('src',url);
    if (!url && audio.hasAttribute('src')) { audio.removeAttribute('src'); audio.load(); }
    audio.hidden = !track;
    field('Drop').max = field('DropSlider').max = track ? Math.floor((track.duration-.15)*1000)/1000 : 0;
    for (const key of ['Drop','DropSlider','Snap','Duck','Listen']) field(key).disabled = !track;
    const detect=field('DetectDrop');
    if(detect){
      detect.disabled=!Number.isFinite(track?.drop);
      detect.textContent=detect.disabled?'Geen duidelijke drop':'Gebruik drop rond '+seconds(track.drop)+' s';
      detect.onclick=()=>setDrop(track.drop);
    }
    field('SnapDrop').disabled = !track?.beats.length;
    field('Beats').textContent = track ? (track.beats.length
      ? (track.bpm?'≈ '+track.bpm+' BPM · ':'')+track.beats.length + ' regelmatige aanslagen gemeten in ' + seconds(track.duration) + ' s.'
      : 'Geen betrouwbaar regelmatig beatpatroon gemeten. Plaats de drop op gehoor en kies de shots handmatig.')
      : 'Zonder track is alleen bronaudio hoorbaar.';
    setDrop(drop);
  }
  function drawWave() {
    const context = wave.getContext('2d');
    if (!context) return;
    const {width,height} = wave;
    context.fillStyle = '#171a24';
    context.fillRect(0,0,width,height);
    const track = music();
    if (!track) return;
    const step = width / track.peaks.length;
    context.fillStyle = '#a4b8ff';
    track.peaks.forEach((value,i) => {
      const amplitude = Math.min(1,Math.sqrt(value)) * (height-10);
      context.fillRect(i*step,(height-amplitude)/2,Math.max(1,step-1),amplitude);
    });
    context.fillStyle = '#d4c197';
    for (const beat of track.beats) context.fillRect(width*beat/track.duration,height-12,1,12);
    context.fillStyle = '#ff655f';
    context.fillRect(Math.min(width-2,width*Number(field('Drop').value)/track.duration),0,2,height);
  }
  function setDrop(value) {
    const drop = Math.max(0,Math.min(Number(field('Drop').max)||0,value||0));
    field('Drop').value = field('DropSlider').value = seconds(drop);
    drawWave();
  }
  function showShots() {
    list.innerHTML = shots.map(({start,end,phase,framing},i) => '<li>'+(framing?'<small>'+esc(framing)+'</small>':'')+'<div class="cinematicShot">' +
      '<label>Vanaf (s)<input type="number" step=".001" min="0" data-field="start" value="' + start + '"></label>' +
      '<label>Tot (s)<input type="number" step=".001" min="0" data-field="end" value="' + end + '"></label>' +
      '<label>Fase<select data-field="phase">' + Object.entries(phases).map(([key,label]) =>
        '<option value="' + key + '"' + (key===phase?' selected':'') + '>' + label + '</option>').join('') + '</select></label>' +
      '<div class="actions"><button data-shot="play">Bekijk bronshot</button><button data-shot="replace">Vervang door bronvenster</button>' +
      '<button data-shot="up" aria-label="Shot omhoog"' + (i===0?' disabled':'') + '>↑</button>' +
      '<button data-shot="down" aria-label="Shot omlaag"' + (i===shots.length-1?' disabled':'') + '>↓</button>' +
      '<button data-shot="repeat">Herhaal</button><button data-shot="remove">Verwijder</button></div></div></li>').join('');
    showDuration();
  }
  function showDuration() {
    const total = shots.reduce((sum,shot) => sum + shot.end-shot.start,0);
    const first = shots.findIndex(shot => shot.phase === 'beat');
    const at = first < 0 ? null : shots.slice(0,first).reduce((sum,shot) => sum+shot.end-shot.start,0);
    field('Duration').textContent = shots.length + ' shot(s) · ' + seconds(total) + ' s vóór beatsnapping' +
      (at === null ? '' : ' · drop in montage op ' + seconds(at) + ' s');
  }
  function range() {
    const start = field('Start').valueAsNumber, end = field('End').valueAsNumber;
    if (!currentSource) throw Error('Kies eerst een videobron.');
    if (!(start>=0 && end>=start+.35 && end<=source(currentSource).media.duration)) throw Error('Kies een geldig bronbereik.');
    return {start,end};
  }
  function setCaptions(captions) {
    field('Captions').value = captions.map(caption =>
      seconds(caption.start) + '–' + seconds(caption.end) + ' | ' + caption.text).join('\n');
  }
  function readCaptions() {
    return field('Captions').value.split('\n').map(line => line.trim()).filter(Boolean).map(line => {
      const match = /^(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)\s*\|\s*(.+)$/.exec(line);
      if (!match) throw Error('Gebruik per ondertitel: 1.2–2.1 | DIT IS HET');
      return {start:Number(match[1].replace(',','.')),end:Number(match[2].replace(',','.')),text:match[3]};
    });
  }
  function showResult() {
    const job = selectedRender(), after = field('After'), link = field('Download');
    const done = job?.status === 'done';
    const url = done ? '/api/cinematic/renders/' + job.id : '';
    if (url && after.getAttribute('src') !== url+'/video') after.setAttribute('src',url+'/video');
    if (!url && after.hasAttribute('src')) {after.removeAttribute('src');after.load();}
    after.hidden = link.hidden = !done;
    if (done) link.href = url+'/download';
    field('Load').disabled = !job;
    field('Result').textContent = job ? (done
      ? seconds(job.result.duration) + ' s · ' + job.result.width + ' × ' + job.result.height + ' · ' + job.plan.snapped + ' shotgrenzen op gemeten beats'
      : job.error || job.stage) + (job.plan.warnings.length ? ' · ' + job.plan.warnings.join(' ') : '') : 'Render een controlepreview om beeld en mix te vergelijken.';
  }
  function refreshView() {
    if (!state?.sources || view.hidden && location.hash!=='#cinematic') return;
    optionsFor(field('Source'),state.sources,'Kies een opgeslagen bron',currentSource);
    if (!currentSource && state.sources.length) selectSource(state.sources[0].id);
    renders = state.jobs.filter(job => job.type==='cinematic');
    const history = field('History');
    optionsFor(history,renders.map(job => ({id:job.id,name:when(job.created)+' · '+job.title+' · '+statuses[job.status]})),
      'Kies een versie',watch || history.value || renders[0]?.id);
    const job = renders.find(item=>item.id===watch) || selectedRender();
    const activeJob = job && ['queued','running'].includes(job.status);
    field('Cancel').hidden = !activeJob;
    field('Progress').hidden = !activeJob;
    if (activeJob) field('Progress').value = job.progress ?? 0;
    if (watch && job && lastReport !== job.stage) {
      lastReport = job.stage;
      setStatus(job.error || job.stage);
    }
    if (watch && job && !activeJob) watch = undefined;
    showResult();
  }
  $('#openCinematic').onclick = () => {$('#originVideo').pause(); open(prepared);};
  window.addEventListener('hashchange',()=>{if(location.hash==='#cinematic')open();});
  if(location.hash==='#cinematic')open();
  field('Source').onchange = () => {
    if (field('Source').value) selectSource(field('Source').value);
    else if (currentSource) field('Source').value = currentSource;
  };
  field('SetIn').onclick = () => {field('Start').value=seconds(video.currentTime);};
  field('SetOut').onclick = () => {field('End').value=seconds(video.currentTime);};
  field('Music').onchange = () => selectTrack();
  field('Upload').onsubmit = course('Muziek decoderen en aanslagen meten…',async()=>{
    const track = await api('/api/cinematic/music',{method:'POST',body:new FormData(field('Upload'))});
    await loadTracks(track.id);
    field('Upload').reset();
    setStatus('Track geladen. Zet de dropmarker op het gewenste accent.');
  });
  field('Drop').onchange = field('DropSlider').oninput = event => setDrop(event.target.valueAsNumber);
  wave.onclick = event => {if(music())setDrop(event.offsetX/wave.clientWidth*music().duration);};
  field('Listen').onclick = course('',async()=>{
    const audio = field('Audio');
    audio.currentTime = Math.max(0,Number(field('Drop').value)-2);
    await audio.play();
  });
  field('SnapDrop').onclick = () => {
    const target = Number(field('Drop').value);
    if (music()?.beats.length) setDrop([...music().beats].sort((a,b)=>Math.abs(a-target)-Math.abs(b-target))[0]);
  };
  const suggestion = clean => course('Bronvenster analyseren…',async()=>{
    const {start,end} = range();
    const cutEnd = clean ? Math.min(end,start+30) : end;
    const draft = await post('/api/cinematic/suggest',{sourceId:currentSource,musicId:clean?'':music()?.id,
      start,end:cutEnd,asr:field('Asr').checked,framing:field('Framing').checked && !clean});
    if (clean) {
      field('Music').value='';
      selectTrack();
      field('Grade').value=0;
      field('Impact').checked=false;
    }
    shots = draft.shots;
    setCaptions(draft.captions);
    showShots();
    const captionInfo = draft.captionWarning || (!draft.captions.length ? ' Voeg ondertitels met brontijd toe of gebruik Whisper.' : '');
    setStatus((clean ? 'Schone dialoogknip staat klaar.' : draft.message) + ' ' + captionInfo);
  });
  field('Suggest').onclick = suggestion(false);
  field('Clean').onclick = suggestion(true);
  field('Add').onclick = course('',()=>{
    if(shots.length>=18)throw Error('Gebruik maximaal 18 shots.');
    shots.push({...range(),phase:shots.length?'beat':'dialogue'});
    showShots();
  });
  list.oninput = event => {
    const key = event.target.dataset.field;
    if (!key) return;
    const i = Array.from(list.children).indexOf(event.target.closest('li'));
    shots[i][key] = key==='phase' ? event.target.value : event.target.valueAsNumber;
    if(key!=='phase')delete shots[i].framing;
    showDuration();
  };
  const shotAction = course('',async event=>{
    const action = event.target.dataset.shot;
    if (!action) return;
    const row = event.target.closest('li');
    const i = [...list.querySelectorAll('li')].indexOf(row);
    if (i<0) throw Error('Open het shot opnieuw.');
    if (action==='play') {
      video.currentTime = shots[i].start;
      previewEnd = shots[i].end;
      field('After').pause();
      await video.play();
      return;
    }
    if (action==='remove') shots.splice(i,1);
    if (action==='replace') shots[i]={...range(),phase:shots[i].phase};
    if (action==='repeat') {
      if(shots.length>=18)throw Error('Gebruik maximaal 18 shots.');
      shots.splice(i+1,0,{...shots[i]});
    }
    if (action==='up' || action==='down') {
      const j = i+(action==='up'?-1:1);
      [shots[i],shots[j]] = [shots[j],shots[i]];
    }
    showShots();
  });
  list.onclick = event => {if(event.target.dataset.shot)return shotAction(event);};
  video.ontimeupdate = () => {
    if (previewEnd!==undefined && video.currentTime>=previewEnd) {previewEnd=undefined;video.pause();}
  };
  field('After').onplay=()=>video.pause();
  video.onplay=()=>field('After').pause();
  field('History').onchange = () => {watch=undefined;refreshView();};
  field('Load').onclick = course('',()=>{
    const job = selectedRender();
    if (!job) return;
    selectSource(job.sourceId);
    field('Music').value = job.musicId || '';
    selectTrack(job.plan.marker ?? job.plan.drop);
    shots = (job.plan.selectedShots || job.plan.shots).map(shot=>({...shot}));
    setCaptions(job.plan.captions);
    for(const key of ['snap','duck','impact','mask']) field(key[0].toUpperCase()+key.slice(1)).checked = job.plan[key];
    field('Ratio').value = job.plan.vertical ? 'vertical' : 'original';
    field('Grade').value=job.plan.grade;
    field('Intensity').value=job.plan.intensity;
    showShots();
    setStatus('Montage geladen. Render opnieuw om je aanpassingen te bekijken.');
  });
  field('Render').onclick = course('Montage inplannen…',async()=>{
    if (!currentSource) throw Error('Kies eerst een bron.');
    const job = await post('/api/cinematic/renders',{sourceId:currentSource,musicId:music()?.id,shots,
      captions:readCaptions(),drop:+field('Drop').value,snap:field('Snap').checked,duck:field('Duck').checked,
      impact:field('Impact').checked,mask:field('Mask').checked,ratio:field('Ratio').value,
      intensity:+field('Intensity').value,grade:+field('Grade').value});
    watch=job.id;
    lastReport=undefined;
    await refresh();
  });
  field('Cancel').onclick = course('',async()=>{
    const job = renders.find(item=>item.id===watch) || selectedRender();
    if (job) await post('/api/jobs/'+job.id+'/cancel',{});
    await refresh();
  });
  return {refresh:refreshView};
})();
