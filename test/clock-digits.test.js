'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {readClock,readNear}=require('../lib/clock-digits');

// Synthetic clock face. # is solid and + is a half-width edge.
const zero=['.+###+.','.##+##.','+#...#+','##...##','#+...+#','##...##','+#...#+','.##+##.','.+###+.'];
const two=['.+###..','+#++##.','.....#+','....+#.','...+##.','..+##..','.+##...','.##+++.','+#####+'];
const eight=['..###..','.##+##.','.#...#.','.##+##.','.#####.','+#...#+','+#...#+','.##+##.','.+###+.'];
function face({active=false,x=0,y=0,tens=two,last=zero}={}){
 const bg=active?64:154,fg=active?242:100;
 const frame=Buffer.alloc(80*32,bg);
 function glyph(left,rows){
  rows.forEach((row,j)=>[...row].forEach((value,i)=>{
   const k=(8+y+j*2)*80+left+x+i*2;
   if(value!=='.')frame[k]=frame[k+80]=fg;
   if(value==='#')frame[k+1]=frame[k+81]=fg;
  }));
 }
 glyph(23,zero);
 glyph(38,['...','...','.#.','.#.','...','...','.#.','.#.','...']);
 glyph(46,tens);
 glyph(60,last);
 return frame;
}

test('reads only the visible clock, including repeated times and both polarities',()=>{
 for(const active of [true,false]){
  const frame=face({active,x:2,y:-1});
  assert.equal(readClock(frame),'0:20');
  assert.equal(readClock(frame),'0:20');
  assert.equal(readClock(face({active,last:eight})),'0:28');
 }
});
test('rejects missing, obscured or out-of-range clock readings',()=>{
 const missingColon=face(),blocked=face();
 for(let y=8;y<26;y++){
  missingColon.fill(154,y*80+38,y*80+44);
  blocked.fill(100,y*80+61,y*80+70);
 }
 for(const frame of [undefined,[],Buffer.alloc(2559),Buffer.alloc(2560,155),
   missingColon,blocked,face({last:[]}),face({tens:eight})]){
  assert.equal(readClock(frame),null);
 }
});
test('rejects ambiguous digits during a transition',()=>{
 const frame=face(),next=face({last:eight});
 for(let y=8;y<26;y+=2)frame.set(next.subarray(y*80,(y+1)*80),y*80);
 assert.equal(readClock(frame),null);
});
test('the near clock has two light-on-dark palettes and must still match a whole face',()=>{
 for(const [bg,ink] of [[36,240],[62,134]]){
  const frame=face({active:true}).map(v=>v===64?bg:ink);
  assert.equal(readNear(frame),'0:20');
  frame.fill(bg);
  assert.equal(readNear(frame),null);
 }
 assert.equal(readNear(face()),null);
 assert.equal(readNear(null),null);
});
