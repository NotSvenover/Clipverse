const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const network = require('./network-budget').createBudget();

const GiB = 1024 ** 3;
const defaults = {skipBreaks:true, mode:'balanced', reserveGiB: 5, maxStorageGiB: 0, cpuThreads: Math.min(4, os.availableParallelism()), gpu: false, channels: 3, bufferMinutes: 10, gamingMode:false, networkMbps:25};
function validate(input) {
  const values = {...defaults, ...input};
  for (const [key, min, max] of [
    ['reserveGiB', .1, Number.MAX_SAFE_INTEGER], ['maxStorageGiB', 0, Number.MAX_SAFE_INTEGER],
    ['cpuThreads', 1, os.availableParallelism()], ['channels', 1, 64], ['bufferMinutes', 3, 60],
    ['networkMbps', 1, 1000]
  ]) {
    if (!Number.isFinite(values[key]) || values[key] < min || values[key] > max ||
        (['cpuThreads', 'channels', 'bufferMinutes'].includes(key) && !Number.isInteger(values[key]))) {
      throw Error('Ongeldige instelling: ' + key);
    }
  }
  if(!['eco','balanced','performance','quality'].includes(values.mode))throw Error('Onbekende prestatiemodus.');
  if(typeof values.skipBreaks!=='boolean')throw Error('Ongeldige reclame-instelling.');
  if (typeof values.gpu !== 'boolean') throw Error('Kies of GPU-versnelling is toegestaan.');
  if (typeof values.gamingMode !== 'boolean') throw Error('Kies of de gamemodus aanstaat.');
  return Object.fromEntries(Object.keys(defaults).map(key => [key, values[key]]));
}

// A restart under a different affinity mask must not make a valid studio
// inaccessible. Limit only the runtime copy. New limits are still validated.
function restoreSettings(saved) {
  if (!Number.isSafeInteger(saved?.cpuThreads)) return validate(saved);
  return validate({...saved, cpuThreads: Math.min(saved.cpuThreads, os.availableParallelism())});
}

function updateSettings(previous, changes) {
  const runtime = validate({...restoreSettings(previous), ...changes});
  const keep = previous?.cpuThreads > runtime.cpuThreads && !Object.hasOwn(changes ?? {}, 'cpuThreads');
  return {runtime, saved: keep ? {...runtime, cpuThreads: previous.cpuThreads} : runtime};
}

function effective(settings) {
  return settings.gamingMode ? {...settings, mode:'eco', cpuThreads:Math.min(2, settings.cpuThreads), gpu:false} : settings;
}

function retryDelay(failures, random = Math.random) {
  const max = Math.min(30000, 4000 * 2 ** Math.min(3, Math.max(0, failures - 1)));
  return Math.round(max * (.75 + random() / 4));
}

// Sample only when the budget is checked. Never run a GPU utility or an
// external bandwidth probe to decide whether to start another capture.
function cpuMeter(read = os.cpus) {
  let previous;
  return () => {
    let total = 0, idle = 0;
    for (const {times} of read()) {
      idle += times.idle;
      for (const time of Object.values(times)) total += time;
    }
    const last = previous;
    previous = {total,idle};
    if (!last || total<=last.total || idle<last.idle) return null;
    return Math.max(0, Math.round(100*(1-(idle-last.idle)/(total-last.total))));
  };
}

function storage(root, settings) {
  function usage(dir, links = new Set()) {
    return fs.readdirSync(dir, {withFileTypes: true}).reduce((total, entry) => {
      const file = path.join(dir, entry.name);
      try {
        if (entry.isDirectory()) return total + usage(file, links);
        if (!entry.isFile()) return total;
        const stat = fs.statSync(file, {bigint:true});
        // The rolling buffer and the retained source can point to the same file.
        if (stat.nlink > 1n && stat.ino) {
          const key = stat.dev + ':' + stat.ino;
          if (links.has(key)) return total;
          links.add(key);
        }
        return total + Number(stat.size);
      } catch (error) {
        if (!['ENOENT', 'EACCES', 'EPERM'].includes(error.code)) throw error;
        return total;
      }
    }, 0);
  }
  let usedBytes = 0, measuredAt = -Infinity;
  // Keep the UI's slow tree traversal out of recording and playback. Only
  // authoritative measurements can enforce a user-configured storage limit.
  let meter=null,pending,refreshAt=0,epoch=0;
  async function measure(){
    const stack=[root],seen=new Set();
    let bytes=0;
    const unavailable=e=>['ENOENT','EACCES','EPERM','ENOTDIR'].includes(e.code);
    while(stack.length){
      const current=stack.pop();
      let entries;
      try{entries=await fs.promises.readdir(current,{withFileTypes:true})}
      catch(error){if(current!==root&&unavailable(error))continue;throw error}
      for(let i=0;i<entries.length;i+=6){
        await Promise.all(entries.slice(i,i+6).map(async entry=>{
          const file=path.join(current,entry.name);
          if(entry.isDirectory())return stack.push(file);
          if(!entry.isFile())return;
          let s;
          try{s=await fs.promises.lstat(file,{bigint:true})}
          catch(error){if(unavailable(error))return;throw error}
          if(!s.isFile())return;
          if(s.nlink>1n&&s.ino){
            const key=s.dev+':'+s.ino;
            if(seen.has(key))return;
            seen.add(key);
          }
          bytes+=Number(s.size);
        }));
      }
    }
    return bytes;
  }
  function overview(){
    const now=Date.now();
    if(!pending&&now>=refreshAt){
      pending=measure().then(bytes=>{
        if(bytes!==meter)epoch++;
        meter=bytes;
      },()=>{
        if(meter!==null)epoch++;
        meter=null;
      }).finally(()=>{pending=null;refreshAt=Date.now()+15000});
    }
    const config=settings(),disk=fs.statfsSync(root);
    const freeBytes=disk.bavail*disk.bsize,reserveBytes=config.reserveGiB*GiB;
    const remaining=config.maxStorageGiB?config.maxStorageGiB*GiB-meter:Infinity;
    return {usedBytes:meter,freeBytes,totalBytes:disk.blocks*disk.bsize,reserveBytes,
      writableBytes:meter===null&&config.maxStorageGiB?null:Math.max(0,Math.min(remaining,freeBytes-reserveBytes)),
      measuring:Boolean(pending)};
  }
  function snapshot(fresh = false) {
    const disk = fs.statfsSync(root);
    const config = settings();
    if (fresh || Date.now() - measuredAt >= 500) {
      usedBytes = usage(root);
      measuredAt = Date.now();
    }
    const freeBytes = disk.bavail * disk.bsize;
    const reserveBytes = config.reserveGiB * GiB;
    const remaining = config.maxStorageGiB ? config.maxStorageGiB * GiB - usedBytes : Infinity;
    return {usedBytes, freeBytes, totalBytes: disk.blocks * disk.bsize, reserveBytes,
      writableBytes: Math.max(0, Math.min(remaining, freeBytes - reserveBytes))};
  }
  function writable() {
    const config = settings();
    if (config.maxStorageGiB) return snapshot().writableBytes;
    // A free-space check on each recording tick needs no project tree scan.
    const disk = fs.statfsSync(root);
    return Math.max(0, disk.bavail*disk.bsize - config.reserveGiB*GiB);
  }
  return {snapshot, writable, overview, get epoch(){return epoch}, whenMeasured:()=>pending, check(nextBytes = 0) {
    if (writable() <= nextBytes) {
      const error = Error('Opslaggrens bereikt. Maak ruimte vrij of wijzig de opslaginstellingen.');
      error.code = 'CLIPVERSE_STORAGE';
      throw error;
    }
  }};
}

function monitorMinutes(input) {
  if (input === undefined || input === null || input === '') return null;
  if (!['string', 'number'].includes(typeof input)) throw Error('Ongeldige monitoringduur.');
  const minutes = Number(input);
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > Number.MAX_SAFE_INTEGER / 60000) {
    throw Error('Vul een geldige monitoringduur vanaf één minuut in.');
  }
  return minutes;
}

function monitoringClock(minutes, now = Date.now, timers = {setTimeout, clearTimeout}) {
  const controller = new AbortController();
  const started = now();
  let timer;
  function tick() {
    const remaining = minutes * 60000 - (now() - started);
    if (remaining <= 0) controller.abort();
    else timer = timers.setTimeout(tick, Math.min(remaining, 2147483647));
  }
  if (minutes !== null) tick();
  return {signal: controller.signal, close: () => timers.clearTimeout(timer)};
}

module.exports = {defaults, validate, restoreSettings, updateSettings, effective, retryDelay, cpuMeter, network, storage, monitorMinutes, monitoringClock};
