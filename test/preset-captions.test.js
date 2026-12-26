const test=require('node:test');
const assert=require('node:assert/strict');
const {presetSettings}=require('../lib/short-presets');
const {captionsFor}=require('../lib/short-captions');
const {studioOptions}=require('../lib/editor');

const text='Dit is wat ik nu voor me zie';
const words=text.split(' ').map((text,i)=>({text,start:i/2,end:(i+1)/2}));
const source={start:0,end:4,captions:[{text,start:0,end:4,words}]};

for(const [preset,count,accent] of [
 ['viral-streamer',4,'00F4FF'],['speaker',4,'FFE77A'],['podcast',6],
 ['clean',5],['funny',3],['high-energy',2,'52EFFF'],['original',0]
]){
 test(preset+' behoudt het teksttempo en de markering in de editor en export',()=>{
  const clip={...source,preset,...presetSettings(preset)};
  const saved={...clip,...studioOptions(clip,{})};
  const {preview,ass}=captionsFor(saved);
  assert.deepEqual(captionsFor(clip).preview,preview);
  assert.equal(saved.wordsPerGroup,clip.wordsPerGroup);
  assert.equal(saved.accent,clip.accent);
  if(!count)return assert.equal(preview.length,0);
  for(const cue of preview)assert.ok(ass.includes(cue.text));
  const plain=cue=>cue.text.replace(/\{[^}]*\}/g,'').replace(/\\N/g,' ');
  if(preset==='viral-streamer'){
   assert.equal(saved.captionFlow,'focus');
   const legacy=captionsFor({...saved,captionFlow:'reveal'}).preview;
   assert.equal(legacy.length,words.length);
   assert.equal(saved.captionStyle,'claugh');
   assert.match(ass,/Style: Caption,Arial Black/);
   assert.equal(preview.length,words.length);
   for(const [i,cue] of preview.entries()){
    assert.equal(cue.from,words[i].start);
    assert.equal(cue.to,words[i].end);
    const base=i-i%count;
    assert.equal(plain(cue),words.slice(base,base+count).map(w=>w.text).join(' ').toUpperCase());
    assert.equal(cue.text.split('00F4FF').length,2);
    assert.ok(cue.text.includes('00F4FF&}'+words[i].text.toUpperCase()+'{'));
    assert.equal(plain(legacy[i]),words.slice(base,i+1).map(w=>w.text).join(' ').toUpperCase());
   }
  }else{
   assert.equal(plain(preview[0]),words.slice(0,count).map(w=>w.text).join(' ').toUpperCase());
   assert.equal([...new Set(preview.map(plain))].join(' '),text.toUpperCase());
  }
  if(preset==='viral-streamer')assert.ok(preview.some(cue=>cue.text.includes(accent)));
  else if(accent)assert.ok(preview.every(cue=>cue.text.includes('\\1c&H'+accent+'&')));
  else assert.doesNotMatch(ass,/\\1c&H/);
 });
}
