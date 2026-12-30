const test=require('node:test');
const assert=require('node:assert/strict');
const {captionsFor}=require('../lib/short-captions');
const {presetSettings}=require('../lib/short-presets');
const clip={...presetSettings('viral-streamer'),titleStyle:'vault',preset:'viral-streamer',layout:'camera',hook:'Jynxzi tried giving chat life advice',start:0,end:14.23,captions:[{start:1,end:3,text:'Just compare yourself'}]};
const {fromPalette,palette}=require('../lib/title-reference');
const art={'😭':fromPalette(palette(Buffer.alloc(30000,200)))};
const titles=patch=>captionsFor({...clip,...patch}).preview.filter(e=>e.style==='Headline');
test('Vault title highlights the subject and key detail in CLAUGH coral across two lines',()=>{
 assert.equal(clip.titleStyle,'vault');
 assert.equal(clip.titleTint,'claugh');
 assert.ok(titles({titleTint:'ice'})[0].text.includes('FFD963&}Jynxzi'));
 assert.ok(titles({}).every(row=>row.text.includes('FEFEFE&')&&row.text.includes('090504&')));
 const rows=titles({});
 assert.equal(rows.length,2);
 assert.ok(rows.every(e=>e.from===0&&e.to===14.23&&e.text.includes('TikTok Sans Black')));
 assert.ok(rows[0].text.includes('6A7CFE&}Jynxzi'));
 assert.equal(rows[1].text.replace(/\{[^}]*\}/g,''),'chat life advice');
 assert.equal(rows[1].text.match(/6A7CFE/g).length,1);
 assert.ok(rows[0].text.includes('540,724')&&rows[1].text.includes('540,812'));
});
test('Vault manual accents, all-white choice and legacy subtitles remain independent',()=>{
 assert.ok(titles({hookAccent:'-' }).every(e=>!e.text.includes('6A7CFE')));
 assert.ok(titles({hookAccent:'chat'})[1].text.includes('6A7CFE&}chat'));
 assert.equal(titles({hook:'Here we go'}).length,1);
 assert.ok(!titles({hook:'Here we go'})[0].text.includes('6A7CFE'));
 assert.equal(titles({hookEnabled:false}).length,0);
 const subs=titleStyle=>captionsFor({...clip,titleStyle}).preview.filter(e=>e.style==='Caption');
 assert.deepEqual(subs('vault'),subs('story'));
 assert.ok(titles({titleStyle:'story'}).every(e=>!e.text.includes('TikTok Sans')));
});

test('CLAUGH exports a single trailing emoji in colour and previews it for the full clip',()=>{
 for(const icon of ['💀','😭']){
  const input={...clip,hook:'CaseOh doesn’t trust this hypnotist '+icon};
  const {preview,ass}=captionsFor(input,null,art);
  const icons=preview.filter(c=>c.style==='TitleEmoji');
  assert.equal(icons.length,1);
  assert.equal(icons[0].to,input.end);
  assert.ok(icons[0].x+icons[0].size<930);
  assert.equal(ass.includes('\\p1}'),icon==='💀');
  assert.ok(!ass.includes(icon));
  assert.equal(captionsFor({...input,hookEnabled:false}).preview.some(c=>c.style==='TitleEmoji'),false);
 }
});

test('The crying face fits one line and uses the same RGBA artwork in the editor and export',()=>{
 const {preview,ass}=captionsFor({...clip,hook:'Nah not this guy 😭'},null,art);
 const emoji=preview.find(row=>row.style==='TitleEmoji');
 assert.equal(preview.filter(row=>row.style==='Headline').length,1);
 assert.ok(emoji.size>76&&emoji.x+emoji.size<930);
 assert.deepEqual(emoji.layers,[art['😭']]);
 assert.ok(!ass.includes('\\p1}'));
});

test('CLAUGH keeps pasted crying icons aligned, including variation selectors and missing spaces',()=>{
 for(const suffix of ['😭',' 😭','😭️']){
  const {preview,ass}=captionsFor({...clip,hook:'Nah not this guy'+suffix},null,art);
  const icon=preview.find(row=>row.style==='TitleEmoji');
  const label=preview.find(row=>row.style==='Headline');
  assert.equal(icon.size,100);
  assert.ok(label.text.includes(','+icon.y+')'));
  assert.ok(icon.x+icon.size<930);
  assert.ok(!ass.includes('😭'));
  assert.deepEqual(icon.layers,require('../lib/short-captions').titleEmoji('😭',0,0,100,undefined,art));
 }
});
