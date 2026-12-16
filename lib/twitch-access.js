const {vault}=require('./accounts');
function access(store=vault,request=fetch){
 let current,loading;
 async function exchange({clientId,secret}){
  const res=await request('https://id.twitch.tv/oauth2/token',{method:'POST',redirect:'error',
   signal:AbortSignal.timeout(12000),body:new URLSearchParams({client_id:clientId,client_secret:secret,grant_type:'client_credentials'})});
  if(!res.ok)throw Error('Twitch weigert deze gegevens.');
  const {access_token:token,expires_in:ttl}=await res.json();
  if(!token||!(ttl>0))throw Error('Geen geldig antwoord.');
  return {clientId,token,expires:Date.now()+ttl*1000};
 }
 async function get(){
  if(current?.expires>Date.now()+60000)return current;
  if(!loading)loading=(async()=>{
   try{
    const pair=await store('twitch');
    if(pair.secret)return current=await exchange(pair);
   }catch{}
   return {clientId:process.env.CLIPVERSE_TWITCH_CLIENT_ID?.trim(),token:process.env.CLIPVERSE_TWITCH_ACCESS_TOKEN?.trim()};
  })().finally(()=>loading=null);
  return loading;
 }
 async function connect(req,res){
  if(!['http://127.0.0.1:3212','http://localhost:3212'].includes(req.get('origin'))||!req.is('application/json'))return res.sendStatus(403);
  const {clientId,secret}=req.body||{};
  if(![clientId,secret].every(x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{10,150}$/.test(x)))return res.status(400).json({error:'Controleer beide Twitch-velden.'});
  try{
   if(loading)await loading;
   const result=await exchange({clientId,secret});
   await store('twitch',{clientId,secret});
   current=result;
   return res.json({connected:true});
  }catch{res.status(502).json({error:'Koppelen mislukt. Controleer de Twitch-appgegevens, je verbinding en de Windows-kluis.'})}
 }
 return {get,connect};
}
module.exports={access};
