'use strict';

// Short contrastive probes, in groups of three. Use the existing multilingual
// 3-utterance vector. Matches are local evidence, never assigned to a speaker.
// These are deliberately ordinary examples, without names or creator prompts.
const probes={
 plan:["Now it's my turn. Let me do it! I'll give it a shot.","He makes it look so easy. I wish we could try that.","Hey, can I borrow yours and have a go?"],
 failure:["I really should know this, but I just can't think of it.","Oh, I messed up! I got it wrong. I give up.","I have no idea. What was it again?"],
 decline:["No, I'm not going to let you do that.","There's no way. Absolutely not!","He said no. You can't do it."],
 praise:["I like how well you all get along. That's great.","That is impressive. You're really good at this.","I'm proud of you. Thanks so much."],
 result:["You got that right! You win.","That counts. We'll take it. We have a winner!","I made it! I pulled it off. I did it."],
 demonstrate:["Here is what I made. Take a look at it.","This is what we have for you. It's beautiful!","Here's the next one. Would you look at that?"],
 retell:["Wait, did you hear what he just said? He asked him that!","He looked at me and he goes, are you serious? And I was like, yes!","You really just said that to his face?"],
 ordinary:["I usually prefer it that way. We could do it later.","What do you have? I have a little bit. Can I have some?","Yeah, all right. You can put those over here, thank you."],
 technical:["Is it on? We can't hear you. I need to fix the microphone.","The stream isn't working. Let me set this up.","What time is it? When are we leaving?"]
};
const labels=Object.keys(probes),examples=Object.values(probes).flat();
const size=3;
function compare(matrix,dot){
 if(!Array.isArray(matrix)||matrix.length!==examples.length||!matrix[0]?.length||
    matrix.some(v=>!v||v.length!==matrix[0].length||!v.every(Number.isFinite)))return;
 return vector=>{
  if(vector?.length!==matrix[0].length)return;
  const scores=matrix.map(ref=>dot(vector,ref));
  if(!scores.every(s=>Number.isFinite(s)&&Math.abs(s)<=1.001))return;
  const local=labels.map((_,i)=>Math.max(...scores.slice(size*i,size*(i+1))));
  const control=Math.max(...local.slice(-2)),support={};
  // Embedding cosines are not probabilities. Only retain distinctive roles.
  local.slice(0,-2).forEach((value,i)=>{
   if(value>=.4&&value>control+.075)support[labels[i]]=Math.min(value,1);
  });
  if(Object.keys(support).length)return support;
 };
}
// Keep the two batches small even on CPU. Never re-encode transcript lines.
async function initialize(encode,dot){
 const matrix=[];
 for(let i=0;i<examples.length;i+=15)matrix.push(...await encode(examples.slice(i,i+15)));
 return compare(matrix,dot);
}
module.exports={examples,initialize,compare};
