'use strict';
const {setTimeout: delay} = require('node:timers/promises');

const bytesPerMbps = 125000;
const round = value => Math.round(value * 100) / 100;
const percentile = (values, n) => values.length
  ? [...values].sort((a,b)=>a-b)[Math.ceil(values.length * n) - 1] : null;

// yt-dlp tbr includes audio and is expressed in Kbit/s. When the source does
// not report it, use a conservative resolution-based planning estimate.
function bitrate(raw) {
  if (Number.isFinite(raw?.tbr) && raw.tbr > 0) return Math.max(.25, raw.tbr / 1000);
  const h = raw?.height;
  return h > 0 && h <= 360 ? 1 : h > 0 && h <= 480 ? 2 : h > 0 && h <= 720 ? 4 : 7;
}

function createBudget({now = ()=>performance.now(), sleep = delay} = {}) {
  let settings, writable, availableMemory, cpu, busySamples = 0;
  const captures = new Set(), downloads = new Set(), probes = new Map(), waitingProbes = [];
  const traffic = Array.from({length:30},()=>({second:-Infinity, bytes:0, liveFileBytes:0}));
  let cooldown = 0, recovering = 0, admitAfter = 0, nextProbe = 0, pressure = '';
  let activeProbes = 0, backgroundProbes = 0, lastWasBackground = false, faults = 0, transferBytes = 0, liveFileBytes = 0;
  let credit = 0, refilledAt = now(), machine = {free:Infinity,memory:Infinity}, sampledAt = -Infinity;

  function configure(readSettings, readWritable = ()=>Infinity, readMemory = ()=>Infinity, readCpu = ()=>null) {
    settings = readSettings;
    writable = readWritable;
    availableMemory = readMemory;
    cpu = readCpu;
    busySamples = 0;
    sampledAt = -Infinity;
  }
  function trafficIn(bytes, source) {
    if (!Number.isSafeInteger(bytes) || bytes <= 0) return;
    const second = Math.floor(now()/1000);
    const cell = traffic[second % traffic.length];
    if (cell.second !== second) {cell.second = second;cell.bytes = 0;cell.liveFileBytes = 0;}
    cell.bytes += bytes;
    transferBytes += bytes;
    if (source === 'live-file') {
      cell.liveFileBytes += bytes;
      liveFileBytes += bytes;
    }
  }
  function constrain(at, reason) {
    pressure = reason;
    cooldown = at + 15000;
    recovering = cooldown + 30000;
    admitAfter = cooldown;
  }
  // Application round trips include extractor CPU time. Keep a separate
  // baseline per source class and never report these failures as packet loss.
  function probe(elapsedMs, successful, type = 'archive', code) {
    if (!settings || !Number.isFinite(elapsedMs) || elapsedMs < 0) return;
    const at = now();
    const group = probes.get(type)||{recent:[], failures:0};
    probes.set(type,group);
    group.recent = group.recent.filter(x=>x.at > at-300000).slice(-63);
    const baseline = percentile(group.recent.filter(x=>x.ok).map(x=>x.ms), .5);
    if (!group.recent.length) group.failures = 0;
    const previous = group.recent.at(-1);
    const jitter = successful && previous?.ok ? Math.abs(Math.round(elapsedMs)-previous.ms) : null;
    group.recent.push({at, ms:Math.round(elapsedMs), ok:!!successful, jitter});
    if (!successful) faults++;
    const spike = baseline !== null && group.recent.length >= 6 &&
      (elapsedMs > Math.max(1500, baseline*3) || jitter > Math.max(1500,baseline*2));
    group.failures = successful && !spike ? 0 : group.failures+1;
    if (code==='CLIPVERSE_RATE') {
      constrain(at, 'Te veel aanvragen. Kanaalcontroles tijdelijk vertraagd.');
      nextProbe = Math.max(nextProbe,cooldown);
    } else if (group.failures >= 2) {
      constrain(at, 'Bron reageert traag of is tijdelijk onbereikbaar.');
      nextProbe = Math.max(nextProbe, at + 3000);
    }
  }
  function capacity() {
    const at = now(), config = settings?.()||{networkMbps:25, channels:3};
    const gamingMode = !!config.gamingMode;
    const limit = config.networkMbps * (gamingMode ? .4 : .8);
    let reserved = 0, pendingBytes = 0;
    for (const c of captures) {
      reserved += c.mbps;
      pendingBytes += c.fileMbps * bytesPerMbps * c.remainingSeconds;
    }
    for (const d of downloads) reserved += d.mbps;
    if (settings && (at - sampledAt >= 1000 || at < sampledAt)) {
      const load = cpu();
      if (at-sampledAt > 10000 || at < sampledAt) busySamples = 0;
      busySamples = load>=95 ? busySamples+1 : 0;
      sampledAt = at;
      machine = {free:writable(), memory:availableMemory(), load};
    }
    const diskRoom = machine.free - pendingBytes;
    const reason = diskRoom < 64*1024**2 ? 'Te weinig vrije projectopslag.' :
      machine.memory < 1024**3 ? 'Minder dan 1 GiB werkgeheugen vrij.' :
      busySamples >= 3 ? 'CPU langdurig bezet.' :
      at < cooldown ? pressure : reserved >= limit ? 'Netwerkbudget in gebruik.' : '';
    return {at, config, gamingMode, saving:gamingMode || config.mode==='eco',
      limit, reserved, reason, free:limit-reserved, diskRoom};
  }
  function snapshot() {
    const {at,config,gamingMode,saving,limit,reserved,reason} = capacity();
    const rows = [...probes.values()].flatMap(group=>group.recent.filter(row=>row.at>at-60000));
    const times = rows.filter(r=>r.ok).map(r=>r.ms);
    const second = Math.floor(at/1000);
    // Keep the legacy media total, but expose the part inferred from local
    // remuxed files. It cannot measure HLS payloads, retries or wire overhead.
    let bytes=0,liveFiles=0;
    for (const cell of traffic) if (cell.second>second-30 && cell.second<=second) {
      bytes+=cell.bytes;
      liveFiles+=cell.liveFileBytes;
    }
    const restoring = at < recovering && at >= cooldown;
    return {gamingMode, ecoMode:saving&&!gamingMode, networkMbps:config.networkMbps, limitMbps:round(limit), reservedMbps:round(reserved),
      receiveMbps:round(bytes / (30*bytesPerMbps)), receiveWindowSeconds:30, receivedBytes:transferBytes,
      liveFileBytes, liveFileMbps:round(liveFiles / (30*bytesPerMbps)),
      receiveBasis:liveFiles?'includes-live-files':'reported-media',
      sendMbps:null, cpuPercent:machine.load??null, captures:captures.size, downloads:downloads.size, activeProbes,
      waitingProbes:waitingProbes.length,
      p95Ms:percentile(times,.95), jitterP95Ms:percentile(rows.map(r=>r.jitter).filter(Number.isFinite),.95),
      probes:rows.length, failedProbes:faults,
      throttled:!!reason||restoring||saving, reason:reason||(restoring?'Verbinding herstelt stapsgewijs.':'')};
  }
  function waitReason(raw) {
    if (!settings) return '';
    const {at,reason,free,config,diskRoom} = capacity();
    if (reason) return reason;
    if (at < admitAfter) return 'Verbinding herstelt stapsgewijs.';
    if (captures.size >= config.channels) return 'Alle opnameplekken in gebruik.';
    if (bitrate(raw) > free) return 'Te weinig netwerkruimte voor deze beeldkwaliteit.';
    if (diskRoom < bitrate(raw)*bytesPerMbps*300) return 'Te weinig opslagruimte voor vijf minuten beeld.';
    return '';
  }
  function chooseVariant(variants) {
    const {free,saving,at,diskRoom} = capacity();
    const ordered = [...variants]
      .sort((a,b)=>(b.height||0)-(a.height||0)||(saving?bitrate(a)-bitrate(b):bitrate(b)-bitrate(a)));
    const fitting = ordered.filter(v=>bitrate(v)<=free && bitrate(v)*bytesPerMbps*300 <= diskRoom);
    const target = saving || at < recovering ? (captures.size ? 480 : 720) : 1080;
    const preferred = fitting.find(v=>v.height>0 && v.height<=target);
    if (preferred || !saving) return preferred || fitting.at(-1) || ordered.at(-1);
    // When all known heights exceed the target (or are missing), the
    // lowest bitrate is safer than relying on a rendition label.
    return (fitting.length?fitting:ordered).reduce((best,v)=>!best||bitrate(v)<bitrate(best)?v:best,undefined);
  }
  function startCapture(raw) {
    const reason = waitReason(raw);
    if (reason) return {reason};
    const initial = bitrate(raw);
    const entry = {mbps:initial, fileMbps:initial, remainingSeconds:300};
    captures.add(entry);
    const at = now();
    if (at < recovering) admitAfter = at + 5000;
    return {
      // Saving already received segments costs disk, not a second transfer.
      // Leave space for active recorders and the next analysis copy. Do not
      // start extra work while the user is playing or resources are tight.
      recovery() {
        if(!settings||!captures.has(entry))return {seconds:0};
        const {config,diskRoom}=capacity();
        const reserve=Math.max(64*1024**2,entry.fileMbps*bytesPerMbps*90);
        const headroom=Math.max(0,diskRoom-reserve);
        const fair=headroom/(bytesPerMbps*entry.fileMbps*captures.size);
        const seconds=Math.min((config.bufferMinutes??10)*60,Math.floor(fair));
        const hold=config.gamingMode?'gaming':config.mode==='eco'?'eco':
          machine.memory<1024**3||busySamples>=3?'pressure':null;
        return {seconds,hold};
      },
      received(bytes, seconds, source) {
        if (!captures.has(entry)) return;
        trafficIn(bytes, source);
        if (!(seconds >= 1 && Number.isFinite(seconds) && bytes > 0 && Number.isSafeInteger(bytes))) return;
        const measured = bytes / (bytesPerMbps*seconds);
        entry.remainingSeconds = Math.max(0,entry.remainingSeconds-seconds);
        // Smaller output files inform disk headroom, not HLS input size.
        // Keep the source reservation without shortening local recovery.
        entry.fileMbps = Math.max(measured, entry.fileMbps*.8 + measured*.2);
        entry.mbps = source==='live-file' ? Math.max(initial,entry.fileMbps) : entry.fileMbps;
      },
      release:()=>captures.delete(entry)
    };
  }
  // Limit process starts as well as concurrency. A reconnecting group and
  // individually added channels use this same gate.
  async function runProbe(signal, read, {background=false}={}) {
    signal?.throwIfAborted();
    if (!settings) return read();
    // Keep the live group's order when two timers wake together. A fresh
    // worker must not repeatedly take the place of an older waiting worker.
    const ticket = {background, since:now()};
    waitingProbes.push(ticket);
    try {
      while (true) {
        signal?.throwIfAborted();
        const at=now(),slow=settings().gamingMode||at<recovering;
        // A metadata request must neither occupy a slot waiting for bandwidth
        // nor stand in front of live checks. Allow an aged request after a
        // live check when both classes have a backlog.
        const live=waitingProbes.find(t=>!t.background);
        const first=waitingProbes.find(t=>t.background);
        const cap=first&&capacity();
        const ready=first&&!backgroundProbes&&!cap.reason&&cap.free>=.1;
        const chosen=ready&&(!live||(!lastWasBackground&&at-first.since>=8000))?first:live;
        if (chosen===ticket && activeProbes < (slow?1:2) && at>=nextProbe) {
          nextProbe = at + (slow?700:300);
          break;
        }
        if(background&&at-ticket.since>=120000)throw Error(cap.reason||'Geen netwerkruimte voor broninformatie.');
        await sleep(100,undefined,{signal});
      }
    } finally {
      waitingProbes.splice(waitingProbes.indexOf(ticket),1);
    }
    activeProbes++;
    lastWasBackground=background;
    if(background)backgroundProbes++;
    try {return await read();}
    finally {activeProbes--;if(background)backgroundProbes--;}
  }
  async function waitForBackground(signal, download = false) {
    const started = now();
    while (true) {
      signal?.throwIfAborted();
      const {at,free,reason,saving} = capacity();
      if (!reason && free >= .1 && (!download || downloads.size < (saving?1:2))) return;
      if (at-started >= 120000) throw Error(reason || 'Geen netwerkruimte voor een download.');
      await sleep(500,undefined,{signal});
    }
  }
  // yt-dlp has a fixed per-process rate. Reserve it for the process lifetime
  // and charge its actual reported bytes independently of the reservation.
  async function startDownload(signal) {
    for (;;) {
      await waitForBackground(signal,true);
      signal?.throwIfAborted();
      const {free,limit,reason,saving} = capacity();
      if (reason || free < .1 || downloads.size >= (saving?1:2)) continue;
      const entry = {mbps:Math.min(free*.75,limit*(saving ? .25 : .5))};
      downloads.add(entry);
      return {rate:Math.floor(entry.mbps*bytesPerMbps), received:trafficIn, release:()=>downloads.delete(entry)};
    }
  }
  // Archive readers await this after each body chunk. All readers debit the
  // same bucket. A stalled reader cannot retain a lock or delay live capture.
  async function consume(bytes, signal) {
    if (!settings || !Number.isSafeInteger(bytes) || bytes <= 0) return;
    trafficIn(bytes);
    while (bytes>0) {
      await waitForBackground(signal);
      signal?.throwIfAborted();
      const {at,free,reason,saving} = capacity();
      if (reason || free < .1) continue;
      const rate = free * bytesPerMbps * (saving ? .25 : .85);
      const burst = Math.min(256*1024, rate/4);
      credit = Math.min(burst, credit+Math.max(0,at-refilledAt)*rate/1000);
      refilledAt = at;
      const take = Math.min(credit,bytes);
      bytes -= take;
      credit -= take;
      if (bytes > 0) await sleep(Math.ceil(Math.min(bytes,burst)*1000/rate),undefined,{signal});
    }
  }
  return {configure,snapshot,waitReason,chooseVariant,startCapture,runProbe,probe,startDownload,waitForBackground,consume};
}

module.exports = {createBudget,bitrate};
