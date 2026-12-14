const test=require('node:test');
const assert=require('node:assert/strict');
const {inspect,estimate,duplicate,signals,categories}=require('../lib/highlights');
function example(){
 const segments=[
  {start:45,end:49,text:'Wie heeft de finale gewonnen?',speaker:'a'},
  {start:49,end:52,text:'Onverwacht won mijn kleine broer!',speaker:'b'},
  {start:52,end:56,text:'Wauw, ik ben trots op hem.',speaker:'a'}];
 return {segments,levels:Array(120).fill(.01),visuals:Array(120).fill(.002),
  frames:Array.from({length:120},(_,i)=>({hash:String(i),clarity:80})),
  semantics:[{start:49,end:52,score:80,theme:'surprise',similarity:.5}],
  duration:120,target:15,threshold:0,offset:150,startLimit:45,endLimit:75};
}
test('Beschikbare gewichten vormen de volledige noemer',()=>{
 assert.deepEqual(estimate({hook:100,clarity:10,sharing:null}),{score:70,weightUsed:30});
 assert.equal(estimate({}).score,null);
 assert.deepEqual(estimate({hook:100,entertainment:0,emotion:0,story:0,independence:0,clarity:0,sharing:0}),{score:20,weightUsed:100});
});
test('NL gesprek zonder volumepiek behoudt vraag, antwoord en reactie met absolute bewijstijden',()=>{
 const c=inspect(example())[0];
 assert.deepEqual(c.context,[154,244]);
 assert.ok(c.start<=45&&c.end>=56);
 assert.equal(c.captions.length,3);
 assert.deepEqual(c.evidence.map(e=>e.time),[195,199,202]);
 assert.match(c.explanation,/Sprekerwissel/);
 assert.equal(new Set(c.titles).size,3);
 assert.ok(c.categories.includes('Wholesome'));
 assert.equal(c.components.sharing,null);
 assert.equal(inspect({...example(),threshold:100}).length,0);
});
test('Afgebroken antwoord, laadscherm, losse schreeuw en repetitief beeld vallen af',()=>{
 const input=example();
 input.segments[2].text='maar toen';
 assert.deepEqual(inspect(input),[]);
 input.segments[2].text='Loading please wait.';
 assert.deepEqual(inspect(input),[]);
 input.segments=[];input.levels[50]=.9;
 assert.deepEqual(inspect(input),[]);
 input.visuals.fill(.3);
 assert.deepEqual(inspect(input),[]);
});
test('Een afgeronde eerdere vraag verlengt de opbouw niet en een open vraag of ellips sluit de clip niet af',()=>{
 const input=example();
 input.segments.unshift({start:35,end:42,text:'Zullen we eerst wat anders bespreken?'});
 assert.ok(inspect(input).length);
 assert.ok(inspect(input).every(clip=>clip.start>42));
 for(const ending of ['Is hij daar echt zo blij mee?', 'En toen gebeurde er iets...','En toen gebeurde er iets…']){
  input.segments.at(-1).text=ending;
  assert.deepEqual(inspect(input),[]);
 }
});
test('Overlap en herhaald citaat over twee vensters worden herkend',()=>{
 const a={start:195,end:206,quoteKey:'dit is een lang genoeg citaat voor vergelijking'};
 assert.ok(duplicate(a,{start:205,end:215}));
 assert.ok(duplicate(a,{...a,start:320,end:331}));
 assert.ok(!duplicate(a,{start:206,end:220}));
});
test('Publieksmetingen gebruiken een lokale basislijn en weigeren ongeldige invoer',()=>{
 const chat=Array(120).fill(2);chat[50]=20;
 const data=signals({chat});
 assert.equal(data.audience.length,1);
 assert.equal(inspect({...example(),...data})[0].components.sharing,100);
 assert.throws(()=>signals({emotes:[-1]}));
 assert.throws(()=>signals({speakers:[null]}));
});
test('Engelse en Nederlandse aanwijzingen dekken alle tien filters',()=>{
 assert.equal(categories('Haha shocking unexpected crying oneens wow respawn toen ik failed trots op').length,10);
});
test('Ritmische pulsen en beweging rond de mond zijn geen bewijs voor lachen',()=>{
 const samples=new Float32Array(32000);
 for(const i of [3,8,13,18])samples.fill(.2,i*800,(i+1)*800);
 const pulses=require('../lib/highlights').bursts(samples);
 assert.equal(pulses[0],true);
 const data=example();
 data.pulses=[];data.pulses[49]=true;data.faces=[];
 data.faces[49]={faces:[{mouthChange:.2,lipMotion:15}]};
 const c=inspect(data)[0];
 assert.match(c.explanation,/Mondbreedte/);
 assert.ok(!c.categories.includes('Funny'));
 assert.ok(c.missing.includes('akoestische lachdetectie'));
});
