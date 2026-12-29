'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {searchBudget}=require('../lib/archive-service');
test('local capacity waits do not spend or renew the quick search transfer budget',()=>{
 let clock=0;
 const budget=searchBudget(new AbortController().signal,true,50000,()=>clock);
 clock+=20000;budget.pause();clock+=500000;budget.resume();
 assert.equal(budget.signal.aborted,false);
 clock+=30000;budget.pause();budget.resume();
 assert.equal(budget.signal.reason.name,'TimeoutError');
});
test('manual stop still interrupts the archive during a local wait',()=>{
 const user=new AbortController(),budget=searchBudget(user.signal,true);
 budget.pause();user.abort();budget.resume();
 assert.equal(budget.signal.reason.name,'AbortError');
});
