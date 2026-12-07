'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),net=require('node:net'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite'),{spawn,spawnSync}=require('node:child_process'),{once}=require('node:events'),{randomUUID}=require('node:crypto');
const {app,temp,root,report,member,route}=require('./kit.cjs');
const {check,save}=report('operations'),{openDatabase}=app('db'),A=app('auth'),R=app('rides'),S=app('security'),{configuration}=app('config');
const envFor=file=>({...process.env,DB_PATH:file,HOST:'127.0.0.1',PORT:'8787',NODE_ENV:'test',PUBLIC_ORIGIN:'',RESEND_API_KEY:'',MAIL_FROM:'',SCHOOL_DOMAINS:'siswa.ukm.edu.my',TRUST_PROXY:'0'});
const cli=(file,args,input)=>spawnSync(process.execPath,args,{cwd:root,env:envFor(file),encoding:'utf8',input,timeout:15000,windowsHide:true});
async function main(){
  const tmp=temp('operations');
  try{
    await check('OP-01','Database distributed with the release','All nine tables are empty, schema version is 2, integrity passes and there are no foreign-key violations.',async()=>{
      const file=path.join(tmp.folder,'packaged.sqlite');fs.copyFileSync(path.join(root,'data','grabstudent.sqlite'),file);
      const db=new DatabaseSync(file,{readOnly:true});
      try{assert.equal(db.prepare('PRAGMA user_version').get().user_version,2);assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
        assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
        for(const table of ['users','sessions','rides','ride_events','ride_claims','challenges','feedback','audit','rate_limits'])assert.equal(db.prepare('SELECT count(*) n FROM '+table).get().n,0,table);
      }finally{db.close();}
      return 'Schema v2; 9 empty application tables; integrity ok; zero foreign-key violations.';
    });
    await check('OP-02','Upgrade a populated v1 database','Migration restores prior claims from event history and blocks reclaim by a driver who released the ride. A second startup is idempotent.',async()=>{
      const file=path.join(tmp.folder,'legacy.sqlite'),old=new DatabaseSync(file);old.exec(fs.readFileSync(path.join(root,'server','schema.sql'),'utf8'));
      const p=member(old,'Migration Passenger','passenger'),d=member(old,'Migration Driver','driver');
      const now=Date.now();old.prepare("INSERT INTO rides(id,passenger_id,request_key,pickup,pickup_district,dropoff,dropoff_district,status,version,created_at,updated_at) VALUES(1,?,?,?,?,?,?,'open',3,?,?)")
        .run(p.id,'legacy-request-01','UKM gate','Hulu Langat','Klang town','Klang',now,now);
      const event=old.prepare('INSERT INTO ride_events(ride_id,actor_id,version,status,action,at) VALUES(1,?,?,?,?,?)');
      event.run(p.id,1,'open','request',now);event.run(d.id,2,'claimed','claim',now);event.run(d.id,3,'open','release',now);
      assert.equal(old.prepare('PRAGMA user_version').get().user_version,1);old.close();
      for(let pass=0;pass<2;pass++){const db=openDatabase(file);try{assert.equal(db.prepare('PRAGMA user_version').get().user_version,2);
        assert.equal(db.prepare('SELECT count(*) n FROM ride_claims').get().n,1);
        assert.throws(()=>R.transition(db,1,d,{action:'claim',version:3}),e=>e.code==='ALREADY_CLAIMED');
        assert.equal(db.prepare('SELECT count(*) n FROM ride_events').get().n,3);}finally{db.close();}}
      return 'Historical claim backfilled once; past driver rejected after both migration and restart; three original events retained.';
    });
    await check('OP-03','Future schema version','Startup rejects an unsupported newer schema and preserves the original version and data.',async()=>{
      const file=path.join(tmp.folder,'future.sqlite');let db=new DatabaseSync(file);db.exec("CREATE TABLE marker(value TEXT); INSERT INTO marker VALUES('keep'); PRAGMA user_version=3;");db.close();
      assert.throws(()=>openDatabase(file),/newer/);db=new DatabaseSync(file,{readOnly:true});
      try{assert.equal(db.prepare('PRAGMA user_version').get().user_version,3);assert.equal(db.prepare('SELECT value FROM marker').get().value,'keep');}finally{db.close();}
      return 'Version 3 rejected; schema number and marker row preserved.';
    });
    await check('OP-04','Online backup, isolated restore and resumed trip','The official backup command preserves accounts, an active trip, a completed trip and feedback. The restored copy can resume independently.',async()=>{
      const file=path.join(tmp.folder,'live.sqlite'),backup=path.join(tmp.folder,'backup.sqlite'),live=openDatabase(file);
      let restored;
      try{
        const admin=await A.bootstrapAdmin(live),p=member(live,'Backup Passenger','passenger'),d=member(live,'Backup Driver','driver');
        const finished=R.createRide(live,p,route());['claim','arrive','start','complete'].forEach((action,i)=>R.transition(live,finished.id,d,{action,version:i+1}));
        R.feedback(live,finished.id,p,{stars:4,comment:'Backup verification.'});
        const active=R.createRide(live,p,route());R.transition(live,active.id,d,{action:'claim',version:1});
        assert.equal(cli(file,['tools/backup.cjs',backup]).status,0);assert.equal(cli(file,['tools/backup.cjs',backup]).status,1);
        restored=openDatabase(backup);assert.equal(restored.prepare('PRAGMA integrity_check').get().integrity_check,'ok');assert.equal(restored.prepare('PRAGMA foreign_key_check').all().length,0);
        assert.equal((await A.login(restored,{email:admin.login,password:admin.password},'restore')).user.role,'admin');
        assert.equal(R.detail(restored,finished.id,p).feedback.stars,4);assert.equal(R.detail(restored,finished.id,p).events.length,5);
        assert.equal(restored.prepare('SELECT count(*) n FROM ride_claims').get().n,2);
        const r=R.activeRide(restored,d);assert.equal(r.id,active.id);assert.equal(R.transition(restored,r.id,d,{action:'arrive',version:r.version}).status,'arrived');
        assert.equal(R.activeRide(live,d).status,'claimed');
      }finally{if(restored)restored.close();live.close();}
      return 'Live and restored copies diverged as expected; admin sign-in, rating, five events, both claim records and active assignment recovered.';
    });
    await check('OP-05','Normal server startup, restart and production bootstrap','The real server binds a TCP port. Local admin credentials appear only on first launch; production startup leaves first-admin creation to the CLI.',async()=>{
      const reserve=net.createServer();reserve.listen(0,'127.0.0.1');await once(reserve,'listening');const port=reserve.address().port;await new Promise(r=>reserve.close(r));
      async function run(file,mode){
        const env={...envFor(file),PORT:String(port),...(mode==='production'?{NODE_ENV:'production',PUBLIC_ORIGIN:'https://qc.example.invalid'}:{})};
        const child=spawn(process.execPath,['server/start.cjs'],{cwd:root,env,stdio:['ignore','pipe','pipe'],windowsHide:true});let out='',stderr='';
        child.stderr.on('data',v=>stderr+=v);
        try{await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('Startup timed out')),10000);
          child.stdout.on('data',v=>{out+=v;const ready=mode==='first'?'Save this in your password manager':mode==='production'?'Create the first administrator':'Database:';
            if(out.includes(ready)){clearTimeout(timeout);resolve();}});
          child.once('exit',code=>{clearTimeout(timeout);reject(Error('Startup exited with '+code));});});
          assert.equal(stderr.trim(),'');assert.equal(/One-time display of administrator password: [A-Za-z0-9_-]{24}/.test(out),mode==='first');
        }finally{if(child.exitCode===null&&child.signalCode===null){const ended=once(child,'exit');child.kill();await ended;}}
      }
      const file=path.join(tmp.folder,'launch.sqlite'),prod=path.join(tmp.folder,'prod.sqlite');
      await run(file,'first');await run(file,'restart');await run(prod,'production');
      const db=openDatabase(prod);try{assert.equal(db.prepare('SELECT count(*) n FROM users').get().n,0);}finally{db.close();}
      return 'Three real starts on loopback TCP. One local password display; production was empty and requested explicit admin provisioning.';
    });
    await check('OP-06','Administrator CLI create, cancel reset and confirm reset','Create is idempotent, cancellation preserves the login and a confirmed reset replaces the password and invalidates existing sessions.',async()=>{
      const file=path.join(tmp.folder,'admin.sqlite'),extract=p=>{assert.equal(p.status,0);const m=p.stdout.match(/Generated password \(shown once\): ([A-Za-z0-9_-]{24})/);assert(m);return m[1];};
      const first=extract(cli(file,['tools/admin.cjs','create']));assert.match(cli(file,['tools/admin.cjs','create']).stdout,/already exists/);
      assert.match(cli(file,['tools/admin.cjs','reset'],'STOP\n').stdout,/No changes/);
      const db=openDatabase(file);try{const start=await A.login(db,{email:'admin',password:first},'cli');const next=extract(cli(file,['tools/admin.cjs','reset'],'RESET\n'));
        assert.notEqual(first,next);assert.equal(S.findSession(db,'sg_session='+start.token),null);
        await assert.rejects(()=>A.login(db,{email:'admin',password:first},'cli'),e=>e.code==='CREDENTIALS');
        assert.equal((await A.login(db,{email:'admin',password:next},'cli')).user.role,'admin');
      }finally{db.close();}return 'Repeated create preserved the account; cancelled reset kept the password; confirmed reset revoked the old password and session.';
    });
    await check('OP-07','Production configuration and HTTP response contract','Invalid runtime settings are rejected. A correctly configured application returns the expected session cookie and origin headers.',async()=>{
      for(const env of [{NODE_ENV:'production'},{NODE_ENV:'production',PUBLIC_ORIGIN:'http://qc.example.invalid'},{PORT:'0'},{PORT:'65536'},{RESEND_API_KEY:'adapter-without-sender'},{SCHOOL_DOMAINS:'invalid-domain'}])assert.throws(()=>configuration(env));
      const cfg=configuration({NODE_ENV:'production',PUBLIC_ORIGIN:'https://qc.example.invalid',DB_PATH:path.join(tmp.folder,'config.sqlite')});
      const db=openDatabase(cfg.dbPath),admin=await A.bootstrapAdmin(db),server=app('app').createApp(cfg,db);
      const pipe=process.platform==='win32'?'\\\\.\\pipe\\sg-prod-'+randomUUID():path.join(tmp.folder,'prod.sock');server.listen(pipe);await once(server,'listening');
      const agent=new http.Agent({keepAlive:true,maxSockets:1});
      const request=(url,data,cookie)=>new Promise((resolve,reject)=>{
        const headers={Host:'qc.example.invalid',Origin:cfg.origin,'X-Student-Grab':'1','Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})};
        const q=http.request({socketPath:pipe,path:url,method:data?'POST':'GET',headers,agent},res=>{const parts=[];res.on('data',b=>parts.push(b));
          res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,data:JSON.parse(Buffer.concat(parts))}));});q.on('error',reject);q.end(data?JSON.stringify(data):undefined);
      });
      try{assert.equal((await request('/healthz')).status,200);
        const a=await request('/api/login',{email:admin.login,password:admin.password,adminOnly:true});assert.equal(a.status,200);
        const cookie=a.headers['set-cookie'][0];for(const f of ['HttpOnly','SameSite=Lax','Secure','Path=/'])assert(cookie.includes(f));
        assert.equal(a.headers['strict-transport-security'],'max-age=31536000');assert.match(a.headers['cache-control'],/no-store/);
        assert.equal((await request('/api/session',null,cookie.split(';')[0])).data.user.role,'admin');
      }finally{agent.destroy();await new Promise(r=>server.close(r));db.close();}
      return 'Six invalid settings rejected. Health, login, session, cookie flags, HSTS and no-store checked on the local production-configured HTTP handler.';
    });
    if(process.platform==='win32')await check('OP-08','Windows installer copy and existing-folder protection','Installer copy and occupied-folder branches operate inside a disposable target. An existing sentinel file is preserved.',async()=>{
      const installer=path.join(path.dirname(root),'Install-to-Desktop.cmd');
      const fixture=path.join(tmp.folder,'installer-fixture'),target=path.join(tmp.folder,'isolated-desktop');
      fs.mkdirSync(fixture);fs.mkdirSync(target);fs.cpSync(root,path.join(fixture,'GrabStudent'),{recursive:true});
      fs.writeFileSync(path.join(fixture,'GrabStudent','Start-GrabStudent.cmd'),'@echo off\r\nexit /b 0\r\n');
      const original=fs.readFileSync(installer,'utf8');const resolver=original.split(/\r?\n/).find(line=>line.includes('SpecialFolder]::DesktopDirectory'));
      assert(resolver);const entry=path.join(fixture,'Install-to-Desktop.cmd');fs.writeFileSync(entry,original.replace(resolver,'set "SG_DESKTOP=%SG_QC_DESKTOP%"'));
      const run=()=>spawnSync(process.env.ComSpec||'cmd.exe',['/d','/c','Install-to-Desktop.cmd'],{cwd:fixture,input:'\r\n',encoding:'utf8',env:{...process.env,SG_QC_DESKTOP:target},windowsHide:true,timeout:10000});
      assert.equal(run().status,0);const placed=path.join(target,'GrabStudent');assert.deepEqual(fs.readFileSync(path.join(placed,'server','app.cjs')),fs.readFileSync(path.join(root,'server','app.cjs')));
      const marker=path.join(placed,'user-note.txt');fs.writeFileSync(marker,'keep this data');const rerun=run();assert.equal(rerun.status,1);assert.match(rerun.stdout,/already contains files/);assert.equal(fs.readFileSync(marker,'utf8'),'keep this data');
      return 'Windows batch copy produced byte-identical app code; a second run refused to overwrite. Desktop discovery and browser launch were isolated in the fixture.';
    });
    await check('OP-09','Release packaging and JavaScript syntax','Shipped application scripts parse, the project has no runtime npm dependencies, and the data directory contains the clean database and placeholder.',async()=>{
      const listed=path.join(root,'package.json'),pkg=JSON.parse(fs.readFileSync(listed,'utf8'));assert.equal(Object.keys(pkg.dependencies||{}).length,0);
      let total=0;for(const folder of ['server','public','tools','test'])for(const name of fs.readdirSync(path.join(root,folder))){if(!/\.(cjs|js)$/.test(name))continue;
        assert.equal(spawnSync(process.execPath,['--check',path.join(root,folder,name)],{windowsHide:true}).status,0,name);total++;}
      assert.deepEqual(fs.readdirSync(path.join(root,'data')).sort(),['.keep','grabstudent.sqlite']);assert(!fs.existsSync(path.join(root,'.env')));
      const index=fs.readFileSync(path.join(root,'public','index.html'),'utf8');for(const m of index.matchAll(/(?:src|href)="\/([^"]+)"/g))assert(fs.existsSync(path.join(root,'public',m[1])),m[1]);
      return `${total} shipped JS files parsed; static entry references exist; no private environment file or runtime npm dependencies.`;
    });
  }finally{tmp.clean();save({installer:process.platform==='win32'?'disposable target and no-op launcher; actual desktop untouched':'Windows-only installer test not run'});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
