// For a trusted local collector that has already verified the event transport
// and mapped arrival to the current recording timeline.
function counts(platform,channel,start,length,events){
 if(!['Twitch','Kick'].includes(platform)||!channel||!Number.isSafeInteger(length)||length<16||length>120||
  !Array.isArray(events)||events.length>3000)throw Error('Ongeldige Twitch- of Kick-chatbatch (16–120 seconden).');
 const chat=Array(length).fill(0),emotes=Array(length).fill(0);
 const messages=new Set(),senders=new Set(),emoteSenders=new Set();
 for(const {second,type,event} of events.filter(item=>item&&typeof item==='object')){
  const twitch=platform==='Twitch';
  if(type!==(twitch?'channel.chat.message':'chat.message.sent'))continue;
  const room=twitch?event?.broadcaster_user_login:event?.broadcaster?.channel_slug;
  const sender=twitch?event?.chatter_user_id:event?.sender?.user_id;
  const id=event?.message_id,index=second-start;
  if(typeof room!=='string'||room.toLowerCase()!==channel.toLowerCase()||
   !Number.isSafeInteger(second)||index<0||index>=length||!sender||typeof id!=='string'||!id||messages.has(id))continue;
  messages.add(id);
  const key=index+':'+sender;
  if(!senders.has(key)){senders.add(key);chat[index]++;}
  const hasEmote=twitch?event.message?.fragments?.some?.(fragment=>fragment?.type==='emote'):Array.isArray(event.emotes)&&event.emotes.length;
  if(hasEmote&&!emoteSenders.has(key)){emoteSenders.add(key);emotes[index]++;}
 }
 return {chat,emotes};
}
module.exports={counts};
