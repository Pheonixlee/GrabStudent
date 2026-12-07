'use strict';
const {randomBytes}=require('node:crypto');
const {atomic}=require('./db.cjs');
const {fail,secret,same,digest,makePassword,normalCode,activationCode,hashPassword,checkPassword,textField,emailField,limit,publicUser,newSession}=require('./security.cjs');
const MIN=60000,HOUR=60*MIN,DAY=24*HOUR;
const refId=()=>randomBytes(7).toString('hex').toUpperCase();
function contactPhone(input){
  if(!input)return '';const p=textField(input,'phone number',8,24).replace(/[\s()-]/g,'');
  const n=p.startsWith('0')?'+60'+p.slice(1):p;if(!/^\+[1-9]\d{7,14}$/.test(n))fail(400,'PHONE','Enter a valid local or international phone number.');return n;
}
function schoolProfile(data,cfg){
  if(!['passenger','driver'].includes(data.role))fail(400,'ROLE','Choose Passenger or Driver.');
  const driver=data.role==='driver';
  return {email:emailField(data.email,cfg.domains),name:textField(data.name,'name',2,70),role:data.role,
    phone:contactPhone(data.phone||''),vehicle:driver?textField(data.vehicle,'vehicle description',2,65):'',
    plate:driver?textField(data.plate,'vehicle plate',2,18).toUpperCase():''};
}
function cleanup(db){
  const now=Date.now();
  atomic(db,()=>{db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(now);
    db.prepare('DELETE FROM rate_limits WHERE expires_at<=?').run(now);
    db.prepare('DELETE FROM challenges WHERE expires_at<=? OR used_at IS NOT NULL AND used_at<?').run(now,now-DAY);});
}
async function deliverEmail(cfg,to,ref,code,kind){
  const subject=kind==='register'?'Activate your Student Grab account':'Recover your Student Grab account';
  const url=cfg.origin?'\nOpen '+cfg.origin+'/activate to enter both values.':'';
  const res=await fetch('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(10000),
    headers:{Authorization:'Bearer '+cfg.mailKey,'Content-Type':'application/json'},
    body:JSON.stringify({from:cfg.mailFrom,to:[to],subject,text:`${subject}\n\nReference: ${ref}\nOne-time code: ${code}\n\nThis code expires in 20 minutes.${url}\nIf you did not request this, you can ignore this email.`})});
  if(!res.ok)throw Error('Mail delivery did not complete.');
}
async function beginChallenge(db,cfg,data,kind,ip,mail=deliverEmail){
  limit(db,'enroll-ip',ip,2000,HOUR);
  const email=emailField(data.email,cfg.domains);
  limit(db,'enroll-'+kind,email,5,30*MIN);
  const u=db.prepare('SELECT * FROM users WHERE email=?').get(email);
  const p=kind==='register'?schoolProfile(data,cfg):{email,name:u?.name||'',role:u?.role||'passenger',phone:'',vehicle:'',plate:''};
  const eligible=kind==='register'?!u:!!u&&!!u.enabled&&u.role!=='admin';
  const ref=refId(),code=activationCode(),now=Date.now(),automatic=!!cfg.mailKey;
  if(eligible){
    db.prepare(`INSERT INTO challenges(ref,kind,email,name,role,phone,vehicle,plate,code_hash,code_until,created_at,expires_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(ref,kind,email,p.name,p.role,p.phone,p.vehicle,p.plate,
      automatic?digest(ref+'|'+code):null,automatic?now+20*MIN:null,now,now+2*DAY);
    if(automatic){
      try{await mail(cfg,email,ref,code,kind);}
      catch{db.prepare('UPDATE challenges SET code_hash=NULL,code_until=NULL WHERE ref=? AND used_at IS NULL AND code_hash=?').run(ref,digest(ref+'|'+code));
        // The coordinator can still issue a code if the mail provider is unavailable.
      }
    }
  }
  return {ref,delivery:automatic?'email':'coordinator',expiresAt:now+2*DAY};
}
function pending(db,ref){
  return db.prepare('SELECT * FROM challenges WHERE ref=? AND used_at IS NULL AND expires_at>?').get(ref,Date.now());
}
function verifyEntry(row,ref,code){
  return row&&row.failures<8&&row.code_hash&&row.code_until>Date.now()&&same(row.code_hash,digest(ref+'|'+code));
}
async function activate(db,data,ip){
  limit(db,'code-ip',ip,1800,15*MIN);
  const ref=normalCode(data.ref),code=normalCode(data.code);
  if(!/^[A-F0-9]{14}$/.test(ref)||!/^[A-F0-9]{14}$/.test(code))fail(400,'CODE','Check the reference and activation code.');
  const row=pending(db,ref);
  if(!verifyEntry(row,ref,code)){
    if(row&&row.code_hash)db.prepare('UPDATE challenges SET failures=MIN(failures+1,8) WHERE ref=? AND used_at IS NULL').run(ref);
    fail(400,'CODE','The reference or code is invalid, already used, or expired.');
  }
  const password=makePassword(),hash=await hashPassword(password),now=Date.now();
  atomic(db,()=>{
    const fresh=pending(db,ref);
    if(!verifyEntry(fresh,ref,code))fail(409,'USED','This activation has changed. Request a new code.');
    const u=db.prepare('SELECT id,enabled,role FROM users WHERE email=?').get(fresh.email);
    if(fresh.kind==='register'){
      if(u)fail(409,'ACCOUNT_EXISTS','This account is already registered. Sign in or request recovery.');
      db.prepare(`INSERT INTO users(email,name,role,password_hash,phone,vehicle,plate,created_at) VALUES(?,?,?,?,?,?,?,?)`)
        .run(fresh.email,fresh.name,fresh.role,hash,fresh.phone,fresh.vehicle,fresh.plate,now);
    }else{
      if(!u?.enabled||u.role==='admin')fail(400,'CODE','This account is unavailable.');
      db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hash,u.id);
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
    }
    db.prepare('UPDATE challenges SET used_at=?,code_hash=NULL WHERE email=? AND used_at IS NULL').run(now,fresh.email);
  });
  return {email:row.email,role:row.role,password};
}
function adminIssue(db,ref,actor){
  if(!/^[A-F0-9]{14}$/.test(ref))fail(404,'MISSING','Request not found.');
  return atomic(db,()=>{
    const r=pending(db,ref);if(!r)fail(404,'MISSING','This request is no longer pending.');
    const code=activationCode(),until=Date.now()+20*MIN;
    db.prepare('UPDATE challenges SET code_hash=?,code_until=?,failures=0 WHERE ref=?').run(digest(ref+'|'+code),until,ref);
    db.prepare('INSERT INTO audit(actor_id,action,subject,at) VALUES(?,?,?,?)').run(actor.id,'issue_activation',ref,Date.now());
    return {ref,code,email:r.email,expiresAt:until};
  });
}
async function login(db,data,ip){
  const email=textField(data.email,'login',1,190).toLowerCase();
  limit(db,'login-ip',ip,1800,15*MIN);limit(db,'login-account',email,18,15*MIN);
  const user=db.prepare('SELECT * FROM users WHERE email=?').get(email);
  const ok=await checkPassword(data.password,user?.password_hash);
  if(!ok||!user?.enabled||(data.adminOnly&&user.role!=='admin'))fail(401,'CREDENTIALS','The login or password is incorrect, or the account is inactive.');
  return atomic(db,()=>{
    const current=db.prepare('SELECT * FROM users WHERE id=? AND enabled=1 AND password_hash=?').get(user.id,user.password_hash);
    if(!current)fail(401,'CREDENTIALS','Sign in again with your current password.');
    db.prepare('DELETE FROM rate_limits WHERE key=?').run(digest('login-account|'+email));
    return newSession(db,current);
  });
}
async function changePassword(db,user,data){
  limit(db,'change-password',user.id,12,HOUR);
  if(typeof data.newPassword!=='string'||data.newPassword.length<12||data.newPassword.length>128)fail(400,'PASSWORD','Use a password with 12 to 128 characters.');
  if(!await checkPassword(data.currentPassword,user.password_hash))fail(400,'CREDENTIALS','Your current password is incorrect.');
  const hash=await hashPassword(data.newPassword);
  return atomic(db,()=>{
    const r=db.prepare('UPDATE users SET password_hash=? WHERE id=? AND enabled=1 AND password_hash=?').run(hash,user.id,user.password_hash);
    if(!r.changes)fail(409,'CHANGED','Your account changed. Sign in again.');
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
    return newSession(db,user);
  });
}
async function bootstrapAdmin(db,reset=false){
  const existing=db.prepare("SELECT id FROM users WHERE role='admin' ORDER BY id LIMIT 1").get();
  if(existing&&!reset)return null;
  const password=makePassword(),hash=await hashPassword(password);
  const made=atomic(db,()=>{
    const u=db.prepare("SELECT id,email FROM users WHERE role='admin' ORDER BY id LIMIT 1").get();
    if(u&&!reset)return null;
    if(u){db.prepare('UPDATE users SET password_hash=?,enabled=1 WHERE id=?').run(hash,u.id);
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);return u.email;}
    db.prepare("INSERT INTO users(email,name,role,password_hash,created_at) VALUES('admin','Campus administrator','admin',?,?)").run(hash,Date.now());
    return 'admin';
  });return made?{login:made,password}:null;
}
module.exports={beginChallenge,activate,adminIssue,login,changePassword,bootstrapAdmin,cleanup,deliverEmail};
