const test=require('node:test');
const assert=require('node:assert/strict');
const comedy=require('../lib/source-comedy');
const {captionKey}=require('../lib/ingest');
const {merge,repair}=require('../lib/caption-repair');
function line(text,start=0,timing='aligned'){
 const words=text.split(' ').map((text,i)=>({text,start:start+i,end:start+i+1}));
 return {text,start,end:words.at(-1).end,words,timing};
}
test('only recognised YouTube recordings resolve to caption cache keys',()=>{
 assert.equal(captionKey('https://youtu.be/abcd1234XYZ'),'abcd1234XYZ');
 assert.equal(captionKey('https://youtube.com/@creator'),undefined);
 assert.equal(captionKey('https://example.com/watch?v=abcd1234XYZ'),undefined);
});
test('ignore malformed markers and captions outside recording',()=>{
 const events=[{tStartMs:5000,segs:[{utf8:'[laughter]',tOffsetMs:250}]}];
 assert.deepEqual(comedy.markers(events,10),[5.25]);
 assert.deepEqual(comedy.markers(events,1),[]);
 assert.deepEqual(comedy.markers([{segs:[null],tStartMs:0}],10),[]);
});
test('repair a cut sentence once and keep the next line intact',()=>{
 const base=[line('Bacon was'),line('Next',4)];
 const tail=line('Bacon was born');
 const result=merge(base,[tail,tail]);
 assert.equal(result.map(c=>c.text).join(' '),'Bacon was born Next');
 assert.equal(result.at(-1).start,4);
 assert.equal(base[0].text,'Bacon was');
});
test('ignore unverified speech, short hallucinations and overlapping alternatives',()=>{
 const base=[line('He said'),line('hello',3)];
 assert.equal(merge(base,[line('I got',5),line('He said never mind'),line('all these words',6,'estimated')]),base);
});
test('match a previously imported joke even after restoring missing words',()=>{
 const original=[line('Now to the story of a pig that is inspiring others')];
 const fixed=[line('NOW to the story of a pig'),line('that is inspiring others. Chris P. Bacon')];
 assert.ok(comedy.opening(original));
 assert.equal(comedy.opening(original),comedy.opening(fixed));
 assert.equal(comedy.opening([line('No way')]),'');
});
test('manual text is protected before inference',async()=>{
 const base=[{...line('He paused'),manual:true}];
 assert.equal(await repair(base,[],new Float32Array(0),0),base);
});
