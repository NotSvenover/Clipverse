'use strict';
// Explicit local import only. Never fetch model weights from the editor.
const {install}=require('../lib/parakeet-model');
if(process.argv.length!==3){
 console.error('Gebruik node scripts/setup-parakeet.js <lokale modelmap>');
 process.exitCode=2;
}else{
 install(require('node:path').resolve(process.argv[2])).then(copied=>{
  console.log(copied?'Lokaal spraakmodel gecontroleerd en geïnstalleerd.':'Spraakmodel al aanwezig en gecontroleerd.');
 }).catch(error=>{console.error(error.message);process.exitCode=1;});
}
