const test=require('node:test');
const assert=require('node:assert/strict');
const {situation,phrases,localReactions}=require('../lib/situation');
const {select,stageCenter}=require('../lib/source-comedy');
test('Autograph framing includes a prop and ignores a thin curtain edge',()=>{
 const pixels=Buffer.alloc(160*90,210);
 for(let y=20;y<60;y++){
  pixels.fill(65,160*y+24,160*y+77);
  pixels.fill(120,160*y+125,160*y+128);
 }
 assert.ok(stageCenter(pixels,0,.4)<.33);
 assert.equal(stageCenter(Buffer.alloc(160*90),0,.4),.4);
});
test('Franchise correction keeps timing and protects manual captions',()=>{
 const {movieNames}=require('../lib/situation');
 const c={text:'Ang was my favorite movie.',words:'Ang was my favorite movie.'.split(' ').map((text,start)=>({text,start,end:start+1}))};
 const [fixed,manual]=movieNames([c,{...c,manual:true}],'Meeting the Avengers');
 assert.equal(fixed.text,'Endgame was my favorite movie.');
 assert.equal(fixed.words[0].end,1);
 assert.equal(manual.text,c.text);
 assert.equal(movieNames([c],'Unrelated')[0],c);
});
const lines=(...texts)=>texts.map(text=>({text}));
test('Use a setup instead of spoiling the refusal',()=>{
 const t=situation(lines('I have a poster.','Can you sign it?', 'I don’t want to sign that.'),'Milo Live');
 assert.equal(t.hook,'A fan asked Milo to sign this poster');
 assert.equal(t.hookAccent,'this poster');
 assert.ok(t.strength>7);
});
test('Use the subject of the exchange without requiring a known channel',()=>{
 const t=situation(lines('What was your favourite song?', 'You better say the right one.'),'Mila Live');
 assert.equal(t.hook,'Mila had to pick the right song');
 assert.equal(t.hookAccent,'the right song');
 assert.equal(situation(lines('What is your phone number?'),'Mila'),undefined);
});
test('A shared sentence from the middle identifies an uploaded cut',()=>{
 const a=phrases(lines('Do you remember that one time I tried to explain the rules to your dog?'));
 assert.ok(phrases(lines('Wait! That one time I tried to explain the rules to your dog!')).some(t=>a.includes(t)));
 assert.deepEqual(phrases(lines('Wait!')),[]);
});
test('Audio-supported reaction requires a timed lead-in and a full reply',()=>{
 const l=lines('How did your car go from here?', 'What?!','You need driving lessons.').map((c,i)=>({...c,words:[{text:c.text}],start:i*4,end:i*4+3}));
 const hits=[{time:7.1,score:.3}];
 assert.equal(localReactions(l,hits,20)[0].end,11.16);
 assert.equal(localReactions(l,[],20).length,0);
 assert.equal(localReactions(l.slice(0,2),hits,20).length,0);
});
test('Do not cut the answer to an autograph request at the first laugh',()=>{
 const events=['I have a photo.', 'Can you sign it?', 'Please.', '[laughter]', 'Oh.', 'Are you sure?', 'Nah, I don’t want to sign that.', 'Next.'].map((utf8,i)=>({tStartMs:[0,2000,5300,7000,7700,9000,12000,15000][i],segs:[{utf8}]}));
 const [c]=select(events,[{time:7,score:.5}],{creator:'Milo',media:{duration:20}});
 assert.match(c.captions.at(-1).text,/Nah/);
 assert.ok(c.end<15);
});
