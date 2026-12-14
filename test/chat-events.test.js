const test=require('node:test');
const assert=require('node:assert/strict');
const {counts}=require('../lib/chat-events');
const {signals}=require('../lib/highlights');

for(const platform of ['Twitch','Kick'])test(platform+' chatbatch gebruikt unieke afzenders en opnamepositie',()=>{
 const item=(id,sender,room='kanaal',second=120)=>({
  second,type:platform==='Twitch'?'channel.chat.message':'chat.message.sent',
  event:platform==='Twitch'?{message_id:id,broadcaster_user_login:room,chatter_user_id:sender,message:{fragments:[{type:'emote'}]}}:
   {message_id:id,broadcaster:{channel_slug:room},sender:{user_id:sender},emotes:[{}]}
 });
 const one=item('a',1);
 const batch=counts(platform,'kanaal',100,30,[one,one,item('b',1),item('c',2),item('d',3),item('e',4,'ander'),item('f',5,'kanaal',92)]);
 assert.equal(batch.chat[20],3);
 assert.equal(batch.emotes[20],3);
 assert.equal(batch.chat.reduce((a,b)=>a+b),3);
 assert.ok(signals(batch).audience.some(peak=>peak.time===20));
 assert.throws(()=>counts(platform,'kanaal',100,121,[]));
});
