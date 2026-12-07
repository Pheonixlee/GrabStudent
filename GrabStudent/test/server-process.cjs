'use strict';
// Independent OS processes exercise SQLite locking across connections.
const {configuration}=require('../server/config.cjs'),{openDatabase}=require('../server/db.cjs'),{createApp}=require('../server/app.cjs');
const cfg=configuration({DB_PATH:process.env.SG_TEST_DB,PUBLIC_ORIGIN:'http://localhost',NODE_ENV:'test'});
const db=openDatabase(cfg.dbPath),server=createApp(cfg,db);
server.listen(process.env.SG_TEST_PIPE,()=>process.send({ready:true}));
const stop=()=>{server.close(()=>{db.close();process.exit(0);});server.closeAllConnections();};
process.on('message',m=>{if(m==='stop')stop();});process.on('disconnect',stop);
