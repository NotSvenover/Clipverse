const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const GiB = 1024 ** 3;
const defaults = {skipBreaks:true, mode:'balanced', reserveGiB: 5, maxStorageGiB: 0, cpuThreads: Math.min(4, os.availableParallelism()), gpu: false, channels: 3, bufferMinutes: 10};
function validate(input) {
  const values = {...defaults, ...input};
  for (const [key, min, max] of [
    ['reserveGiB', .1, Number.MAX_SAFE_INTEGER], ['maxStorageGiB', 0, Number.MAX_SAFE_INTEGER],
    ['cpuThreads', 1, os.availableParallelism()], ['channels', 1, 64], ['bufferMinutes', 3, 60]
  ]) {
    if (!Number.isFinite(values[key]) || values[key] < min || values[key] > max ||
        (['cpuThreads', 'channels', 'bufferMinutes'].includes(key) && !Number.isInteger(values[key]))) {
      throw Error('Ongeldige instelling: ' + key);
    }
  }
  if(!['eco','balanced','performance','quality'].includes(values.mode))throw Error('Onbekende prestatiemodus.');
  if(typeof values.skipBreaks!=='boolean')throw Error('Ongeldige reclame-instelling.');
  if (typeof values.gpu !== 'boolean') throw Error('Kies of GPU-versnelling is toegestaan.');
  return Object.fromEntries(Object.keys(defaults).map(key => [key, values[key]]));
}

function storage(root, settings) {
  function usage(dir) {
    return fs.readdirSync(dir, {withFileTypes: true}).reduce((total, entry) => {
      const file = path.join(dir, entry.name);
      try {
        if (entry.isDirectory()) return total + usage(file);
        return total + (entry.isFile() ? fs.statSync(file).size : 0);
      } catch (error) {
        if (!['ENOENT', 'EACCES', 'EPERM'].includes(error.code)) throw error;
        return total;
      }
    }, 0);
  }
  let usedBytes = 0, measuredAt = -Infinity;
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
  return {snapshot, check(nextBytes = 0) {
    if (snapshot().writableBytes <= nextBytes) {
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

module.exports = {defaults, validate, storage, monitorMinutes, monitoringClock};
