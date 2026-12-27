'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const script = file => fs.readFileSync(require.resolve('../public/' + file), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
const old = {id:'old',name:'Old.wav',duration:10,beats:[],peaks:[]};
const measured = {...old,rhythmVersion:2,bpm:120,drop:3.1,beats:[0,1.1,1.6,9.99],
  accents:[{at:1.24,strength:.8},{at:9.94,strength:1}],
  transitions:[{kind:'drop',at:3.1,strength:1},{kind:'release',at:5.4,strength:.65}]};
const other = {...measured,id:'second',name:'Another.wav'};

async function setup({post=async()=>measured,api=async()=>[old,other]}={}) {
  const nodes = {}, events = {};
  function addElements(_,html) {
    for (const [,id] of html.matchAll(/id="([\w-]+)"/g)) {
      nodes['#'+id] = {
        value:'',textContent:'',paused:true,parentElement:{insertAdjacentHTML:addElements},
        prepend(){},insertAdjacentHTML:addElements,getContext(){return {fillRect(){}};},
        setAttribute(name,value){this[name]=value;},getAttribute(name){return this[name];},
        hasAttribute(name){return name in this;},removeAttribute(name){delete this[name];},
        get valueAsNumber(){return Number(this.value);},
        async play(){this.paused=false;this.onplay?.();},
        pause(){this.paused=true;},load(){}
      };
    }
  }
  addElements(null,script('index.html'));
  const $ = sel => nodes[sel];
  const field = name => $('#cin'+name);
  const source = {id:'source',name:'Source',media:{duration:6}};
  const env = {$,window:{addEventListener(key,fn){events[key]=fn;}},location:{hash:'#cinematic'},
    state:{sources:[source],jobs:[]},source:()=>source,esc:String,api,post};
  vm.runInNewContext(script('cinematic.js'),env);
  await tick();
  return {field,change(id){field('Music').value=id;field('Music').onchange();},
    drop(value){field('Drop').onchange({target:{valueAsNumber:value}});},
    refresh(){env.location.hash='#cinematic';events.hashchange();}};
}

test('only an explicit click measures a stored track and a late response never selects it',async()=>{
  const result = Promise.withResolvers(), requests = [];
  const {field,change,drop} = await setup({post:url=>{requests.push(url);return result.promise;}});
  assert.equal(field('Playback').hidden,true);
  change('old');
  assert.equal(field('SnapDrop').disabled,true);
  assert.equal(field('Snap').disabled,false);
  field('Snap').checked=false;
  await field('Add').onclick();
  const shots = field('Shots').innerHTML;
  assert.match(shots,/data-shot="replace"/);
  field('Captions').value='1–2 | Eigen tekst';
  drop(1.235);
  assert.deepEqual(requests,[]);
  const measuring = field('Analyze').onclick();
  assert.equal(field('Analyze').disabled,true);
  await field('Analyze').onclick();
  assert.deepEqual(requests,['/api/cinematic/music/old/analyze']);
  drop(1.269);
  change('second');
  drop(7.139);
  result.resolve(measured);
  await measuring;
  assert.equal(field('Music').value,'second');
  assert.equal(field('Audio').src,'/api/cinematic/music/second');
  assert.equal(field('Drop').value,'7.139');
  assert.equal(field('RhythmStatus').textContent,'');
  assert.equal(field('Analyze').disabled,false);
  change('old');
  assert.equal(field('Drop').value,'1.269');
  assert.equal(field('Snap').checked,false);
  assert.match(field('Beats').textContent,/120 BPM/);
  assert.equal(field('Shots').innerHTML,shots);
  assert.equal(field('Captions').value,'1–2 | Eigen tekst');
});

test('a late track list cannot erase measured markers or a manual change during analysis',async()=>{
  const response = Promise.withResolvers(), listing = Promise.withResolvers();
  let first = true;
  const {field,change,drop,refresh} = await setup({post:()=>response.promise,
    api:async()=>{if(first){first=false;return [old,other];}return listing.promise;}});
  change('old');
  refresh();
  const measuring = field('Analyze').onclick();
  drop(4.567);
  response.resolve(measured);
  await measuring;
  listing.resolve([old,other]);
  await tick();
  assert.equal(field('Drop').value,'4.567');
  assert.equal(field('DropSlider').value,'4.567');
  assert.match(field('Beats').textContent,/120 BPM/);
});

test('beat, accent and release targets are usable independently and audition never snaps',async()=>{
  const {field,change,drop} = await setup();
  change('second');
  assert.match(field('Moment').innerHTML,/Rustiger · 5,4 s/);
  assert.doesNotMatch(field('Moment').innerHTML,/9\.9[49]/);
  drop(1.208);
  field('SnapDrop').onclick();
  assert.equal(field('Drop').value,'1.1');
  field('SnapAccent').onclick();
  assert.equal(field('Drop').value,'1.24');
  assert.equal(field('DropSlider')['aria-valuetext'],'1,24 s');
  field('Moment').value='5.4';
  await field('ListenMoment').onclick();
  assert.ok(Math.abs(field('Audio').currentTime-3.4)<.001);
  assert.equal(field('Drop').value,'1.24');
  field('Audio').currentTime=7.41;
  field('Audio').ontimeupdate();
  assert.equal(field('Audio').paused,true);
  field('UseMoment').onclick();
  assert.equal(field('Drop').value,'5.4');
  field('DetectDrop').onclick();
  assert.equal(field('Drop').value,'3.1');
  drop(.005);
  field('SnapDrop').onclick();
  assert.equal(field('Drop').value,'0');
  await field('Listen').onclick();
  assert.equal(field('Audio').currentTime,0);
  change('');
  assert.equal(field('Audio').paused,true);
  assert.equal(field('Audio').hasAttribute('src'),false);
  assert.equal(field('Moments').hidden,true);
});

test('failure and a mismatched analysis response leave the selected track editable',async()=>{
  let attempt = 0;
  const {field,change,drop} = await setup({post:async()=>{
    if(!attempt++) throw Error('Bestand ontbreekt.');
    return measured;
  }});
  change('second');
  drop(1.271);
  for (const message of [/Bestand ontbreekt/,/Onvolledige ritmemeting/]) {
    await field('Analyze').onclick();
    assert.match(field('RhythmStatus').textContent,message);
    assert.equal(field('Analyze').disabled,false);
    assert.equal(field('Drop').value,'1.271');
    assert.equal(field('SnapAccent').disabled,false);
    assert.equal(field('Music').value,'second');
  }
});

test('changing tracks while a dialogue cut is loading keeps the new selection and manual captions',async()=>{
  const proposal = Promise.withResolvers();
  const {field,change,drop} = await setup({post:()=>proposal.promise});
  change('old');
  await field('Add').onclick();
  const shots = field('Shots').innerHTML;
  const pending = field('Clean').onclick();
  assert.equal(field('Analyze').disabled,true);
  change('second');
  assert.equal(field('Analyze').disabled,true);
  field('Captions').value='2–3 | Mijn eigen tekst';
  drop(1.452);
  proposal.resolve({shots:[],captions:[]});
  await pending;
  assert.equal(field('Music').value,'second');
  assert.equal(field('Drop').value,'1.452');
  assert.equal(field('Shots').innerHTML,shots);
  assert.equal(field('Captions').value,'2–3 | Mijn eigen tekst');
  assert.equal(field('Analyze').disabled,false);
});

test('a late audio failure cannot replace the state of another track',async()=>{
  const audio = Promise.withResolvers();
  const {field,change} = await setup();
  change('old');
  field('Audio').play=()=>audio.promise;
  field('Listen').textContent='Beluister rond de drop';
  const play = field('Listen').onclick();
  change('second');
  audio.reject(Error('Interrupted'));
  await play;
  assert.equal(field('Listen').textContent,'Beluister rond de drop');
  assert.equal(field('RhythmStatus').textContent,'');
  assert.equal(field('Audio').src,'/api/cinematic/music/second');
});
