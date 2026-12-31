const test=require('node:test'),assert=require('node:assert/strict');
const {detect,markers,merge,overlap,usedRanges,alreadyUsed}=require('../lib/interruptions');
test('a later analysis may use the missing middle of a previous edit in block time',()=>{
 const previous={start:155,end:235,segments:[{start:155,end:163},{start:222,end:235}]};
 const used=usedRanges([previous],150);
 assert.deepEqual(used,[[5,13],[72,85]]);
 assert.equal(alreadyUsed({start:30,end:48},used),false);
 assert.equal(alreadyUsed({start:9,end:17},used),true);
 assert.equal(alreadyUsed({start:72,end:79},used),true);
 assert.equal(alreadyUsed({start:13,end:72},used),false);
 assert.equal(alreadyUsed({start:30,end:48},usedRanges([{...previous,start:154}],150)),true);
 const response={start:14,end:90,segments:[{start:14,end:33},{start:85,end:90}]};
 assert.equal(alreadyUsed(response,used),false);
 assert.equal(alreadyUsed({...response,end:91},used),true);
 assert.equal(alreadyUsed(response,usedRanges([{start:237,end:243}],150)),true);
});
test('only retained source segments can conflict with ads and other clips',()=>{
 const assembled={start:5,end:850,segments:[{start:5,end:11},{start:842,end:850},{start:11,end:14}]};
 const gap={start:14,end:842};
 const {duplicate}=require('../lib/highlights');
 for(const fn of [overlap,duplicate]){
  assert.equal(fn(gap,assembled),false);
  assert.equal(fn(assembled,gap),false);
  assert.equal(fn(assembled,{start:841,end:845}),true);
  assert.equal(fn(assembled,{start:12,end:13}),true);
  assert.equal(fn(assembled,{...gap,signature:'other'}),false);
  assert.equal(fn({...assembled,start:6},gap),true);
 }
});
const scan=(text,extra={})=>detect({duration:30,segments:[{start:2,end:5,text}],...extra});
const fixed=Array(22).fill(0),moving=fixed.map(()=>.08);
test('Verkoop en sponsor in twee talen, ook over een zinsgrens',()=>{
 for(const t of ['Deze video wordt gesponsord door A','This stream is sponsored by A','Gebruik mijn kortingscode A voor 10% korting','Use promo code A for 20% off'])assert(scan(t)[0].confirmed,t);
 assert(detect({offset:150,duration:20,segments:[{start:1,end:3,text:'Use my code A'},{start:3,end:6,text:'BUY NOW'}]}).some(x=>x.confirmed&&x.start===151&&x.end===156));
});
test('Geen uitsluiting bij bespreking, HUD, merk, reactie of korte stilte',()=>{
 for(const t of ['In die reclame zeggen ze gebruik mijn code voor korting','The ad says use my code for a discount','This stream is not sponsored by X','Nike','Countdown','Wat een reactie!','Use code 1234','Use discount code A'])assert(!scan(t,{visuals:moving,levels:[0,0,.2]}).some(x=>x.confirmed),t);
 assert(!scan('wow',{visuals:fixed,levels:moving}).some(x=>x.confirmed));
});
test('Wachtbeeld, aftellen, storing, zwart en stilte combineren signalen',()=>{
 for(const t of ['starting soon','technische storing','stream begint over tien seconden'])assert(scan(t,{visuals:fixed}).some(x=>x.confirmed));
 assert(scan('five four three two one',{visuals:moving}).some(x=>!x.confirmed));
 assert(scan('',{visuals:moving,levels:fixed}).some(x=>!x.confirmed));
 assert(scan('',{visuals:fixed,levels:fixed,raw:Buffer.alloc(2304*22)}).filter(x=>x.confirmed).length===2);
});
test('Bronintervallen zijn halfopen en ongeldige markers geweigerd',()=>{
 assert.throws(()=>markers([{start:-1,end:2}]));
 const [x]=merge(markers([{start:4,end:7},{start:2,end:5}]));
 assert.equal(x.end,7);assert.equal(x.start,2);
 assert(overlap(x,{start:1,end:3}));assert(!overlap(x,{start:7,end:10}));
 assert.equal(require('../lib/resources').validate().skipBreaks,true);
 assert.equal(require('../lib/resources').validate({skipBreaks:false}).skipBreaks,false);
});

test('Alleen expliciete hoofdstukken, geen reviews of kapotte tijdcodes',()=>{
 const {providerBreaks}=require('../lib/interruptions');
 const chapters=['Ad break','Reclamepauze','Ad break reaction','Sponsor review'].map((title,i)=>({title,start_time:i*10,end_time:i*10+5}));
 assert.deepEqual(providerBreaks({chapters:[...chapters,null,{title:'Advertisement'}]}),markers([{start:0,end:5},{start:10,end:15}]));
});
test('Geen uitloop naar gameplay, stilte zonder beeld en numeriek aftellen blijven onzeker',()=>{
 const segments=[{start:1,end:3,text:'This video is sponsored by A'},{start:3,end:8,text:'Back to gameplay!'}];
 assert.equal(detect({duration:10,segments})[0].end,3);
 assert.equal(detect({duration:22,levels:fixed})[0].confirmed,false);
 assert.equal(scan('5, 4, 3, 2, 1',{visuals:moving})[0].confirmed,false);
 for(const t of ['Reacting to that commercial: use code A and buy now','In die advertentie zeggen ze gebruik code A voor korting'])
  assert(!scan(t).some(x=>x.confirmed));
});

test('Een langdurig stil en gepauzeerd gamescherm blijft beschikbaar voor beoordeling',()=>{
 const raw=Buffer.alloc(2304*fixed.length,80);
 for(let offset=0;offset<raw.length;offset+=2304)raw.fill(220,offset,offset+160);
 const hits=detect({duration:fixed.length,levels:fixed,visuals:fixed,raw});
 assert(hits.some(x=>x.reason==='Langdurige stilte'&&!x.confirmed));
 assert(!hits.some(x=>x.confirmed));
});
