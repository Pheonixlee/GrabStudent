'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const http=require('node:http'),{fork}=require('node:child_process'),{once}=require('node:events'),{randomUUID}=require('node:crypto');
const {openDatabase}=require('../server/db.cjs'),{bootstrapAdmin,beginChallenge,activate}=require('../server/auth.cjs'),{configuration}=require('../server/config.cjs');
async function worker(file,socket){
  const child=fork(path.join(__dirname,'server-process.cjs'),[],{env:{...process.env,SG_TEST_DB:file,SG_TEST_PIPE:socket},stdio:['ignore','ignore','inherit','ipc']});
  await new Promise((resolve,reject)=>{child.once('message',resolve);child.once('error',reject);child.once('exit',code=>reject(Error('Test server exited '+code)));});
  return child;
}
function request(socket,route,data,session,extra={}){
  const bytes=data===undefined?null:Buffer.from(JSON.stringify(data));
  return new Promise((resolve,reject)=>{
    const headers={Host:'localhost',...(bytes?{Origin:'http://localhost','X-Student-Grab':'1','Content-Type':'application/json','Content-Length':bytes.length}:{}),...(session?{Cookie:session.cookie,'X-CSRF-Token':session.csrf}:{}),...extra};
    const req=http.request({socketPath:socket,path:route,method:bytes?'POST':'GET',headers,agent:false},res=>{
      const chunks=[];res.on('data',b=>chunks.push(b));res.on('end',()=>{const text=Buffer.concat(chunks).toString('utf8');const object=res.headers['content-type']?.includes('json')?JSON.parse(text):text;
        resolve({status:res.statusCode,data:object,headers:res.headers});});});req.on('error',reject);req.end(bytes);
  });
}
async function stop(child){if(child.exitCode!==null)return;const ended=once(child,'exit');child.send('stop');await ended;}
test('real enrolment, role access, independent drivers racing, idempotency and durable trip lifecycle', {timeout:120000},async t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'student-grab-tests-')),file=path.join(tmp,'rides.sqlite');
  const pipe=i=>process.platform==='win32'?'\\\\.\\pipe\\sg-'+randomUUID():path.join(tmp,'server-'+i+'.sock');
  const a=pipe(1),b=pipe(2),db=openDatabase(file),secrets=await bootstrapAdmin(db);
  const children=[];t.after(async()=>{await Promise.all(children.map(stop));db.close();fs.rmSync(tmp,{recursive:true,force:true});});
  assert(secrets.password.length>=20);assert.equal(await bootstrapAdmin(db),null);
  children.push(await worker(file,a));children.push(await worker(file,b));
  const login=async(email,password,adminOnly=false)=>{const r=await request(a,'/api/login',{email,password,adminOnly});assert.equal(r.status,200,r.data.message);
    return {cookie:r.headers['set-cookie'][0].split(';')[0],csrf:r.data.csrf,user:r.data.user};};
  const admin=await login(secrets.login,secrets.password,true);
  const reg=async(name,role)=>{
    const email=name.toLowerCase()+'@siswa.ukm.edu.my';
    const begin=await request(a,'/api/register',{name,email,role,phone:'+60123456789',vehicle:'Silver Myvi',plate:'TST 123'});
    assert.equal(begin.status,202);assert.equal(begin.data.code,undefined);assert.equal(begin.data.password,undefined);
    const issued=await request(b,`/api/admin/registrations/${begin.data.ref}/code`,{},admin);assert.equal(issued.status,200);
    const payload={ref:begin.data.ref,code:issued.data.code};
    const activated=await request(a,'/api/activate',payload);assert.equal(activated.status,201);
    assert.equal((await request(a,'/api/activate',payload)).status,400);
    const u=await login(email,activated.data.password);return {...u,plain:activated.data.password};
  };
  const [p1,p2,p3]=[await reg('PassengerOne','passenger'),await reg('PassengerTwo','passenger'),await reg('PassengerThree','passenger')];
  const [d1,d2,d3]=[await reg('DriverOne','driver'),await reg('DriverTwo','driver'),await reg('DriverThree','driver')];
  assert.notEqual(p1.plain,p2.plain);
  const mk=(suffix='')=>({pickup:'UKM Faculty '+suffix,pickupDistrict:'Hulu Langat',dropoff:'Shah Alam Library',dropoffDistrict:'Petaling',key:randomUUID()});
  await t.test('public pages, distinct protected interfaces, school identity and account permissions',async()=>{
    assert.equal((await request(a,'/')).status,200);
    assert.equal((await request(a,'/admin')).headers.location,'/admin/login');
    assert.equal((await request(a,'/driver',undefined,p1)).headers.location,'/passenger');
    assert.equal((await request(a,'/api/admin/overview',undefined,p1)).status,403);
    assert.equal((await request(a,'/api/rides?view=board',undefined,p1)).status,403);
    assert.equal((await request(a,'/api/register',{name:'Someone',email:'outside@example.com',role:'driver'})).status,400);
    assert.equal((await request(a,'/api/register',{name:'Someone',email:'n@siswa.ukm.edu.my',role:'admin'})).status,400);
    assert.equal((await request(a,'/api/rides',mk(),p1,{'X-CSRF-Token':''})).status,403);
    assert.equal((await request(a,'/api/rides',mk(),p1,{Origin:'http://elsewhere.invalid'})).status,403);
    assert.equal((await request(a,'/data/grabstudent.sqlite')).status,404);
  });
  let won,lost,r1,r2,r3,firstPayload;
  await t.test('duplicate submissions yield one row and all drivers see free-text Selangor locations',async()=>{
    firstPayload=mk('A');const pair=await Promise.all([request(a,'/api/rides',firstPayload,p1),request(b,'/api/rides',firstPayload,p1)]);
    assert.deepEqual(pair.map(x=>x.status),[201,201]);assert.equal(pair[0].data.id,pair[1].data.id);r1=pair[0].data;
    assert.equal((await request(a,'/api/rides',mk('again'),p1)).status,409);
    for(const d of [d1,d2]){
      const board=await request(a,'/api/rides?view=board',undefined,d);assert.equal(board.data.items.length,1);assert.equal(board.data.items[0].passenger,null);
      assert.equal(board.data.items[0].pickupDistrict,'Hulu Langat');
    }
  });
  await t.test('two independent server processes race for the same ride, yielding exactly one assignment and one audit event',async()=>{
    const payload={action:'claim',version:r1.version},end=`/api/rides/${r1.id}/action`;
    const pair=await Promise.all([request(a,end,payload,d1),request(b,end,payload,d2)]);
    assert.deepEqual(pair.map(x=>x.status).sort(),[200,409]);const first=pair[0].status===200;won=first?d1:d2;lost=first?d2:d1;
    assert.equal((await request(b,end,payload,won)).status,200);
    assert.equal(db.prepare("SELECT count(*) n FROM ride_events WHERE ride_id=? AND action='claim'").get(r1.id).n,1);
    assert.equal((await request(a,'/api/rides?view=board',undefined,lost)).data.items.length,0);
    assert.equal((await request(a,'/api/rides/'+r1.id,undefined,lost)).status,404);
    const active=(await request(b,'/api/active',undefined,p1)).data.ride;assert.equal(active.driver.name,won.user.name);assert(active.driver.phone);assert.equal(active.driver.plate,'TST 123');
  });
  await t.test('one driver claiming two different requests concurrently can hold only one',async()=>{
    r2=(await request(a,'/api/rides',mk('B'),p2)).data;r3=(await request(b,'/api/rides',mk('C'),p3)).data;
    const pair=await Promise.all([request(a,`/api/rides/${r2.id}/action`,{action:'claim',version:1},lost),request(b,`/api/rides/${r3.id}/action`,{action:'claim',version:1},lost)]);
    assert.deepEqual(pair.map(x=>x.status).sort(),[200,409]);
    const chosen=pair.find(x=>x.status===200).data;
    const released=await request(a,`/api/rides/${chosen.id}/action`,{action:'release',version:chosen.version},lost);assert.equal(released.status,200);
    const stale=await request(b,`/api/rides/${chosen.id}/action`,{action:'claim',version:1},lost);assert.equal(stale.status,409);
    assert(!(await request(a,'/api/rides?view=board',undefined,lost)).data.items.some(x=>x.id===chosen.id));
    const open=(await request(a,'/api/rides?view=board',undefined,d3)).data.items.find(x=>x.id===chosen.id);
    const repeat=await request(a,`/api/rides/${open.id}/action`,{action:'claim',version:open.version},lost);
    assert.equal(repeat.status,409);assert.equal(repeat.data.error,'ALREADY_CLAIMED');
    const newClaim=(await request(b,`/api/rides/${open.id}/action`,{action:'claim',version:open.version},d3)).data;
    const arrived=(await request(a,`/api/rides/${open.id}/action`,{action:'arrive',version:newClaim.version},d3)).data;
    const noShow=await request(b,`/api/rides/${open.id}/action`,{action:'no_show',version:arrived.version,note:'Passenger did not arrive.'},d3);assert.equal(noShow.data.status,'no_show');
    const spare=chosen.id===r2.id?r3:r2;
    const cancelled=await request(b,`/api/rides/${spare.id}/action`,{action:'cancel',version:1,note:'Trip withdrawn.'},chosen.id===r2.id?p3:p2);assert.equal(cancelled.data.status,'cancelled');
  });
  await t.test('assigned driver completes the trip; feedback and account administration work',async()=>{
    const end=`/api/rides/${r1.id}/action`;let v=2;
    assert.equal((await request(b,end,{action:'start',version:v},won)).status,409);
    assert.equal((await request(a,`/api/admin/users/${won.user.id}/status`,{enabled:false},admin)).status,409);
    for(const op of ['arrive','start','complete']){
      const moved=await request(a,end,{action:op,version:v++},won);assert.equal(moved.status,200,moved.data.message);
    }
    assert.equal((await request(b,`/api/rides/${r1.id}/feedback`,{stars:5,comment:'Good pickup.'},p1)).data.feedback.stars,5);
    assert.equal((await request(a,'/api/active',undefined,p1)).data.ride,null);
    assert.equal((await request(a,`/api/admin/users/${won.user.id}/status`,{enabled:false},admin)).status,200);
    assert.equal((await request(b,'/api/active',undefined,won)).status,401);
    assert.equal((await request(a,`/api/admin/users/${won.user.id}/status`,{enabled:true},admin)).status,200);
  });
  await t.test('password recovery rotates the password and invalidates old sessions',async()=>{
    const ref=(await request(a,'/api/recover',{email:p1.user.email})).data.ref;
    const code=(await request(a,`/api/admin/registrations/${ref}/code`,{},admin)).data.code;
    const reset=await request(b,'/api/activate',{ref,code});assert.equal(reset.status,201);assert.notEqual(reset.data.password,p1.plain);
    assert.equal((await request(b,'/api/active',undefined,p1)).status,401);
    assert.equal((await request(a,'/api/login',{email:p1.user.email,password:p1.plain})).status,401);
    const fresh=await login(p1.user.email,reset.data.password);
    const change=await request(a,'/api/password',{currentPassword:reset.data.password,newPassword:'Example-only-test-passphrase'},fresh);
    assert.equal(change.status,200);assert.equal((await request(b,'/api/active',undefined,fresh)).status,401);
    const again=await login(p1.user.email,'Example-only-test-passphrase');assert.equal((await request(a,'/api/logout',{},again)).status,200);
    assert.equal((await request(a,'/api/active',undefined,again)).status,401);
  });
  await t.test('SQLite data persists after both HTTP processes stop',async()=>{
    await Promise.all(children.splice(0).map(stop));
    const reopened=openDatabase(file);
    try{assert.equal(reopened.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
      assert.equal(reopened.prepare("SELECT count(*) n FROM rides WHERE status IN ('completed','cancelled','no_show')").get().n,3);
      assert.equal(reopened.prepare('SELECT comment FROM feedback WHERE ride_id=?').get(r1.id).comment,'Good pickup.');
      assert(reopened.prepare('SELECT password_hash FROM users LIMIT 1').get().password_hash.startsWith('s1:'));}
    finally{reopened.close();}
  });
});
test('school-mail activation contract and delivery-failure fallback',async()=>{
  const db=openDatabase(':memory:'),cfg=configuration({RESEND_API_KEY:'test-adapter',MAIL_FROM:'test@example.invalid'});let delivery;
  try{
    const user={name:'Mail User',email:'mailuser@siswa.ukm.edu.my',role:'passenger'};
    const issued=await beginChallenge(db,cfg,user,'register','test',async(_cfg,email,ref,code)=>{delivery={email,ref,code};});
    assert.equal(issued.delivery,'email');assert.equal(delivery.email,user.email);assert.equal(issued.ref,delivery.ref);
    const done=await activate(db,delivery,'test');assert(done.password);
    const second=await beginChallenge(db,cfg,{...user,email:'second@siswa.ukm.edu.my'},'register','test',async()=>{throw Error('Provider unavailable');});
    assert.equal(db.prepare('SELECT code_hash FROM challenges WHERE ref=?').get(second.ref).code_hash,null);
  }finally{db.close();}
});
