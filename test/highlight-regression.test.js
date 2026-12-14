const test=require('node:test');
const assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const policy=require('../lib/highlights');

function fixture(name,segments,label,options={}){
 return {name,label,input:{
  levels:Array(85).fill(.012),visuals:Array(85).fill(.005),
  frames:Array.from({length:85},(_,i)=>({hash:String(i),clarity:80})),
  segments:segments.map(([start,end,text])=>({start,end,text})),
  semantics:[],duration:85,target:20,range:'auto',threshold:55,offset:0,startLimit:1,endLimit:83,
  ...options
 }};
}
const fixtures=[
 fixture('NL gesprek met pauze',[[12,17,'Wie won eigenlijk de allerlaatste ronde?'],[20,24,'Onverwacht won mijn broer met één hand!'],[24,27,'Wauw, dat hadden we allemaal gemist.']],[12,27]),
 fixture('EN snelle gaming-payoff',[[30,32,'How did you get past that door?'],[32.15,32.85,'Unexpected headshot right through the wall!'],[32.88,33.45,'Wow, that worked.']],[30,33.45]),
 fixture('EN snel antwoord met stille uitloop',[[22,25,'Who actually got past that door?'],[26,27.2,'Unexpected headshot right through the wall!']],[22,27.2],{
  startLimit:27,endLimit:27,levels:Array.from({length:85},(_,i)=>i>=25&&i<=27?.02:.001)
 }),
 fixture('EN sponsorpauze',[[39,43,'This stream is sponsored by Example.'],[43,48,'Wow, use our promo code for a discount!'],[48,53,'The link below gets you free delivery.']],null),
 fixture('NL advertentie',[[22,26,'Gebruik onze kortingscode voor de aanbieding.'],[26,30,'Wauw, de eerste week kost bijna niets!'],[30,34,'De actie loopt tot vrijdagavond.']],null),
 fixture('EN rustig gesprek',[[10,16,'We will meet in the studio on Tuesday.'],[16,22,'The keys are on the table by the door.']],null),
 fixture('NL geïsoleerde lawaaipiek',[],null,{levels:Array.from({length:85},(_,i)=>i===30?.9:.012)}),
 fixture('EN herhaalde tekst',[[12,17,'Wow this is unexpected, the game is over!'],[19,24,'Wow this is unexpected, the game is over!'],[30,35,'Wow this is unexpected, the game is over!']],null)
];

function measure(engine){
 const begin=performance.now();
 let clips=0,usable=0,missed=0,falseClips=0,boundaryError=0;
 for(let run=0;run<30;run++)for(const {input,label} of fixtures){
  const picks=[];
  for(const candidate of engine.inspect(input).sort((a,b)=>b.score-a.score)){
   if(!picks.some(other=>engine.duplicate(candidate,other)))picks.push(candidate);
  }
  if(run)continue;
  clips+=picks.length;
  const match=label&&picks.find(c=>c.start<=label[0]+.25&&c.end>=label[1]-.25);
  if(match){usable++;boundaryError+=(Math.abs(match.start-label[0])+Math.abs(match.end-label[1]))/2;}
  if(label&&!match)missed++;
  falseClips+=picks.length-Number(Boolean(match));
 }
 return {clips,usable,missed,falseClips,usablePerTen:clips?10*usable/clips:0,
  falsePerHour:falseClips*3600/fixtures.reduce((sum,f)=>sum+f.input.duration,0),
  meanBoundaryError:usable?boundaryError/usable:null,msPerSet:(performance.now()-begin)/30};
}

test('NL/EN selectie behoudt gelabelde momenten en blokkeert synthetische ruis en advertenties',()=>{
 const after=measure(policy);
 console.log('Huidig',after);
 if(process.env.CLIPVERSE_HIGHLIGHT_BASELINE){
  const original=require('node:fs').readFileSync(process.env.CLIPVERSE_HIGHLIGHT_BASELINE,'utf8');
  const baseline={exports:{}};
  new Function('module','require',original)(baseline,require('node:module').createRequire(require.resolve('../lib/highlights')));
  console.log('Nulmeting',measure(baseline.exports));
 }
 assert.equal(after.usable,3);
 assert.equal(after.falseClips,0);
 assert.ok(after.meanBoundaryError<.7);
});
