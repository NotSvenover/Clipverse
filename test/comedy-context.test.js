const test=require('node:test');
const assert=require('node:assert/strict');
const {select}=require('../lib/comedy-four');
const {rank}=require('../lib/selection-five');
const source={id:'s',creator:'Example',media:{duration:50}};
const line=(start,text)=>text?{start,end:start+1,text}:{start,end:start+1,laugh:true};
function picks(rows,history=[]){
 return rank(select(source,rows,[],history),source,[]);
}
test('An admission needs a laugh and keeps the first surprised response',()=>{
 const rows=[line(1,'Why are you laughing?'),line(2,"I don't know."),line(3,"I didn't even understand a word of that story."),line(4),line(5,'What?'),line(6,'Next topic.')];
 assert.equal(picks(rows.filter(x=>!x.laugh)).length,0);
 const [p]=picks(rows);
 assert.equal(p.captions.at(-1).text,'What?');
 assert.equal(p.end,6);
 assert.equal(picks(rows,[{sourceId:'s',start:2,end:4}]).length,0);
});
test('A physical fail needs a countdown, a request, a refusal and a laugh',()=>{
 const rows=[line(1,'This is hard.'),line(2,'Three'),line(3,'Two, one!'),line(4,'Stop!'),line(5,'Can you stand up holding all those?'),line(6,"I can't."),line(7)];
 assert.equal(picks(rows)[0].kind,'Fysieke misser');
 for(const i of [1,2,4,5,6])assert.equal(picks(rows.filter((_,k)=>i!==k)).length,0);
});
test('Visual setup counts in deduplication and is preserved by ranking',()=>{
 const rows=[line(0,'Okay.'),line(7,"I didn't even start yet, dude."),line(8,'Good job.'),line(9,'You already laughed at me.'),line(10)];
 const [p]=picks(rows);
 assert.ok(Math.abs(p.start-4.35)<.001);
 assert.equal(picks(rows,[{sourceId:'s',start:4,end:5}]).length,0);
 assert.equal(picks(rows.slice(0,-1)).length,0);
});
