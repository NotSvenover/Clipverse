const test = require('node:test');
const assert = require('node:assert/strict');
const {measureMusic, prepare, rhythmVersion} = require('../lib/cinematic');

// Only generated test impulses, noise and carriers. All reference times in
// these tests are known from the input, independent of any estimated BPM.
function pulses(seconds, pattern, rate = 8000) {
  const pcm = Buffer.alloc(Math.round(rate * seconds) * 2);
  for (const [at, volume = .6, frequency = 95] of pattern) {
    const start = Math.round(at * rate);
    for (let j = 0; j < .055 * rate && (start + j) * 2 < pcm.length; j++) {
      const t = j / rate;
      const sample = volume * 30000 * Math.exp(-25 * t) * Math.sin(2 * Math.PI * frequency * t);
      const offset = (start + j) * 2;
      pcm.writeInt16LE(Math.round(pcm.readInt16LE(offset) + sample), offset);
    }
  }
  return pcm;
}

function ticks(bpm, offset, end) {
  return Array.from({length:Math.floor((end - offset) * bpm / 60)}, (_,i) => [offset + i * 60 / bpm]);
}

function noGrid(pcm) {
  const result = measureMusic(pcm);
  assert.equal(result.bpm, null);
  assert.equal(result.drop, null);
  assert.equal(result.beatOffset, null);
  assert.deepEqual(result.beats, []);
  assert.deepEqual(result.accents, []);
  assert.deepEqual(result.transitions, []);
  assert.equal(result.peaks.length, 360);
  assert.ok(result.peaks.every(Number.isFinite));
}

test('music retains waveform and duration for short effects without inventing rhythm', () => {
  const pcm = pulses(.04, [[0]]);
  const result = measureMusic(pcm);
  assert.equal(result.duration, .04);
  assert.ok(result.peaks.some(value => value > .1));
  assert.equal(result.rhythmVersion, rhythmVersion);
  noGrid(pcm);
  noGrid(Buffer.alloc(0));
  noGrid(Buffer.alloc(8 * 16000));
  assert.throws(() => measureMusic(pcm, 0), /samplefrequentie/);
});

test('fractional beat periods, quiet impulses and leading silence retain the source clock', () => {
  for (const [bpm, rate, offset] of [[60,8000,.11], [91,8000,.39], [123,11025,1.67],
    [137,16000,.24], [154,8000,.3], [173,8000,.16], [198,8000,.48]]) {
    const times = ticks(bpm, offset, 14);
    const input = pulses(14, times.map(([at]) => [at, .012]), rate);
    const result = measureMusic(input, rate);
    assert.equal(result.bpm, bpm);
    assert.equal(result.beats.length, times.length);
    assert.equal(result.beatOffset, result.beats[0]);
    assert.ok(result.beats.every((at,i) => Math.abs(at - times[i][0]) <= .02), String(bpm));
    assert.equal(result.drop, null);
  }
});

test('slow regular hits and fast uneven hits are not doubled or halved', () => {
  const slow = ticks(60, .24, 8);
  assert.equal(measureMusic(pulses(8, slow)).bpm, 60);
  const fast = ticks(180, .24, 20).map(([at],i) =>
    [at + .015 * Math.sin(i * 1.72), .32 + .075 * Math.cos(i * .72), 90 + 18 * (i % 4)]);
  const result = measureMusic(pulses(20, fast));
  assert.equal(result.bpm, 180);
  assert.equal(result.beats.length, fast.length);
  assert.ok(result.beats.every((at,i) => Math.abs(at - fast[i][0]) < .02));
});

test('syncopation produces separate accents without moving the regular snapping grid', () => {
  const ticksOnly = ticks(100, .22, 24);
  const pattern = ticksOnly.flatMap(([at],i) => [
    [at, i % 2 ? .25 : .62, i % 2 ? 1200 : 80],
    ...(i % 3 ? [] : [[at + .3, .1, 2000]])
  ]);
  const result = measureMusic(pulses(24, pattern));
  assert.equal(result.bpm, 100);
  assert.equal(result.beats.length, ticksOnly.length);
  assert.ok(result.beats.every((at,i) => Math.abs(at - ticksOnly[i][0]) <= .02));
  assert.ok(result.accents.some(({at}) => Math.abs(at - .52) < .02));
  assert.ok(result.accents.every(({at,strength},i) =>
    strength > 0 && strength <= 1 && (!i || at > result.accents[i-1].at)));
  assert.equal(result.drop, null);
});

test('missing attacks and a long rest never become synthetic snap targets', () => {
  const times = ticks(123, .181, 24).filter(([at],i) => (at < 8 || at > 15) && i !== 4);
  const result = measureMusic(pulses(24, times));
  assert.equal(result.bpm, 123);
  assert.equal(result.beats.length, times.length);
  assert.ok(result.beats.every((at,i) => Math.abs(at - times[i][0]) < .02));
  assert.ok(!result.accents.some(({at}) => at > 8 && at < 15));
});

test('sustained spectral changes mark entry and release at constant pulse amplitude', () => {
  const pattern = ticks(120, .18, 24).map(([at]) => [at, .3, at > 9 && at < 16 ? 70 : 1250]);
  const result = measureMusic(pulses(24, pattern));
  assert.equal(result.bpm, 120);
  assert.ok(Math.abs(result.drop - 9.18) < .02);
  assert.deepEqual(result.transitions.map(t => t.kind), ['drop','release']);
  assert.ok(Math.abs(result.transitions[1].at - 16.18) < .02);
  assert.ok(result.transitions.every(({at,strength}) =>
    result.beats.includes(at) && strength > 0 && strength <= 1));
});

test('a gain step or one loud hit alone does not establish a new musical section', () => {
  for (const gain of [(at,i) => i === 25 ? .9 : .08, at => at < 10 ? .07 : .6]) {
    const pattern = ticks(123, .181, 24).map(([at],i) => [at, gain(at,i)]);
    const result = measureMusic(pulses(24, pattern));
    assert.equal(result.bpm, 123);
    assert.equal(result.drop, null);
    assert.deepEqual(result.transitions, []);
  }
});

test('steady tones, irregular attacks and uncorrelated noise have no reliable grid', () => {
  let seed = 37;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2**32;
  };
  const noise = Buffer.alloc(12 * 16000), tone = Buffer.alloc(noise.length);
  for (let i = 0; i < tone.length / 2; i++) {
    noise.writeInt16LE(Math.round((random() - .5) * 20000), 2*i);
    tone.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * i / 8000) * 12000), 2*i);
  }
  noGrid(tone);
  noGrid(noise);
  noGrid(pulses(24, Array.from({length:47}, (_,i) => [i * .5 + .43 * random(), .2 + .22 * random()])));
  noGrid(pulses(12, ticks(120, .32, 2.9)));
});

test('incompatible simultaneous rhythms or abrupt tempo switches cannot drive one grid', () => {
  noGrid(pulses(24, [...ticks(103,.05,24), ...ticks(139,.18,24)].map(([at]) => [at,.4])));
  noGrid(pulses(24, [...ticks(105,.18,12), ...ticks(130,12.18,24)]));
});

test('manual marker and legacy projects keep their original meaning', () => {
  const source = {media:{duration:6}};
  const body = {drop:1, snap:true, shots:[
    {start:0, end:1, phase:'beat'}, {start:2, end:3, phase:'beat'}
  ]};
  const old = prepare(source, body, {duration:6, beats:[1.8,2.05]});
  assert.equal(old.snapped, 1);
  assert.equal(old.shots[0].end, .8);
  assert.equal(old.marker, 1);
  assert.deepEqual(old.selectedShots, body.shots);
  const silent = prepare(source, body, measureMusic(Buffer.alloc(6 * 16000)));
  assert.equal(silent.snapped, 0);
  assert.equal(silent.shots[0].end, 1);
  assert.match(silent.warnings.join(' '), /Geen betrouwbaar/);
});
