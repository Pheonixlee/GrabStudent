'use strict';
const {configuration}=require('../server/config.cjs'),{openDatabase}=require('../server/db.cjs'),{bootstrapAdmin}=require('../server/auth.cjs');
const readline=require('node:readline/promises');
async function main(){
  const mode=process.argv[2]||'create';if(!['create','reset'].includes(mode))throw Error('Usage: node tools/admin.cjs create | reset');
  const cfg=configuration(),db=openDatabase(cfg.dbPath);
  try{
    if(mode==='reset'){
      const input=readline.createInterface({input:process.stdin,output:process.stdout});
      try{if(await input.question('Reset the administrator password and sign out its sessions? Type RESET to continue: ')!=='RESET'){console.log('No changes.');return;}}finally{input.close();}
    }
    const account=await bootstrapAdmin(db,mode==='reset');
    if(account)console.log(`Administrator login: ${account.login}\nGenerated password (shown once): ${account.password}`);
    else console.log('An administrator already exists. Use the reset command if you need a new password.');
  }finally{db.close();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
