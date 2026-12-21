const assert=require('node:assert/strict')
const test=require('node:test')
const {layout}=require('../public/motion/engine')
test('Motion groups consecutive shots, preserves source data and resets each chapter',()=>{
 const shot={scene:'bed',duration:1.75,text:'abc'}
 const rows=layout([shot,shot,{...shot,scene:'row'},shot])
 assert.deepEqual(rows.map(s=>s.step),[0,1,0,0])
 assert.equal(rows.at(-1).end,7)
 assert.equal(shot.start,undefined)
})
test('Motion rejects unknown props and invalid timing',()=>{
 for(const duration of [0,NaN,Infinity,-2])assert.throws(()=>layout([{scene:'bed',duration,text:''}]))
 assert.throws(()=>layout([{scene:'unknown',duration:2,text:''}]))
})
