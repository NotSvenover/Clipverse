const cinematicStudio = (() => {
  const view = $('#cinematic');
  const field = name => $('#cin' + name);
  const video = field('Before');
  const list = field('Shots');
  const status = field('Status');
  const wave = field('Wave');
  const audio = field('Audio');
  audio.insertAdjacentHTML('beforebegin','<div id="cinPlayback" class="actions" hidden>' +
    '<button type="button" id="cinAnalyze">Ritme opnieuw meten</button><small id="cinRhythmStatus" role="status"></small></div>');
  field('Playback').prepend(audio);
  field('SnapDrop').insertAdjacentHTML('afterend','<button type="button" id="cinSnapAccent"></button>');
  field('SnapDrop').parentElement.insertAdjacentHTML('afterend','<details id="cinMoments" hidden>' +
    '<summary>Alle meetpunten beluisteren</summary><div class="actions">' +
    '<select id="cinMoment" aria-label="Meetpunt op de track"></select>' +
    '<button type="button" id="cinListenMoment">Beluister meetpunt</button>' +
    '<button type="button" id="cinUseMoment">Zet marker hier</button></div></details>');
  wave.setAttribute('aria-label','Muziekgolfvorm met accenten bovenaan, beats onderaan en de dropmarker');
  wave.setAttribute('aria-describedby','cinBeats');
  const phases = {dialogue:'Dialoog',reaction:'Reactie',beat:'Beatshot'};
  let tracks = [], renders = [], shots = [], currentSource, watch, previewEnd, busy, lastReport;
  const markers = new Map();
  let trackRequest = 0, selection = 0, analyzing, audition;
  let beats = [], accents = [], transitions = [];
  const seconds = value => String(Math.round(value * 1000) / 1000);
  const atTime = value => seconds(value).replace('.',',') + ' s';
  const music = () => tracks.find(item => item.id === field('Music').value);
  const selectedRender = () => renders.find(item => item.id === field('History').value);
  const setStatus = message => { status.textContent = message || ''; };
  const course = (message, action) => async event => {
    event?.preventDefault();
    if (busy) return;
    busy = true;
    field('Analyze').disabled = true;
    try {
      if (message) setStatus(message);
      await action(event);
    } catch (problem) {
      setStatus(problem.message);
    } finally {
      busy = false;
      field('Analyze').disabled = !music();
    }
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
  async function loadTracks(preferred, requestedAt = selection) {
    const request = ++trackRequest;
    const result = await api('/api/cinematic/music');
    if (request !== trackRequest) return;
    tracks = result.filter(track=>!track.effectId);
    optionsFor(field('Music'),tracks,'Zonder muziek',requestedAt === selection ? preferred : undefined);
    selectTrack();
  }
  function selectTrack(drop = markers.get(music()?.id) ?? 0) {
    selection++;
    const track = music();
    const url = track && '/api/cinematic/music/' + track.id;
    if (audio.getAttribute('src') !== url) {
      stopAudition();
      field('Moments').open = false;
    }
    if (url && audio.getAttribute('src') !== url) audio.setAttribute('src',url);
    if (!url && audio.hasAttribute('src')) { audio.removeAttribute('src'); audio.load(); }
    field('Playback').hidden = audio.hidden = !track;
    field('Analyze').disabled = !!busy || !track;
    field('RhythmStatus').textContent = track && analyzing === track.id ? 'Ritme meten…' : '';
    field('Drop').max = field('DropSlider').max = track ? Math.max(0,Math.floor((track.duration-.15)*1000)/1000) : 0;
    for (const key of ['Drop','DropSlider','Snap','Duck','Listen']) field(key).disabled = !track;
    showRhythm();
    setDrop(drop);
  }
  function showRhythm() {
    const track = music();
    // The renderer reserves the final 150 ms. Never advertise a snap that
    // would silently move the marker to a different instant at that edge.
    const usable = at => Number.isFinite(at) && at >= 0 && at <= Number(field('Drop').max);
    beats = (track?.beats || []).filter(usable);
    accents = (track?.accents || []).filter(item => usable(item?.at));
    transitions = (track?.transitions || []).filter(item => usable(item?.at) && ['drop','release'].includes(item.kind));
    const detect = field('DetectDrop');
    detect.disabled = detect.hidden = !usable(track?.drop);
    detect.textContent = detect.hidden ? 'Geen duidelijke drop' : 'Naar drop · ' + atTime(track.drop);
    const group = (name,items,label) => items.length ? '<optgroup label="'+name+'">' +
      items.map(item => {
        const at = item.at ?? item;
        const kind = label || (item.kind === 'drop' ? 'Drop' : 'Rustiger');
        return '<option value="'+at+'">'+kind+' · '+atTime(at)+'</option>';
      }).join('') + '</optgroup>' : '';
    const html = group('Overgangen',transitions) + group('Beats',beats,'Beat') + group('Accenten',accents,'Accent');
    if (field('Moment').rendered !== html) {
      if (audition?.button === field('ListenMoment')) stopAudition();
      field('Moment').innerHTML = html;
      field('Moment').rendered = html;
    }
    field('Moments').hidden = !html;
    const info = [];
    if (track?.bpm && beats.length) info.push('≈ ' + track.bpm + ' BPM');
    if (beats.length) info.push(beats.length === 1 ? '1 beat onderaan' : beats.length+' beats onderaan');
    if (accents.length) info.push(accents.length === 1 ? '1 accent bovenaan' : accents.length+' accenten bovenaan');
    if (transitions.length) info.push(transitions.length === 1 ? '1 overgang' : transitions.length+' overgangen');
    field('Beats').textContent = !track ? 'Zonder track is alleen bronaudio hoorbaar.' :
      info.join(' · ') || (track.rhythmVersion >= 2 ? 'Geen duidelijk ritme gemeten. Plaats de marker op gehoor.' :
        'Geen beats opgeslagen. Meet het ritme opnieuw of plaats de marker op gehoor.');
  }
  function showNearest(button, points, label, target) {
    let nearest;
    for (const point of points) {
      const at = point.at ?? point;
      if (nearest === undefined || Math.abs(target-at) < Math.abs(target-nearest)) nearest = at;
    }
    button.disabled = button.hidden = nearest === undefined;
    button.textContent = nearest === undefined ? label : label + ' · ' + atTime(nearest);
    button.onclick = () => placeMarker(nearest);
  }
  function placeMarker(at) {
    if (!Number.isFinite(at)) return;
    setDrop(at);
    if (!analyzing) field('RhythmStatus').textContent = 'Dropmarker op ' + atTime(at) + '.';
  }
  function drawWave() {
    const context = wave.getContext('2d');
    if (!context) return;
    const {width,height} = wave;
    context.fillStyle = '#171a24';
    context.fillRect(0,0,width,height);
    const track = music();
    if (!track) return;
    const peaks = track.peaks || [];
    const step = width / (peaks.length || 1);
    context.fillStyle = '#a4b8ff';
    peaks.forEach((value,i) => {
      const amplitude = Math.min(1,Math.sqrt(value)) * (height-30);
      context.fillRect(i*step,(height-amplitude)/2,Math.max(1,step-1),amplitude);
    });
    const x = at => Math.round(width*at/track.duration);
    context.fillStyle = '#d4c197';
    for (const beat of beats) context.fillRect(x(beat),height-12,1,12);
    context.fillStyle = '#c4a4ff';
    for (const accent of accents) context.fillRect(x(accent.at),0,1,4+8*accent.strength);
    for (const change of transitions) {
      context.fillStyle = change.kind === 'drop' ? '#60ebd2' : '#89c8ff';
      context.fillRect(x(change.at),0,2,height);
      context.fillRect(x(change.at)-3,change.kind === 'drop'?0:height-4,8,4);
    }
    context.fillStyle = '#ff655f';
    context.fillRect(Math.min(width-2,width*Number(field('Drop').value)/track.duration),0,2,height);
  }
  function updateMarker() {
    const value = Number(field('Drop').value);
    field('DropSlider').setAttribute('aria-valuetext',atTime(value));
    showNearest(field('SnapDrop'),beats,'Naar beat',value);
    showNearest(field('SnapAccent'),accents,'Naar accent',value);
    drawWave();
  }
  function setDrop(value) {
    const drop = Math.max(0,Math.min(Number(field('Drop').max)||0,value||0));
    if (!analyzing) field('RhythmStatus').textContent = '';
    if (audition?.button === field('Listen')) stopAudition();
    field('Drop').value = field('DropSlider').value = seconds(drop);
    if (music()) markers.set(music().id,drop);
    updateMarker();
  }
  function stopAudition() {
    if (!audition) return;
    audition.button.textContent = audition.label;
    audition = undefined;
    audio.pause();
  }
  async function listen(button, at) {
    const stopping = audition?.button === button;
    stopAudition();
    if (stopping || !music()) return;
    const current = audition = {button,label:button.textContent,end:at+2};
    button.textContent = 'Stop met luisteren';
    try {
      audio.currentTime = Math.max(0,at-2);
      await audio.play();
    } catch {
      if (current !== audition) return;
      stopAudition();
      field('RhythmStatus').textContent = 'Beluisteren mislukt. Controleer het lokale audiobestand.';
    }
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
    const requestedAt = selection;
    const track = await api('/api/cinematic/music',{method:'POST',body:new FormData(field('Upload'))});
    await loadTracks(track.id, requestedAt);
    field('Upload').reset();
    setStatus(music()?.id === track.id ? 'Track geladen. Zet de dropmarker op het gewenste accent.' : 'Track toegevoegd aan de lijst.');
  });
  field('Analyze').onclick = course('',async()=>{
    const track = music();
    if (!track) return;
    analyzing = track.id;
    const note = field('RhythmStatus');
    note.textContent = 'Ritme meten…';
    try {
      const result = await post('/api/cinematic/music/'+encodeURIComponent(track.id)+'/analyze',{});
      if (result?.id !== track.id || !(result.rhythmVersion >= 2) ||
        ![result.beats,result.accents,result.transitions].every(Array.isArray)) throw Error('Onvolledige ritmemeting.');
      // Discard older list requests, then replace only this track's data.
      // An in-flight analysis must never reopen a draft or select a track.
      trackRequest++;
      tracks = tracks.map(item => item.id === track.id ? result : item);
      if (music()?.id !== track.id) return;
      showRhythm();
      updateMarker();
      note.textContent = 'Ritme gemeten. Je marker en shots zijn behouden.';
    } catch (problem) {
      if (music()?.id === track.id) note.textContent = 'Meten mislukt. ' + problem.message;
    } finally { analyzing = undefined; }
  });
  field('Drop').onchange = field('DropSlider').oninput = event => setDrop(event.target.valueAsNumber);
  wave.onclick = event => {if(music())setDrop(event.offsetX/wave.clientWidth*music().duration);};
  field('DetectDrop').onclick = () => placeMarker(music()?.drop);
  field('UseMoment').onclick = () => placeMarker(Number(field('Moment').value));
  field('Listen').onclick = () => listen(field('Listen'),Number(field('Drop').value));
  field('ListenMoment').onclick = () => listen(field('ListenMoment'),Number(field('Moment').value));
  field('Moment').onchange = stopAudition;
  audio.onpause = () => {if (audio.paused) stopAudition();};
  audio.ontimeupdate = () => {
    if (audition && audio.currentTime >= audition.end) stopAudition();
  };
  const suggestion = clean => course('Bronvenster analyseren…',async()=>{
    const {start,end} = range();
    const draftKey = () => JSON.stringify([currentSource,music()?.id,shots,field('Captions').value]);
    const before = draftKey();
    const cutEnd = clean ? Math.min(end,start+30) : end;
    const draft = await post('/api/cinematic/suggest',{sourceId:currentSource,musicId:clean?'':music()?.id,
      start,end:cutEnd,asr:field('Asr').checked,framing:field('Framing').checked && !clean});
    if (before !== draftKey()) {
      setStatus('Je montage is intussen gewijzigd. Je wijzigingen zijn behouden.');
      return;
    }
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
  audio.onplay=()=>{video.pause();field('After').pause();};
  field('After').onplay=()=>{video.pause();audio.pause();};
  video.onplay=()=>{field('After').pause();audio.pause();};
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
