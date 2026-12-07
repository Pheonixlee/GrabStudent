'use strict';
const fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
function atomic(db,operation){
  db.exec('BEGIN IMMEDIATE');
  try{const result=operation();db.exec('COMMIT');return result;}
  catch(error){db.exec('ROLLBACK');throw error;}
}
function openDatabase(filename){
  if(filename!==':memory:')fs.mkdirSync(path.dirname(filename),{recursive:true,mode:0o700});
  const db=new DatabaseSync(filename);
  try{
    db.exec('PRAGMA busy_timeout=8000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF;');
    atomic(db,()=>{
      const v=db.prepare('PRAGMA user_version').get().user_version;
      if(v>2)throw Error('The database is newer than this application. Upgrade the application before starting.');
      if(v===0)db.exec(fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8'));
      if(v<2)db.exec(fs.readFileSync(path.join(__dirname,'claims-v2.sql'),'utf8'));
    });
    if(process.platform!=='win32'&&filename!==':memory:')fs.chmodSync(filename,0o600);
    return db;
  }catch(e){db.close();throw e;}
}
module.exports={openDatabase,atomic};
