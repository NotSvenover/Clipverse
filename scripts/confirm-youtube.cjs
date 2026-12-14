const {command}=require('../lib/accounts')
const {spawnSync}=require('node:child_process')
function vault(action,input=''){
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command('youtube',action)],{input,encoding:'utf8',windowsHide:true})
 if(r.status!==0)throw Error('Kluis niet beschikbaar')
 return r.stdout.trim()
}
async function run(){
 const initial=vault('read')
 const data=JSON.parse(Buffer.from(initial,'base64').toString())
 if(!data.client||!data.secret||data.profile||data.approved) return console.log('Controleer de bestaande koppeling in Accounts.')
 if(process.argv.includes('--check'))return console.log('Configuratie aanwezig')
 const rl=require('node:readline/promises').createInterface({input:process.stdin,output:process.stdout})
 let answer
 try{answer=await rl.question('Is YouTube Data API v3 voor Clipverse toegestaan voor jouw account (kanaal lezen en uploads)? Typ ja om dit lokaal te bevestigen: ')}finally{rl.close()}
 if(answer.trim().toLowerCase()!=='ja')return console.log('Geen wijzigingen.')
 if(vault('read')!==initial)throw Error()
 data.approved=true
 vault('write',Buffer.from(JSON.stringify(data)).toString('base64'))
 console.log('Open Clipverse in je browser. Kies Accounts vernieuwen en dan YouTube koppelen.')
}
run().catch(()=>{console.error('Controleer je Windows-kluis en de YouTube-configuratie.');process.exitCode=1})
