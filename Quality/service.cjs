'use strict';
const assert=require('node:assert/strict');
const {app,temp,report,member,route,params}=require('./kit.cjs');
const cfg=app('config').configuration({}), A=app('auth'), R=app('rides'), sec=app('security');
const {check,save}=report('service');
const expectCode=(fn,code)=>assert.throws(fn,e=>e.code===code);
const rejectCode=(fn,code)=>assert.rejects(fn,e=>e.code===code);
async function main(){
  const tmp=temp('service'),db=app('db').openDatabase(tmp.file);
  const admin=member(db,'Quality Coordinator','admin'),p=member(db,'Quality Passenger','passenger'),d=member(db,'Quality Driver','driver'),other=member(db,'Other Driver','driver');
  const base={name:'Verified Student',role:'passenger',email:'verified@siswa.ukm.edu.my'};
  const emailCfg=app('config').configuration({RESEND_API_KEY:'test-adapter-only',MAIL_FROM:'test@example.invalid'});
  const act=(ref,code)=>A.activate(db,{ref,code},'qc');
  const issue=ref=>A.adminIssue(db,ref,admin).code;
  let verified;
  try{
    await check('AC-01','Registration input and driver vehicle details','School domain and role are enforced. Driver needs vehicle and plate. Valid local phone and plate are normalized.',async()=>{
      for(const [data,code] of [[{...base,email:'person@example.invalid'},'SCHOOL_EMAIL'],[{...base,role:'admin'},'ROLE'],[{...base,role:'driver'},'INVALID'],[{...base,phone:'1234'},'INVALID']])
        await rejectCode(()=>A.beginChallenge(db,cfg,data,'register','qc'),code);
      const begin=await A.beginChallenge(db,cfg,{...base,role:'driver',email:'NORMAL@SISWA.UKM.EDU.MY',vehicle:'Silver Myvi',plate:'abc 123',phone:'012-3456789'},'register','qc');
      const row=db.prepare('SELECT email,plate,phone FROM challenges WHERE ref=?').get(begin.ref);
      assert.deepEqual({...row},{email:'normal@siswa.ukm.edu.my',plate:'ABC 123',phone:'+60123456789'});
      return 'Four invalid submissions rejected; normalized email, plate and telephone matched expectations.';
    });
    await check('AC-02','Coordinator code expiry and reissuance','Expired and superseded codes fail; the last valid code creates one account and cannot be reused.',async()=>{
      const r=await A.beginChallenge(db,cfg,base,'register','qc');assert.equal(r.delivery,'coordinator');
      const first=issue(r.ref);db.prepare('UPDATE challenges SET code_until=? WHERE ref=?').run(Date.now()-1,r.ref);
      await rejectCode(()=>act(r.ref,first),'CODE');const next=issue(r.ref);assert.notEqual(first,next);await rejectCode(()=>act(r.ref,first),'CODE');
      verified=await act(r.ref,next);assert.equal(verified.password.length,24);await rejectCode(()=>act(r.ref,next),'CODE');
      assert.equal(db.prepare('SELECT count(*) n FROM users WHERE email=?').get(base.email).n,1);
      return 'Expired, superseded and already-used codes rejected; one account and a 24-character generated password.';
    });
    await check('AC-03','Duplicate registration and recovery for an unknown email','Public replies share the normal form while duplicate accounts and ineligible pending requests are absent.',async()=>{
      for(const [kind,data] of [['register',base],['recover',{email:'unregistered@siswa.ukm.edu.my'}]]){
        const r=await A.beginChallenge(db,cfg,data,kind,'qc');assert.match(r.ref,/^[A-F0-9]{14}$/);assert.equal(r.delivery,'coordinator');
        assert.equal(db.prepare('SELECT count(*) n FROM challenges WHERE ref=?').get(r.ref).n,0);
      }return 'Both replies returned a reference; neither created another pending record.';
    });
    await check('AC-04','Automatic delivery using a controlled mail adapter','School address receives the adapter message; activation succeeds; plaintext password and code are absent from stored account and challenge fields.',async()=>{
      let sent;const email='adapter@siswa.ukm.edu.my';
      const r=await A.beginChallenge(db,emailCfg,{...base,email},'register','qc',async(config,to,ref,code,kind)=>{sent={to,ref,code,kind};});
      assert.equal(sent.to,email);assert.equal(sent.ref,r.ref);assert.equal(sent.kind,'register');
      const row=db.prepare('SELECT code_hash FROM challenges WHERE ref=?').get(r.ref);assert.notEqual(row.code_hash,sent.code);
      const out=await act(r.ref,sent.code);const user=db.prepare('SELECT password_hash FROM users WHERE email=?').get(email);
      assert.match(user.password_hash,/^s1:/);assert.notEqual(user.password_hash,out.password);
      assert.equal(db.prepare('SELECT code_hash FROM challenges WHERE ref=?').get(r.ref).code_hash,null);
      return 'Adapter captured one activation; stored scrypt hash and consumed code state verified.';
    });
    await check('AC-05','Coordinator fallback when the mail service fails','A failed send leaves coordinator verification available; the issued fallback code activates the account.',async()=>{
      const r=await A.beginChallenge(db,emailCfg,{...base,email:'fallback@siswa.ukm.edu.my'},'register','qc',async()=>{throw Error('controlled delivery failure');});
      assert.equal(db.prepare('SELECT code_hash FROM challenges WHERE ref=?').get(r.ref).code_hash,null);assert.equal((await act(r.ref,issue(r.ref))).role,'passenger');
      return 'Failed delivery cleared the email code; the subsequent coordinator code activated the account.';
    });
    await check('AC-06','Delayed mail failure overlaps a coordinator reissue','An earlier mail dispatch failing after staff issue a newer code leaves that newer code usable.',async()=>{
      let ready,failMail;const started=new Promise(resolve=>{ready=resolve;});
      const delivery=A.beginChallenge(db,emailCfg,{...base,email:'overlap@siswa.ukm.edu.my'},'register','qc',
        (_cfg,_to,ref)=>{ready(ref);return new Promise((_resolve,reject)=>{failMail=reject;});});
      const ref=await started,latest=issue(ref);failMail(Error('controlled late delivery failure'));await delivery;
      const result=await act(ref,latest);assert.equal(result.email,'overlap@siswa.ukm.edu.my');
      return 'An outstanding mail failure completed; the newer staff-issued code still activated the account.';
    });
    await check('AC-07','Concurrent activation of one valid reference','Two simultaneous submissions generate exactly one usable account and consume the challenge once.',async()=>{
      const email='doubleactivate@siswa.ukm.edu.my';const r=await A.beginChallenge(db,cfg,{...base,email},'register','qc'),code=issue(r.ref);
      const result=await Promise.allSettled([act(r.ref,code),act(r.ref,code)]);
      assert.equal(result.filter(v=>v.status==='fulfilled').length,1);
      assert(['CODE','USED'].includes(result.find(v=>v.status==='rejected').reason.code));
      assert.equal(db.prepare('SELECT count(*) n FROM users WHERE email=?').get(email).n,1);
      return 'One activation succeeded, one was rejected, one student account persisted.';
    });
    await check('AC-08','Login, expiry and password change','Wrong password and student access to admin login fail; expired sessions stop working. A password change rotates all older sessions.',async()=>{
      await rejectCode(()=>A.login(db,{email:base.email,password:'incorrect example'},'qc'),'CREDENTIALS');
      await rejectCode(()=>A.login(db,{...verified,adminOnly:true},'qc'),'CREDENTIALS');
      const first=await A.login(db,verified,'qc'),second=await A.login(db,verified,'qc');
      const cookie=v=>'sg_session='+v.token;const current=sec.findSession(db,cookie(first));
      await rejectCode(()=>A.changePassword(db,current,{currentPassword:verified.password,newPassword:'short'}),'PASSWORD');
      db.prepare('UPDATE sessions SET expires_at=? WHERE token_hash=?').run(Date.now()-1,sec.digest(second.token));assert.equal(sec.findSession(db,cookie(second)),null);
      const next=await A.changePassword(db,current,{currentPassword:verified.password,newPassword:'Temporary QC passphrase 84'});
      assert(sec.findSession(db,cookie(next)));assert.equal(sec.findSession(db,cookie(first)),null);
      return 'Wrong login, restricted admin login and short password rejected; expired and replaced sessions invalidated.';
    });
    await check('AC-09','Registration lifetime and cleanup','Expired registrations, expired sessions and old rate records are removed without dropping valid registrations.',async()=>{
      const a=await A.beginChallenge(db,cfg,{...base,email:'exp@siswa.ukm.edu.my'},'register','qc');
      const b=await A.beginChallenge(db,cfg,{...base,email:'keep@siswa.ukm.edu.my'},'register','qc');
      db.prepare('UPDATE challenges SET expires_at=? WHERE ref=?').run(Date.now()-1,a.ref);
      db.prepare('INSERT INTO rate_limits VALUES(?,?,?)').run('expired-fixture',1,Date.now()-1);A.cleanup(db);
      assert.equal(db.prepare('SELECT ref FROM challenges WHERE ref=?').get(a.ref),undefined);assert(db.prepare('SELECT ref FROM challenges WHERE ref=?').get(b.ref));
      assert.equal(db.prepare('SELECT * FROM rate_limits WHERE key=?').get('expired-fixture'),undefined);assert.equal(db.prepare('SELECT count(*) n FROM sessions WHERE expires_at<=?').get(Date.now()).n,0);
      return 'Expired records removed; the still-pending registration remained available.';
    });
    await check('RD-01','Selangor coverage and free-text validation','Each of nine pickup districts can be paired with another district. Same-stop, unlisted district and address-length boundaries are enforced.',async()=>{
      assert.equal(new Set(cfg.districts).size,9);
      cfg.districts.forEach((district,i)=>{
        const q=member(db,'District Person '+i,'passenger');const r=R.createRide(db,q,route({pickup:'北门 '+i,pickupDistrict:district,dropoffDistrict:cfg.districts[(i+1)%9]}));
        assert(R.listRides(db,d,params({view:'board',district})).items.some(x=>x.id===r.id));assert.equal(r.pickup,'北门 '+i);
      });
      for(const [change,code] of [[{dropoff:'FTSM entrance, Bangi',dropoffDistrict:'Hulu Langat'},'SAME_STOP'],[{pickupDistrict:'Unlisted district'},'DISTRICT'],[{pickup:'A'},'INVALID'],[{pickup:'a'.repeat(161)},'INVALID']])
        expectCode(()=>R.createRide(db,p,route(change)),code);
      const q=member(db,'Boundary Passenger','passenger');assert.equal(R.createRide(db,q,route({pickup:'AB',dropoff:'d'.repeat(160)})).dropoff.length,160);
      return 'Nine district filters matched; Unicode, 2 and 160 character boundaries accepted; four invalid routes rejected.';
    });
    await check('RD-02','Idempotency, isolation and minimum public disclosure','Retry returns the same ride; changed content under the same key conflicts. Names and contacts are withheld from unassigned drivers.',async()=>{
      const body=route(),r=R.createRide(db,p,body);assert.equal(R.createRide(db,p,body).id,r.id);
      expectCode(()=>R.createRide(db,p,{...body,pickup:'New gate'}),'KEY_USED');expectCode(()=>R.createRide(db,p,route()),'ACTIVE_RIDE');
      const item=R.detail(db,r.id,other);assert.equal(item.passenger,null);assert.equal(item.driver,null);assert.equal(item.events,undefined);
      const otherPassenger=member(db,'Observer Passenger','passenger');expectCode(()=>R.detail(db,r.id,otherPassenger),'NOT_FOUND');
      const c=R.transition(db,r.id,d,{action:'claim',version:r.version});assert.equal(c.passenger.email,p.email);assert.equal(c.driver.plate,d.plate);
      expectCode(()=>R.detail(db,r.id,other),'NOT_FOUND');return 'One ride after retry; mismatched key blocked; contacts appeared only for the matched users.';
    });
    await check('RD-03','Trip state, required reasons and administrative cancellation','A trip cannot skip arrival; notes are required for a no-show and administrative cancellation. Terminal events cannot be reopened.',async()=>{
      const r=R.activeRide(db,p),action=(u,op,version,note)=>R.transition(db,r.id,u,{action:op,version,note});
      expectCode(()=>action(d,'start',r.version),'CHANGED');expectCode(()=>R.feedback(db,r.id,p,{stars:5}),'CHANGED');
      const a=action(d,'arrive',r.version);expectCode(()=>action(d,'no_show',a.version),'NOTE');const s=action(d,'start',a.version);
      expectCode(()=>action(p,'cancel',s.version),'CHANGED');expectCode(()=>action(admin,'cancel',s.version),'NOTE');
      const end=action(admin,'cancel',s.version,'Campus coordinator cancellation.');assert.equal(end.status,'cancelled');
      assert.equal(end.events.at(-1).note,'Campus coordinator cancellation.');assert.equal(end.driver.email,undefined);assert.equal(end.passenger.phone,undefined);
      expectCode(()=>action(d,'complete',end.version),'CHANGED');return 'Enforced transition order; admin reason retained; live contact details removed at termination.';
    });
    await check('RD-04','No-show, feedback ownership and editing','Only the trip passenger can add a 1–5 star rating after a missed pickup. Editing leaves one stored review.',async()=>{
      const r=R.createRide(db,p,route());const op=(action,version,note)=>R.transition(db,r.id,d,{action,version,note});
      op('claim',1);op('arrive',2);const closed=op('no_show',3,'Pickup window missed.');assert.equal(closed.status,'no_show');
      const q=member(db,'Review Observer','passenger');expectCode(()=>R.feedback(db,r.id,q,{stars:4}),'NOT_FOUND');
      expectCode(()=>R.feedback(db,r.id,d,{stars:4}),'FORBIDDEN');for(const stars of [0,6,2.5])expectCode(()=>R.feedback(db,r.id,p,{stars}),'RATING');
      R.feedback(db,r.id,p,{stars:1,comment:'Initial note.'});const updated=R.feedback(db,r.id,p,{stars:5,comment:'Corrected note.'});
      assert.equal(updated.feedback.stars,5);assert.equal(db.prepare('SELECT count(*) n FROM feedback WHERE ride_id=?').get(r.id).n,1);
      return 'Missed pickup recorded; access and rating boundaries enforced; review updated in place.';
    });
    await check('RD-05','Releasing a ride, retrying and transferring to another driver','The first driver cannot reclaim after release; another driver can claim. Replaying the winning request creates no extra claim event.',async()=>{
      const r=R.createRide(db,p,route());R.transition(db,r.id,d,{action:'claim',version:1});R.transition(db,r.id,d,{action:'claim',version:1});
      R.transition(db,r.id,d,{action:'release',version:2});assert(!R.listRides(db,d,params({view:'board'})).items.some(x=>x.id===r.id));
      expectCode(()=>R.transition(db,r.id,d,{action:'claim',version:3}),'ALREADY_CLAIMED');
      assert.equal(R.transition(db,r.id,other,{action:'claim',version:3}).driver.name,other.name);
      assert.equal(db.prepare('SELECT count(*) n FROM ride_claims WHERE ride_id=?').get(r.id).n,2);
      assert.equal(db.prepare("SELECT count(*) n FROM ride_events WHERE ride_id=? AND action='claim'").get(r.id).n,2);
      return 'One claim per driver; one release; retry created no additional event; the new driver owns the ride.';
    });
    await check('RD-06','Driver board pagination across more than one page','A 44-item filtered board traverses both pages once in descending order. The last page has no continuation.',async()=>{
      const district='Sepang',subset=R.listRides(db,d,params({view:'board',district})).items.length;
      for(let i=subset;i<44;i++){const q=member(db,'Paging Person '+i,'passenger');R.createRide(db,q,route({pickupDistrict:district}));}
      const a=R.listRides(db,d,params({view:'board',district}));const b=R.listRides(db,d,params({view:'board',district,before:a.next}));
      const ids=[...a.items,...b.items].map(x=>x.id);assert.equal(a.items.length,25);assert.equal(b.items.length,19);assert.equal(b.next,null);
      assert.equal(new Set(ids).size,44);assert.deepEqual(ids,[...ids].sort((x,y)=>y-x));return '25 + 19 distinct requests in descending order; the cursor ended on page two.';
    });
    await check('AD-01','Admin search, paging and dashboard totals','Users can be found by name or email; verification by reference; paginated results and dashboard counts match database records.',async()=>{
      const a=R.adminPeople(db,params({q:'Paging Person',page:1})),b=R.adminPeople(db,params({q:'Paging Person',page:2}));
      assert.equal(a.items.length,25);assert.equal(new Set([...a.items,...b.items].map(x=>x.id)).size,a.total);
      assert.equal(R.adminPeople(db,params({q:d.email})).total,1);
      const ch=await A.beginChallenge(db,cfg,{...base,email:'queue@siswa.ukm.edu.my'},'register','qc');const hits=R.adminPending(db,params({q:ch.ref}));
      assert.equal(hits.total,1);assert.equal(hits.items[0].code_hash,undefined);const stat=R.adminOverview(db);
      assert.equal(stat.open,db.prepare("SELECT count(*) n FROM rides WHERE status='open'").get().n);
      assert.equal(stat.pending,db.prepare('SELECT count(*) n FROM challenges WHERE used_at IS NULL AND expires_at>?').get(Date.now()).n);
      return 'Two account pages were disjoint; both filters and counts for open rides and pending requests matched.';
    });
    await check('AD-02','Administrator protection and suspension rules','Admin cannot suspend an administrator or a participant on an active trip. Suspending and restoring an idle account is audited.',async()=>{
      expectCode(()=>R.setEnabled(db,admin,admin.id,{enabled:false}),'PROTECTED');
      expectCode(()=>R.setEnabled(db,admin,p.id,{enabled:false}),'ACTIVE_RIDE');
      const q=member(db,'Idle Passenger','passenger'),s=sec.newSession(db,q);
      R.setEnabled(db,admin,q.id,{enabled:false});assert.equal(sec.findSession(db,'sg_session='+s.token),null);R.setEnabled(db,admin,q.id,{enabled:true});
      assert.deepEqual(db.prepare('SELECT action FROM audit WHERE subject=? ORDER BY id').all(String(q.id)).map(x=>x.action),['suspend_user','enable_user']);
      assert.equal(db.prepare('SELECT enabled FROM users WHERE id=?').get(q.id).enabled,1);
      return 'Administrator and active-trip participant protected; old session invalidated; both changes audited.';
    });
  }finally{db.close();tmp.clean();save({adapter:'controlled success, failure and delayed failure; no email sent'});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
