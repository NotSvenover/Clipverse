const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {readFileSync}=require('node:fs');
const {suggestions,apply}=require('../lib/name-review');
const captions=require('../lib/short-captions');

const sourceId='source-A',clipId='clip-A';
function context(metadata={},glossary=[]){
 return {sourceId,clipId,source:{id:sourceId,...metadata},glossary};
}
function cue(text,start=1,flags=[]){
 const words=text.split(' ').map((word,i)=>({text:word,start:start+i*.3,end:start+i*.3+.25,
  ...(flags.includes(i)?{checkText:true}:{})}));
 return {start,end:words.at(-1).end,text,words,timing:'aligned',speaker:'S'};
}
function doc(...rows){
 return {id:clipId,sourceId,revision:1,segments:[{start:0,end:30}],captions:rows};
}
const person=context({title:'Inside Mai Cener’s new workshop'});
const product=context({},[{name:'Tap It',verified:true,sourceId}]);
const personDoc=()=>doc(cue('Maisen Ner owns a hill.'),cue('Other speech.',5));
const productDoc=()=>doc(cue('Try “Tapet?” now.',2,[1,2]));

test('a possessive title supports a missing word boundary even without ASR flags',()=>{
 const d=personDoc(),before=structuredClone(d);
 assert.deepEqual(captions.spellingChecks(d.captions,d.segments),[]);
 const items=suggestions(d,person);
 assert.equal(items.length,1);
 const item=items[0];
 assert.equal(item.from,'Maisen Ner');
 assert.equal(item.to,'Mai Cener');
 assert.equal(item.evidence,'Brontitel · Mai Cener');
 assert.equal(item.retime,true);
 assert.equal(item.start,d.captions[0].words[0].start);
 assert.equal(item.end,d.captions[0].words[1].end);
 assert.equal(captions.auditionWindow(item,d.segments).partial,false);
 const next=apply(d,person,item);
 assert.deepEqual(d,before);
 assert.equal(next[0].text,'Mai Cener owns a hill.');
 assert.equal(next[0].manual,true);
 assert.deepEqual(next[0].words.map(w=>[w.start,w.end]),before.captions[0].words.map(w=>[w.start,w.end]));
 assert.deepEqual(next[0].words.map(w=>!!w.estimated),[true,true,false,false,false]);
 assert.deepEqual(next[0].words.slice(2),before.captions[0].words.slice(2));
 assert.deepEqual(next[1],before.captions[1]);
 assert.equal(apply({...d,captions:next},person,item),null);
});

test('one marked vowel permits a local split with unchanged outer limits, punctuation and neighbouring checks',()=>{
 const d=productDoc(),w=d.captions[0].words;
 w[1].breakBefore=true;
 const [item]=suggestions(d,product);
 assert.equal(item.evidence,'Eigen woordenlijst · Tap It');
 assert.equal(item.to,'“Tap It?”');
 const next=apply(d,product,item);
 assert.equal(next[0].text,'Try “Tap It?” now.');
 const changed=next[0].words;
 assert.equal(changed[1].start,w[1].start);
 assert.equal(changed[1].end,changed[2].start);
 assert.equal(changed[2].end,w[1].end);
 assert.equal(changed[1].breakBefore,true);
 assert.deepEqual(changed.slice(1,3).map(x=>[x.estimated,x.checkText]),[[true,undefined],[true,undefined]]);
 assert.deepEqual(changed[0],w[0]);
 assert.deepEqual(changed[3],w[2]);
 assert.equal(captions.spellingChecks(next,d.segments)[0].j,3);
 assert.equal(captions.timedWords(next[0]),changed);
 assert.equal(w[1].checkText,true);
});

test('a repeated ASR guess and a filename provide no evidence',()=>{
 const d=doc(cue('Tapet!',1,[0]),cue('Tapet?',4,[0]),cue('Tapet.',7,[0]));
 for(const ctx of [context(),context({name:'Tap It',url:'https://example.invalid/TapIt'}),
  context({title:'Tap It Today'}),context({title:'Link https://example.invalid/ "Tap It"'}),
  context({title:'<b>"Tap It"</b>'}),context({},['Tap It',{name:'Tap It',verified:1}]),
  context({},[{name:'Tap It',verified:true,sourceId:'other'}])]){
  assert.deepEqual(suggestions(d,ctx),[]);
 }
 assert.equal(suggestions(d,product).length,3);
 assert.equal(suggestions(d,context({},[{name:'Tap It',userProvided:true}])).length,3);
 assert.equal(suggestions(d,context({title:'Meet "Tap It"'}))[0].basis,'title');
});

test('creator evidence preserves a suffix, measured word timing, emphasis and unrelated checks',()=>{
 const d=doc(cue('See Maddeline’s tools.',1,[1,2]));
 d.captions[0].words[1].emphasis=true;
 const ctx=context({creator:'Madeline'});
 const [item]=suggestions(d,ctx);
 assert.equal(item.basis,'creator');
 assert.equal(item.retime,false);
 const next=apply(d,ctx,item);
 assert.equal(next[0].text,'See Madeline’s tools.');
 assert.deepEqual(next[0].words[1],{text:'Madeline’s',start:1.3,end:1.55,emphasis:true});
 assert.equal(next[0].words[2].checkText,true);
});

test('do not guess a short name, use a neighbouring flag, rewrite correct text or choose a competing spelling',()=>{
 for(const c of [cue('Tapet!'),cue('tapet.',1,[0]),cue('Tapot!',1),cue('Tupet!',1,[0]),
  cue('Tapit!'),cue('Taper!',1,[0]),cue('Tap It!',1,[0,1]),cue('Tap Et!',1,[0])]){
  assert.deepEqual(suggestions(doc(c),product),[]);
 }
 const ambiguous=context(person.source,[{name:'Mai Sener',userProvided:true}]);
 assert.deepEqual(suggestions(personDoc(),ambiguous),[]);
 const overlap=context({creator:'Maddeline Doe'},[{name:'Madeline',verified:true}]);
 assert.deepEqual(suggestions(doc(cue('Maddeline Doe')),overlap),[]);
});

test('no bridging over punctuation, cue breaks, cuts, manual breaks or pauses',()=>{
 const docs=[doc(cue('Maisen, Ner')),doc(cue('Maisen'),cue('Ner',1.3)),doc(cue('Maisen ner'))];
 const cut=personDoc();
 cut.segments=[{start:0,end:1.28},{start:1.28,end:5}];
 const paused=personDoc();
 paused.captions[0].words[0].end=1.05;
 const broken=personDoc();
 broken.captions[0].words[1].breakBefore=true;
 for(const d of [...docs,cut,paused,broken])assert.deepEqual(suggestions(d,person),[]);
});

test('respect current source, clip, lock, manual edits and alignment safeguards',()=>{
 for(const edit of [d=>{d.sourceId='other'},d=>{d.id='other'},d=>{d.locks={captions:true}},
  d=>{d.segments=[]},d=>{d.segments[0].end=NaN},d=>{d.captions[0].manual=true},
  d=>{d.captions[0].repetitionDetected=true},d=>{d.captions[0].blocked=true},
  d=>{d.captions[0].loopAdjusted=true},d=>{d.captions[0].words[0].manual=true},
  d=>{d.captions[0].words[1]=null},d=>{d.captions[0].words[0].end=2},
  d=>{d.captions[0].text='Different.'}]){
  const d=personDoc();edit(d);
  assert.deepEqual(suggestions(d,person),[]);
 }
 assert.deepEqual(suggestions(personDoc(),{...person,sourceId:undefined}),[]);
 assert.deepEqual(suggestions(personDoc(),{...person,source:{...person.source,id:'other'}}),[]);
 const d=productDoc();
 d.captions[0].words[1].emphasis=true;
 assert.deepEqual(suggestions(d,product),[]);
});

test('revalidate changed evidence, range, revision, caption and proposal at confirmation',()=>{
 const d=personDoc(),[item]=suggestions(d,person);
 for(const patch of [{j:3},{to:'Forged'},{sourceId:'other'},{part:4},{start:10},{stamp:'old'}]){
  assert.equal(apply(d,person,{...item,...patch}),null);
 }
 assert.equal(apply(d,context(),item),null);
 assert.equal(apply({...d,revision:2},person,item),null);
 assert.equal(apply({...d,segments:[{start:0,end:12}]},person,item),null);
 d.captions[0].words[0].start+=.01;
 assert.equal(apply(d,person,item),null);
});

test('mounted order and fallback range work on an editor draft without embedded IDs',()=>{
 const captions=[cue('Tapet!',2,[0]),cue('Tapet!',6,[0])];
 const items=suggestions({captions,segments:[{start:5,end:7},{start:0,end:3}]},product);
 assert.deepEqual(items.map(x=>[x.i,x.part]),[[1,0],[0,1]]);
 assert.equal(suggestions({captions,start:5,end:7},product).length,1);
 assert.equal(suggestions({captions,start:0,end:2.1},product).length,0);
 const d={captions,start:5,end:7};
 const [item]=suggestions(d,product);
 assert.equal(apply(d,{...product,clipId:'other'},item),null);
 assert.deepEqual(suggestions({captions,segments:[{start:1,end:2.1},{start:0,end:3}]},product),[]);
});

test('a local merge preserves outer bounds and a word break at the start',()=>{
 const d=doc(cue('See Made Line, please.'));
 const ctx=context({creator:'Madeline'});
 const words=d.captions[0].words;
 words[1].breakBefore=true;
 const [item]=suggestions(d,ctx);
 assert.equal(item.count,2);
 const next=apply(d,ctx,item)[0];
 assert.equal(next.text,'See Madeline, please.');
 assert.deepEqual(next.words[1],{text:'Madeline,',start:words[1].start,end:words[2].end,estimated:true,breakBefore:true});
 assert.deepEqual(next.words[2],words[3]);
});

test('CLAUGH focus skips the shifted name and still highlights the next measured word',()=>{
 const d=personDoc(),[item]=suggestions(d,person);
 const next=apply(d,person,item);
 const rendered=captions.captionsFor({start:0,end:4,captions:next,captionStyle:'claugh',captionFlow:'focus',
  emphasis:true,safeZone:'tiktok',layout:'blur',preset:'viral-streamer',wordsPerGroup:4});
 assert.ok(rendered.warnings.some(w=>w.includes('woordtijd')));
 const opening=rendered.preview.filter(row=>row.from<next[0].words[2].start);
 assert.ok(opening.some(row=>row.text.includes('MAI')&&row.text.includes('CENER')));
 assert.ok(opening.every(row=>!row.text.includes('\\1c&H')));
 assert.ok(rendered.preview.some(row=>row.from===next[0].words[2].start&&/\\1c&H\w+&\}OWNS/.test(row.text)));
});

test('honour caption limits, minimum spans, source scope and the glossary size limit',()=>{
 const full=doc(cue('Tapet '+Array(99).fill('go').join(' '),0,[0]));
 assert.deepEqual(suggestions(full,product),[]);
 const short=productDoc();
 short.captions[0].words[1].end=short.captions[0].words[1].start+.06;
 assert.deepEqual(suggestions(short,product),[]);
 const other={...product,sourceId:'other',source:{id:'other'}};
 assert.deepEqual(suggestions({...productDoc(),sourceId:'other'},other),[]);
 assert.deepEqual(suggestions(productDoc(),context({},Array(129).fill(product.glossary[0]))),[]);
 assert.deepEqual(suggestions(doc(...Array(501).fill(cue('Tapet',1,[0]))),product),[]);
});

test('browser global works without a Node runtime or network and fails closed before caption tools load',()=>{
 const src=readFileSync(require.resolve('../lib/name-review'),'utf8');
 const sandbox={clipverseCaptions:captions};
 vm.runInNewContext(src,sandbox);
 const d=personDoc(),api=sandbox.clipverseNameReview;
 const [item]=api.suggestions(d,person);
 assert.equal(api.apply(d,person,item)[0].text,'Mai Cener owns a hill.');
 const empty={};
 vm.runInNewContext(src,empty);
 assert.equal(empty.clipverseNameReview.suggestions(d,person).length,0);
});
