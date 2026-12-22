const test=require('node:test');
const assert=require('node:assert/strict');
const {speechPass}=require('../lib/speech');
test('Restart stops Whisper inside the current window without changing logits',async()=>{
 const controller=new AbortController(),reason=Error('restart');
 const model=async(_,options)=>{
  const scores={};
  assert.equal(options.logits_processor([],scores),scores);
  assert.ok(options.max_new_tokens>0);
  controller.abort(reason);
  options.logits_processor([],scores);
  assert.fail('decoded past restart');
 };
 await assert.rejects(speechPass(model,[],{},controller.signal),err=>err===reason);
});
