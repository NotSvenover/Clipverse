const {command}=require('../lib/accounts');
const result=require('node:child_process').spawnSync('powershell.exe',['-NoProfile','-Command',command(process.argv[2],'setup')],{stdio:'inherit',windowsHide:true});
process.exitCode=result.status??1;
