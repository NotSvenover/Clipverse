const test=require('node:test');
const assert=require('node:assert/strict');
const {select,assess}=require('../lib/comedy-four');
const {turns,outlinedFooter}=require('../lib/source-comedy');
const source={id:'a',media:{duration:90}};
const lines=(...sentences)=>sentences.map((text,i)=>text==='laugh'?{start:i*2,end:i*2+1,laugh:true}:{start:i*2,end:i*2+1.9,text});
test('a channel name is not proof someone appears in the clip',()=>{
 const [c]=select(source,exchange,[],[]);
 assert.equal(assess({...c,creator:'Marlon',hook:'Marlon has a point'}).pass,false);
 assert.equal(assess({...c,creator:'Marlon'}).pass,true);
});
test('repeated wordplay keeps the reaction but drops the explanation',()=>{
 const r=lines('I bought a book about elevators.', 'It has its ups and downs.', 'laugh', 'Get it? Elevators have ups and downs.');
 const [p]=select(source,r,[],[]);
 assert.equal(p.kind,'Woordspeling');
 assert.ok(p.end>=5&&p.end<=6);
 assert.deepEqual(select(source,r.slice(0,3),[],[]),[]);
 assert.deepEqual(select(source,r.filter(x=>!x.laugh),[],[]),[]);
 assert.deepEqual(select(source,r,[],[{...p,sourceId:'copy'}]),[]);
});
test('immediate yes needs a disappointed reply after the laugh',()=>{
 const r=lines('Would you rather have someone else here today?', 'Yes!', 'laugh', 'Fine, whatever.');
 assert.equal(select(source,r,[],[])[0].kind,'Te eerlijk');
 assert.deepEqual(select(source,r.slice(0,3),[],[]),[]);
});
test('an absurd suggestion needs an echoed object and laughter',()=>{
 const r=lines('I want a perfume.', 'What about a perfume that smells like a subway?', 'Subway perfume!', 'laugh','New topic.');
 assert.equal(select(source,r,[],[])[0].kind,'Absurd voorstel');
 assert.deepEqual(select(source,r.filter((_,i)=>i!==2),[],[]),[]);
});
test('a complaint needs an excuse and a retort',()=>{
 const r=lines('Can we look in the fridge?', 'But I was away.', 'How is it so dirty?', 'Just clean it.', 'laugh');
 assert.equal(select(source,r,[],[])[0].kind,'Excuus doorgeprikt');
 assert.deepEqual(select(source,r.filter((_,i)=>i!==1),[],[]),[]);
});
test('a visual callback keeps the silent insert and reply and stops before the next topic',()=>{
 const r=lines('Learn how to park', 'you absolute potato!', 'I was not even parking!', 'You absolute potato!', 'New topic.');
 for(const l of r.slice(2)){l.start+=4;l.end+=4}
 const [c]=select(source,r,[],[]);
 assert.equal(c.kind,'Referentiegrap');
 assert.ok(c.start===0&&c.end>=11.9&&c.end<=12);
 assert.deepEqual(c.captions.map(x=>x.text),r.slice(0,4).map(x=>x.text));
 assert.deepEqual(select(source,r.slice(0,3),[],[]),[]);
 assert.deepEqual(select(source,r.map((x,i)=>i===2?{...x,text:'I was not even walking!'}:x),[],[]),[]);
});
test('recurring outlined lettering requires several frames',()=>{
 const {occupiedHeader}=require('../lib/source-comedy');
 const frame=Buffer.alloc(320*180*3);
 for(let x=28;x<70;x+=4)frame.fill(255,3*(320*20+x),3*(320*20+x+1));
 assert.equal(occupiedHeader(frame),false);
 assert.equal(occupiedHeader(Buffer.concat(Array(6).fill(frame))),true);
 assert.equal(occupiedHeader(Buffer.alloc(frame.length*6)),false);
});
test('confirmed hesitation keeps time and respects manual corrections',()=>{
 const {hesitations}=require('../lib/caption-repair');
 const [r]=turns([{tStartMs:0,dDurationMs:1200,segs:[{utf8:'M chocolate cake'}]}]);
 const [fixed]=hesitations([r],'Mmm, chocolate cake');
 assert.equal(fixed.text,'Mmm, chocolate cake');
 assert.equal(fixed.words[0].start,r.words[0].start);
 assert.equal(hesitations([{...r,manual:true}],'Mmm chocolate cake')[0].text,r.text);
 assert.equal(hesitations([r],'My chocolate cake')[0].text,r.text);
});
const exchange=lines('What makes a Christmas movie?', 'It needs to feel festive.', 'So if I watch Batman is it a Christmas movie?', 'laugh','Next question.');
test('4.0 keeps the counterexample and laugh but stops before the next topic',()=>{
 const [c]=select(source,exchange,[],[]);
 assert.equal(c.kind,'Tegenvoorbeeld');
 assert.ok(c.end>=7&&c.end<=8);
 assert.equal(assess(c).pass,true);
 assert.equal(select(source,exchange,[],[c]).length,0);
 assert.equal(select(source,exchange,[],[{editorialFeedback:{titleVerdict:'rejected'},hook:c.hook}]).length,0);
 assert.ok(select(source,exchange,[],[{editorialFeedback:{titleVerdict:'rejected',titleReview:{revision:1}},hook:c.hook}]).length);
 assert.equal(assess({...c,peak:0}).pass,false);
 assert.equal(assess({...c,captions:[...c.captions,{start:7,end:8,text:'and because'}]}).pass,false);
});
test('4.0 no quota filler, sponsor or unchallenged definition',()=>{
 for(const rows of [lines('Hey bro','laugh','laugh'),exchange.slice(0,3),exchange.map((x,i)=>i===1?{...x,text:'Subscribe now.'}:x)])assert.deepEqual(select(source,rows,[],[]),[]);
});
test('4.0 a roast needs multiple answers and may exceed forty seconds',()=>{
 const rows=lines('That is the worst car ever.', 'You paid way too much.', 'Because I needed a car.', ...Array(17).fill('My mechanic was going to fix the brakes.'),'You spent how much?', 'It was a gift from my brother.', 'Moving on.');
 assert.equal(select(source,rows.slice(0,9),[],[]).length,0);
 const [p]=select(source,rows,[],[]);
 assert.ok(p.end>40&&p.end<=44);
});
test('sentence-level captions respect cue duration and the following speaker',()=>{
 const [a,b]=turns([{tStartMs:0,dDurationMs:3850,segs:[{utf8:'Could you repeat that please?'}]},{tStartMs:3100,dDurationMs:3000,segs:[{utf8:'I said hello.'}]}]);
 assert.equal(a.end,3.1);assert.equal(b.end,6.1);
 assert.ok(a.words.at(-1).start>2);
});
test('outline detection ignores isolated flashes',()=>{
 const f=Buffer.alloc(320*180*3);
 for(let x=130;x<160;x+=3)f.fill(255,3*(320*166+x),3*(320*166+x+1));
 assert.equal(outlinedFooter(f),0);
 assert.ok(outlinedFooter(Buffer.concat([f,f,f]))>.08);
});

test('late excuses need an early reaction, unlike an extended roast',()=>{
 const slow={...select(source,exchange,[],[])[0],kind:'Smoes',peak:15,end:18,captions:Array.from({length:9},(_,i)=>({...exchange[i%3],start:i*2,end:i*2+1.9}))};
 assert.equal(assess(slow).pass,false);
 assert.equal(assess(slow,[{time:7,score:.6}]).pass,true);
});
test('editorial taste changes ranking within the same joke type only',()=>{
 const [c]=select(source,exchange,[],[]);
 const prior=kind=>({kind,editorialFeedback:{momentVerdict:'keep'}});
 assert.equal(select(source,exchange,[],[prior(c.kind)])[0].score,c.score+2);
 assert.equal(select(source,exchange,[],[prior('Roast')])[0].score,c.score);
});
