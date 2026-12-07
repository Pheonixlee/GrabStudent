'use strict';
const {randomBytes,createHash,timingSafeEqual,scrypt}=require('node:crypto');
const {promisify}=require('node:util');
const derive=promisify(scrypt);
class Problem extends Error{constructor(status,code,message){super(message);this.status=status;this.code=code;}}
const fail=(status,code,message)=>{throw new Problem(status,code,message);};
const secret=(n=32)=>randomBytes(n).toString('base64url');
const digest=value=>createHash('sha256').update(String(value)).digest('hex');
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&timingSafeEqual(Buffer.from(digest(a),'hex'),Buffer.from(digest(b),'hex'));
const makePassword=()=>secret(18);
const activationCode=()=>randomBytes(7).toString('hex').toUpperCase();
const normalCode=value=>String(value||'').replace(/[\s-]/g,'').toUpperCase();
const maxHashJobs=6,maxWaitingHashJobs=24;
const waitingHashJobs=[];
let hashing=0;
async function key(password,salt){
  if(hashing<maxHashJobs)hashing++;
  else{
    if(waitingHashJobs.length>=maxWaitingHashJobs)fail(503,'BUSY','Sign-in is busy. Please try again in a moment.');
    await new Promise(resolve=>waitingHashJobs.push(resolve));
  }
  try{return await derive(password,salt,32,{N:32768,r:8,p:3,maxmem:64*1024*1024});}
  finally{
    const next=waitingHashJobs.shift();
    if(next)next();else hashing--;
  }
}
async function hashPassword(password){const salt=secret(18);return 's1:'+salt+':'+(await key(password,salt)).toString('hex');}
const dummy='s1:unused-credential-salt:'+('0'.repeat(64));
async function checkPassword(password,encoded=dummy){
  if(typeof password!=='string'||password.length>160)return false;
  const [version,salt,hash]=encoded.split(':');if(version!=='s1'||hash?.length!==64)return false;
  return timingSafeEqual(await key(password,salt),Buffer.from(hash,'hex'));
}
function textField(v,label,min=1,max=100){
  if(typeof v!=='string')fail(400,'INVALID',`Enter a valid ${label}.`);
  const s=v.trim().normalize('NFC');
  if(s.length<min||s.length>max||/[\u0000-\u001f\u007f]/.test(s))fail(400,'INVALID',`Enter a valid ${label} (${min}–${max} characters).`);
  return s;
}
function emailField(v,domains){
  const e=textField(v,'school email',5,190).toLowerCase();
  if(!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+$/.test(e)||!domains.includes(e.split('@')[1]))fail(400,'SCHOOL_EMAIL','Use an email address from one of the listed school domains.');
  return e;
}
function limit(db,scope,value,maximum,ms){
  const now=Date.now(),k=digest(scope+'|'+value);
  const row=db.prepare(`INSERT INTO rate_limits(key,hits,expires_at) VALUES(?,1,?)
    ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN expires_at<=? THEN 1 ELSE hits+1 END,
    expires_at=CASE WHEN expires_at<=? THEN excluded.expires_at ELSE expires_at END RETURNING hits`).get(k,now+ms,now,now);
  if(row.hits>maximum)fail(429,'RATE_LIMIT','Too many attempts. Wait a little before trying again.');
}
function publicUser(u){return {id:u.id,name:u.name,email:u.email,role:u.role,phone:u.phone,vehicle:u.vehicle,plate:u.plate,enabled:!!u.enabled};}
function newSession(db,u){
  const token=secret(),csrf=secret(24);
  db.prepare('INSERT INTO sessions(token_hash,user_id,csrf,expires_at) VALUES(?,?,?,?)').run(digest(token),u.id,csrf,Date.now()+12*3600000);
  return {token,csrf,user:publicUser(u)};
}
function findSession(db,cookie){
  const token=String(cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('sg_session='))?.slice(11);
  if(!token||!/^[A-Za-z0-9_-]{43}$/.test(token))return null;
  return db.prepare(`SELECT u.*,s.csrf,s.token_hash FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.expires_at>? AND u.enabled=1`).get(digest(token),Date.now())||null;
}
function cookieHeader(token,secure){return `sg_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token?43200:0}${secure?'; Secure':''}`;}
function requireRole(u,...roles){if(!u)fail(401,'LOGIN','Sign in to continue.');if(roles.length&&!roles.includes(u.role))fail(403,'FORBIDDEN','This account cannot perform that action.');}
module.exports={Problem,fail,secret,digest,same,makePassword,activationCode,normalCode,hashPassword,checkPassword,textField,emailField,limit,publicUser,newSession,findSession,cookieHeader,requireRole};
