// Mono signed 16-bit little-endian PCM. All internal time indices are 10 ms.
// The waveform is deliberately separate from rhythm evidence. A loud passage
// can have no beat, and an off-beat accent is useful without moving a cut.
const fps = 100;
const rhythmVersion = 2;
const round = value => Math.round(value * 1000) / 1000;
const seconds = frame => frame ? (frame + 1) / fps : 0;

function features(data, rate) {
  const count = Math.floor(data.length / 2);
  const frames = Math.floor(count * fps / rate);
  const hop = rate / fps;
  const samples = new Float32Array(count);
  const level = new Float64Array(frames);
  let peak = 0;
  for (let i = 0; i < frames; i++) {
    let square = 0;
    const end = Math.floor((i + 1) * hop);
    for (let n = Math.floor(i * hop); n < end; n++) {
      const sample = data.readInt16LE(2 * n) / 32768;
      samples[n] = sample;
      square += sample * sample;
    }
    level[i] = Math.sqrt(square / hop);
    peak = Math.max(peak, level[i]);
  }
  const flux = new Float64Array(frames);
  const bass = new Float64Array(frames);
  const bright = new Float64Array(frames);
  if (!peak || frames < 250) return {level, flux, bass, bright};

  // Cheap overlapping bands from two cascaded low-pass filters and their
  // residual. Measure *positive changes* of smoothed log amplitude per band.
  // An incoming kick can be clear even when the total volume barely changes.
  const attacks = new Float64Array(frames);
  const band = new Float64Array(frames);
  const floor = Math.max(.0005, peak * .012);
  for (const cutoff of [130, 350, 1000, 2250, 0]) {
    const factor = 1 - Math.exp(-2 * Math.PI * cutoff / rate);
    let first = 0, second = 0;
    for (let i = 0; i < frames; i++) {
      let square = 0;
      const end = Math.floor((i + 1) * hop);
      for (let n = Math.floor(i * hop); n < end; n++) {
        first += factor * (samples[n] - first);
        second += factor * (first - second);
        const value = cutoff ? second : samples[n];
        samples[n] -= value;
        square += value * value;
      }
      band[i] = Math.sqrt(square / hop);
    }
    if (cutoff === 130) bass.set(band);
    if (!cutoff) bright.set(band);
    let previous = 0;
    for (let i = 0; i < frames; i++) {
      const smooth = ((band[i-1] || 0) + 2 * band[i] + (band[i+1] || 0)) / 4;
      const now = Math.log1p(smooth / floor);
      attacks[i] += Math.max(0, now - previous);
      previous = now;
    }
  }
  // Suppress steady texture before testing for periodicity.
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let j = Math.max(0, i-8); j <= Math.min(frames-1, i+8); j++) sum += attacks[j];
    flux[i] = Math.max(0, attacks[i] - sum / 17);
  }
  return {level, flux, bass, bright};
}

// Adapted from the autocorrelation and dynamic programming approach in
// Ellis (2007), https://doi.org/10.1080/09298210701653344. Look for repetitions
// over four beats, with some weight for subdivisions. Comparing adjacent
// attacks alone loses the tempo as soon as the rhythm is syncopated.
function tempo(flux) {
  const mean = flux.reduce((sum, value) => sum + value, 0) / flux.length;
  const acf = new Float64Array(4 * fps + 2);
  for (let lag = 0; lag < acf.length; lag++) {
    let sum = 0;
    for (let i = lag; i < flux.length; i++) sum += (flux[i] - mean) * (flux[i-lag] - mean);
    acf[lag] = sum;
    if (!acf[0]) return null;
  }
  // Quadratic interpolation avoids rounding every interval to a whole frame.
  function correlation(lag) {
    const i = Math.round(lag), x = lag - i;
    const a = acf[i-1], b = acf[i], c = acf[i+1];
    return (b + x * (c - a + x * (a + c - 2*b)) / 2) / acf[0];
  }
  const ranked = [];
  for (let tenths = 300; tenths <= 1000; tenths++) {
    const step = tenths / 10;
    const primary = correlation(step);
    const third = correlation(step * 3);
    const repeated = (primary + correlation(step * 2) + third + correlation(step * 4)) / 4;
    const prior = Math.exp(-.5 * (Math.log2(step / 50) / .92) ** 2);
    const score = prior * (repeated + .24 * Math.min(.25, correlation(step / 2)));
    ranked.push({step, score, primary, third});
  }
  const peaks = ranked.filter(({score},i) =>
    score >= (ranked[i-1]?.score ?? -Infinity) && score > (ranked[i+1]?.score ?? -Infinity));
  peaks.sort((a,b) => b.score - a.score);
  // Avoid a double tempo supported only at the even multiples. A short
  // excerpt needs stronger evidence because accidental coincidences matter.
  const best = peaks.find(item => Math.max(item.primary, item.third, correlation(item.step / 2)) >= .05);
  if (!best || best.score < .1 + Math.min(.06, 25 / flux.length)) return null;
  // Two strong but unrelated pulse trains (for example after a tempo edit)
  // make a single BPM misleading. Shared subdivisions can also produce a
  // 3:2 or 4:3 alternative, so look for that underlying pulse first.
  for (const other of peaks.slice(1)) {
    if (other.score < best.score * .6) break;
    if (other.primary < .2 || other.third < .2) continue;
    const shorter = Math.min(best.step, other.step);
    const ratio = Math.max(best.step, other.step) / shorter;
    if (ratio < 1.08 || Math.abs(ratio - Math.round(ratio)) < .04) continue;
    if (Math.abs(ratio - 1.5) < .03 && correlation(shorter / 2) > .05) continue;
    if (Math.abs(ratio - 4/3) < .03 && correlation(shorter / 3) > .05) continue;
    return null;
  }
  // A faster, uniformly struck click train can also fit a half-time grid.
  const faster = peaks.find(item => Math.abs(item.step - best.step / 2) < .5 &&
    item.primary > Math.max(.22, best.primary * .68) && item.third > .3 && item.score >= best.score * .6);
  return faster || best;
}

function track(flux, {step, score:periodicity}, scale) {
  const scores = new Float64Array(flux.length);
  const previous = new Int32Array(flux.length);
  const first = Math.floor(step * .88);
  const cost = new Float64Array(Math.ceil(step * 1.12) + 1);
  for (let d = first; d < cost.length; d++) cost[d] = 100 * Math.log(d / step) ** 2;
  let last = 0;
  for (let i = 0; i < flux.length; i++) {
    let best = 0, from = -1;
    for (let d = first; d < cost.length && d <= i; d++) {
      const score = scores[i-d] - cost[d];
      if (score > best) { best = score; from = i-d; }
    }
    previous[i] = from;
    scores[i] = best + Math.min(1.4, flux[i] / scale);
    if (scores[i] > scores[last]) last = i;
  }

  // Follow the best path backwards, but never offer an interpolated beat in
  // a rest as a snapping target. Keep the actual local attack time.
  const beats = [];
  const threshold = Math.max(.12, scale * .15);
  let slots = 0;
  for (let i = last; i >= 0; i = previous[i]) {
    slots++;
    let at = i;
    if (flux[i-1] > flux[at]) at = i-1;
    if (flux[i+1] > flux[at]) at = i+1;
    if (flux[at] >= threshold) beats.push(at);
  }
  // A weak periodicity peak needs a longer sequence of measured attacks.
  const minimum = periodicity < .25 ? 8 : 6;
  if (beats.length < minimum || beats.length < slots * .35) return [];
  return beats.reverse();
}

function findAccents(flux, scale) {
  const found = [];
  for (let i = 0; i < flux.length; i++) {
    if (flux[i] < Math.max(.3, scale * .6)) continue;
    const last = found.at(-1);
    if (last !== undefined && i - last < 9) {
      if (flux[i] > flux[last]) found[found.length-1] = i;
    } else found.push(i);
  }
  return found.map(i => ({at:seconds(i), strength:round(Math.min(1, flux[i] / (2 * scale)))}));
}

// Compare adjacent two-beat windows on either side of each candidate. Require
// the change to persist in *both* windows. Related to Foote's local novelty
// principle (https://doi.org/10.1109/ICME.2000.869637), without an NxN matrix.
function findTransitions({level, bass, bright, flux}, beats, step) {
  function window(start) {
    let sum = 0, square = 0, low = 0, high = 0, attacks = 0;
    const end = Math.round(start + 2 * step);
    for (let i = Math.round(start); i < end; i++) {
      sum += level[i];
      square += level[i] ** 2;
      low += bass[i];
      high += bright[i];
      attacks += Math.min(2, flux[i]);
    }
    const length = end - Math.round(start);
    return [sum / length, low / (sum + .001), high / (sum + .001),
      attacks / length, sum / Math.sqrt(square * length + .000001)];
  }
  const candidates = [];
  for (const at of beats) {
    if (at < 4 * step || at + 4 * step > level.length) continue;
    const [a,b,c,d] = [-4,-2,0,2].map(n => window(at + n * step));
    const [volume, low, high, activity, body] = a.map((v,k) => {
      const rise = Math.max(0, Math.min(c[k],d[k]) - Math.max(v,b[k]));
      const fall = Math.max(0, Math.min(v,b[k]) - Math.max(c[k],d[k]));
      const scale = k === 0 || k === 3 ? Math.max(.01, v, b[k], c[k], d[k]) : 1;
      return (rise - fall) / scale;
    });
    // Relative bass, treble, attack density or sustained body must also
    // change. A loud sample or simple gain automation is not a new section.
    if (Math.max(Math.abs(low), Math.abs(high), Math.abs(body)) < .08 && Math.abs(activity) < .2) continue;
    const change = volume + .8 * low + .5 * high + .75 * activity;
    if (Math.abs(change) >= .45) candidates.push({at, change});
  }
  const chosen = [];
  for (const item of candidates.sort((a,b) => Math.abs(b.change) - Math.abs(a.change))) {
    if (chosen.every(other => Math.abs(other.at - item.at) > 4 * step)) chosen.push(item);
  }
  const rise = chosen.find(item => item.change > 0);
  return {
    drop:rise ? seconds(rise.at) : null,
    transitions:chosen.sort((a,b) => a.at - b.at).map(({at,change}) => ({
      at:seconds(at), kind:change > 0 ? 'drop' : 'release', strength:round(Math.min(1, Math.abs(change)))
    }))
  };
}

function measureMusic(data, rate = 8000) {
  if (!Number.isFinite(rate) || rate < fps) throw Error('Ongeldige samplefrequentie.');
  const analysis = features(data, rate);
  const {level, flux} = analysis;
  const peaks = Array.from({length:360}, (_, i) => {
    const start = Math.floor(i * level.length / 360);
    const end = Math.max(start + 1, Math.floor((i + 1) * level.length / 360));
    return round(Math.max(0, ...level.subarray(start, end)));
  });
  const result = {duration:data.length / 2 / rate, peaks, rhythmVersion,
    bpm:null, beatOffset:null, beats:[], accents:[], drop:null, transitions:[]};
  const ordered = flux.slice().sort();
  if (ordered.length < 6 || ordered.at(-6) < .3) return result;
  const candidate = tempo(flux);
  if (!candidate) return result;
  const scale = Math.max(.15, ordered[Math.floor(ordered.length * .98)]);
  const beats = track(flux, candidate, scale);
  if (!beats.length) return result;
  return {...result, bpm:Math.round(60 * fps / candidate.step), beatOffset:seconds(beats[0]),
    beats:beats.map(seconds), accents:findAccents(flux, scale),
    ...findTransitions(analysis, beats, candidate.step)};
}

module.exports = {measureMusic, rhythmVersion};
