'use strict';
const {backup}=require('node:sqlite'),fs=require('node:fs'),path=require('node:path');
const {configuration}=require('../server/config.cjs'),{openDatabase}=require('../server/db.cjs');
async function main(){
  const cfg=configuration(),out=path.resolve(process.argv[2]||path.join(cfg.root,'backups',`grabstudent-${new Date().toISOString().replace(/[:.]/g,'-')}.sqlite`));
  if(fs.existsSync(out))throw Error('Choose a new backup filename.');fs.mkdirSync(path.dirname(out),{recursive:true,mode:0o700});
  const db=openDatabase(cfg.dbPath);
  try{await backup(db,out);if(process.platform!=='win32')fs.chmodSync(out,0o600);console.log('Database backup saved to '+out);}finally{db.close();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
