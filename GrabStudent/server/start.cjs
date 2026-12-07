'use strict';
const {configuration}=require('./config.cjs'),{openDatabase}=require('./db.cjs'),{bootstrapAdmin,cleanup}=require('./auth.cjs'),{createApp}=require('./app.cjs');
async function start(){
  const cfg=configuration(),db=openDatabase(cfg.dbPath);
  cleanup(db);
  const server=createApp(cfg,db);
  const maintenance=setInterval(()=>{try{cleanup(db);}catch{console.error('Scheduled database cleanup will retry.');}},30*60000);maintenance.unref();
  server.on('error',e=>{console.error('Could not start Student Grab:',e.message);clearInterval(maintenance);db.close();process.exitCode=1;});
  server.listen(cfg.port,cfg.host,async()=>{
    let admin;
    try{admin=cfg.production?null:await bootstrapAdmin(db);}
    catch(error){console.error('Administrator initialization failed:',error.message);clearInterval(maintenance);server.close(()=>db.close());process.exitCode=1;return;}
    const base=cfg.origin||`http://${cfg.host}:${cfg.port}`;
    console.log(`\nStudent Grab is running\nStudent sign-in: ${base}/login\nAdministrator sign-in: ${base}/admin/login\nDatabase: ${cfg.dbPath}`);
    if(admin)console.log(`\nFirst administrator login: ${admin.login}\nOne-time display of administrator password: ${admin.password}\nSave this in your password manager. You can change it after signing in.`);
    if(cfg.production&&!db.prepare("SELECT id FROM users WHERE role='admin'").get())console.log('Create the first administrator with: node tools/admin.cjs create');
    if(process.argv.includes('--open')&&!cfg.production&&process.platform==='win32'){
      require('node:child_process').spawn('rundll32.exe',['url.dll,FileProtocolHandler',base+'/login'],{detached:true,stdio:'ignore',windowsHide:true}).unref();
    }
  });
  const stop=()=>{clearInterval(maintenance);server.close(()=>{db.close();process.exit(0);});};
  process.once('SIGTERM',stop);process.once('SIGINT',stop);
}
start().catch(e=>{console.error(e.message);process.exitCode=1;});
