'use strict';
const {atomic}=require('./db.cjs'),{fail,textField,requireRole,publicUser}=require('./security.cjs');
const {districts}=require('./config.cjs');
const active=['open','claimed','arrived','on_trip'];
const states=[...active,'completed','cancelled','no_show'];
const base=`SELECT r.*,p.name AS p_name,p.email AS p_email,p.phone AS p_phone,
  d.name AS d_name,d.email AS d_email,d.phone AS d_phone,d.vehicle AS d_vehicle,d.plate AS d_plate
  FROM rides r JOIN users p ON p.id=r.passenger_id LEFT JOIN users d ON d.id=r.driver_id`;
const rowById=(db,id)=>db.prepare(base+' WHERE r.id=?').get(id);
const rawById=(db,id)=>db.prepare('SELECT * FROM rides WHERE id=?').get(id);
function present(r,user){
  const assigned=user.role==='admin'||user.id===r.passenger_id||user.id===r.driver_id;
  const contact=assigned&&r.driver_id!==null&&['claimed','arrived','on_trip'].includes(r.status);
  return {id:r.id,version:r.version,status:r.status,pickup:r.pickup,pickupDistrict:r.pickup_district,dropoff:r.dropoff,dropoffDistrict:r.dropoff_district,
    createdAt:r.created_at,updatedAt:r.updated_at,
    passenger:assigned?{name:r.p_name,...(contact?{email:r.p_email,phone:r.p_phone}:{})}:null,
    driver:assigned&&r.driver_id?{name:r.d_name,vehicle:r.d_vehicle,plate:r.d_plate,...(contact?{email:r.d_email,phone:r.d_phone}:{})}:null};
}
function detail(db,id,user){
  const r=rowById(db,id);if(!r)fail(404,'NOT_FOUND','Ride not found.');
  const assigned=user.role==='admin'||r.passenger_id===user.id||r.driver_id===user.id;
  if(!assigned&&!(user.role==='driver'&&r.status==='open'))fail(404,'NOT_FOUND','Ride not found.');
  const item=present(r,user);
  if(assigned){
    item.events=db.prepare('SELECT status,action,note,at FROM ride_events WHERE ride_id=? ORDER BY version').all(id);
    item.feedback=db.prepare('SELECT stars,comment,at FROM feedback WHERE ride_id=?').get(id)||null;
  }
  return item;
}
function events(db,id,actor,version,status,action,note=''){
  db.prepare('INSERT INTO ride_events(ride_id,actor_id,version,status,action,note,at) VALUES(?,?,?,?,?,?,?)')
    .run(id,actor.id,version,status,action,note,Date.now());
}
function assertActiveUser(db,user){
  if(!db.prepare('SELECT id FROM users WHERE id=? AND enabled=1 AND role=?').get(user.id,user.role))fail(403,'INACTIVE','This account has been deactivated.');
}
function createRide(db,user,data){
  requireRole(user,'passenger');
  const pickup=textField(data.pickup,'pickup',2,160),dropoff=textField(data.dropoff,'destination',2,160);
  if(!districts.includes(data.pickupDistrict)||!districts.includes(data.dropoffDistrict))fail(400,'DISTRICT','Select the Selangor district for each place.');
  if(pickup.toLowerCase()===dropoff.toLowerCase()&&data.pickupDistrict===data.dropoffDistrict)fail(400,'SAME_STOP','Choose two different locations.');
  if(typeof data.key!=='string'||!/^[a-zA-Z0-9-]{16,80}$/.test(data.key))fail(400,'REQUEST_KEY','Refresh the form and try again.');
  const id=atomic(db,()=>{
    assertActiveUser(db,user);
    const past=db.prepare('SELECT * FROM rides WHERE passenger_id=? AND request_key=?').get(user.id,data.key);
    if(past){
      if(past.pickup!==pickup||past.dropoff!==dropoff||past.pickup_district!==data.pickupDistrict||past.dropoff_district!==data.dropoffDistrict)
        fail(409,'KEY_USED','This form has already submitted another route. Refresh the page.');
      return past.id;
    }
    if(db.prepare("SELECT id FROM rides WHERE passenger_id=? AND status IN ('open','claimed','arrived','on_trip')").get(user.id))
      fail(409,'ACTIVE_RIDE','You already have an active request. Open it to see its status.');
    const now=Date.now(),result=db.prepare(`INSERT INTO rides(passenger_id,request_key,pickup,pickup_district,dropoff,dropoff_district,status,created_at,updated_at)
       VALUES(?,?,?,?,?,?,'open',?,?)`).run(user.id,data.key,pickup,data.pickupDistrict,dropoff,data.dropoffDistrict,now,now);
    const id=Number(result.lastInsertRowid);events(db,id,user,1,'open','request');return id;
  });return detail(db,id,user);
}
function claimRide(db,id,user,expectedVersion){
  requireRole(user,'driver');
  atomic(db,()=>{
    assertActiveUser(db,user);
    const r=rawById(db,id);if(!r)fail(404,'NOT_FOUND','Ride not found.');
    // A replay of the successful claim receives the original assignment without creating another event.
    if(r.driver_id===user.id&&['claimed','arrived','on_trip'].includes(r.status))return;
    if(r.status!=='open'||r.driver_id!==null||r.version!==expectedVersion)fail(409,'TAKEN','This request has already been claimed or changed.');
    if(db.prepare("SELECT id FROM rides WHERE driver_id=? AND status IN ('claimed','arrived','on_trip')").get(user.id))
      fail(409,'DRIVER_BUSY','Finish or release your current ride before claiming another.');
    const first=db.prepare('INSERT INTO ride_claims(ride_id,driver_id,first_claimed_at) VALUES(?,?,?) ON CONFLICT DO NOTHING').run(id,user.id,Date.now());
    if(!first.changes)fail(409,'ALREADY_CLAIMED','You previously released this request. A different driver may take it.');
    const result=db.prepare(`UPDATE rides SET status='claimed',driver_id=?,version=version+1,updated_at=?
      WHERE id=? AND status='open' AND driver_id IS NULL AND version=?`).run(user.id,Date.now(),id,expectedVersion);
    if(result.changes!==1)fail(409,'TAKEN','Another driver has just claimed this request.');
    events(db,id,user,r.version+1,'claimed','claim');
  });return detail(db,id,user);
}
const steps={arrive:['claimed','arrived'],start:['arrived','on_trip'],complete:['on_trip','completed'],no_show:['arrived','no_show']};
function transition(db,id,user,data){
  if(!Number.isSafeInteger(data.version)||data.version<1)fail(400,'VERSION','Refresh the ride and try again.');
  if(data.action==='claim')return claimRide(db,id,user,data.version);
  const action=data.action;
  const changed=atomic(db,()=>{
    assertActiveUser(db,user);
    const r=rawById(db,id);if(!r)fail(404,'NOT_FOUND','Ride not found.');
    const isDriver=user.role==='driver'&&r.driver_id===user.id,isPassenger=user.role==='passenger'&&r.passenger_id===user.id;
    if(!isDriver&&!isPassenger&&user.role!=='admin')fail(404,'NOT_FOUND','Ride not found.');
    if(r.version!==data.version)fail(409,'CHANGED','This ride changed. Check its latest status.');
    let next=null,driver=r.driver_id;
    let note=data.note?textField(data.note,'note',1,240):'';
    if(action==='cancel'){
      if(!(isPassenger||user.role==='admin'))fail(403,'FORBIDDEN','Only the passenger or an administrator can cancel this request.');
      if(!['open','claimed','arrived'].includes(r.status)&&!(user.role==='admin'&&r.status==='on_trip'))fail(409,'CHANGED','This ride can no longer be cancelled.');
      if(user.role==='admin'&&!note)fail(400,'NOTE','Enter the reason for the administrative cancellation.');
      next='cancelled';
    }else if(action==='release'){
      if(!isDriver)fail(403,'FORBIDDEN','Only the assigned driver can release this ride.');
      if(!['claimed','arrived'].includes(r.status))fail(409,'CHANGED','This ride cannot be released now.');
      next='open';driver=null;
    }else if(Object.hasOwn(steps,action)){
      if(!isDriver)fail(403,'FORBIDDEN','Only the assigned driver can update pickup and trip progress.');
      if(r.status!==steps[action][0])fail(409,'CHANGED','This action is not available at the current trip stage.');
      if(action==='no_show'&&!note)fail(400,'NOTE','Add a note about the missed pickup.');
      next=steps[action][1];
    }else fail(400,'ACTION','Unknown ride action.');
    const result=db.prepare('UPDATE rides SET status=?,driver_id=?,updated_at=?,version=version+1 WHERE id=? AND version=?')
      .run(next,driver,Date.now(),id,r.version);
    if(result.changes!==1)fail(409,'CHANGED','The ride has changed.');
    events(db,id,user,r.version+1,next,action,note);return next;
  });
  return changed==='open'&&action==='release'?{id,status:'open',released:true}:detail(db,id,user);
}
function listRides(db,user,params){
  const mode=params.get('view')||'mine',where=[],args=[];
  if(mode==='board'){
    requireRole(user,'driver');where.push("r.status='open'","NOT EXISTS (SELECT 1 FROM ride_claims c WHERE c.ride_id=r.id AND c.driver_id=?)");args.push(user.id);
  }
  else if(mode==='all'){requireRole(user,'admin');}
  else if(mode==='mine'){requireRole(user,'passenger','driver');where.push(user.role==='driver'?'r.driver_id=?':'r.passenger_id=?');args.push(user.id);}
  else fail(400,'VIEW','Unknown list.');
  const d=params.get('district'),s=params.get('status'),cursor=Number(params.get('before')||0);
  if(d){if(!districts.includes(d))fail(400,'DISTRICT','Unknown district.');where.push('r.pickup_district=?');args.push(d);}
  if(s){if(!states.includes(s))fail(400,'STATUS','Unknown status.');where.push('r.status=?');args.push(s);}
  if(cursor){if(!Number.isSafeInteger(cursor)||cursor<1)fail(400,'CURSOR','Invalid page.');where.push('r.id<?');args.push(cursor);}
  const items=db.prepare(base+(where.length?' WHERE '+where.join(' AND '):'')+' ORDER BY r.id DESC LIMIT 26').all(...args);
  const more=items.length>25;if(more)items.pop();
  return {items:items.map(r=>present(r,user)),next:more?items.at(-1).id:null};
}
function activeRide(db,user){
  requireRole(user,'passenger','driver');const col=user.role==='driver'?'driver_id':'passenger_id';
  const r=db.prepare(`SELECT id FROM rides WHERE ${col}=? AND status IN ('open','claimed','arrived','on_trip') ORDER BY id DESC LIMIT 1`).get(user.id);
  return r?detail(db,r.id,user):null;
}
function feedback(db,id,user,data){
  requireRole(user,'passenger');const stars=data.stars,comment=data.comment?textField(data.comment,'comment',1,350):'';
  if(!Number.isInteger(stars)||stars<1||stars>5)fail(400,'RATING','Choose 1 to 5 stars.');
  atomic(db,()=>{const r=rawById(db,id);if(!r||r.passenger_id!==user.id)fail(404,'NOT_FOUND','Ride not found.');
    if(!['completed','no_show'].includes(r.status))fail(409,'CHANGED','Feedback becomes available after the ride ends.');
    db.prepare('INSERT INTO feedback(ride_id,stars,comment,at) VALUES(?,?,?,?) ON CONFLICT(ride_id) DO UPDATE SET stars=excluded.stars,comment=excluded.comment,at=excluded.at')
      .run(id,stars,comment,Date.now());});
  return detail(db,id,user);
}
function adminOverview(db){
  const count=(q,...a)=>db.prepare(q).get(...a).n;
  return {open:count("SELECT count(*) n FROM rides WHERE status='open'"),active:count("SELECT count(*) n FROM rides WHERE status IN ('claimed','arrived','on_trip')"),
    users:count("SELECT count(*) n FROM users WHERE enabled=1 AND role!='admin'"),
    pending:count('SELECT count(*) n FROM challenges WHERE used_at IS NULL AND expires_at>?',Date.now())};
}
function adminPeople(db,params){
  const page=Math.max(1,Math.floor(Number(params.get('page'))||1)),q=String(params.get('q')||'').trim().slice(0,100);
  const sql=" FROM users WHERE (instr(lower(name),lower(?))>0 OR instr(lower(email),lower(?))>0)";
  const total=db.prepare('SELECT count(*) n'+sql).get(q,q).n;
  const records=db.prepare('SELECT *'+sql+' ORDER BY id DESC LIMIT 25 OFFSET ?').all(q,q,(page-1)*25);
  return {items:records.map(publicUser),total,page};
}
function adminPending(db,params){
  const page=Math.max(1,Math.floor(Number(params.get('page'))||1)),q=String(params.get('q')||'').trim().slice(0,190);
  const sql=' FROM challenges WHERE used_at IS NULL AND expires_at>? AND (instr(lower(email),lower(?))>0 OR instr(lower(ref),lower(?))>0)';
  const args=[Date.now(),q,q];const total=db.prepare('SELECT count(*) n'+sql).get(...args).n;
  const items=db.prepare('SELECT ref,kind,email,name,role,created_at AS createdAt'+sql+' ORDER BY created_at DESC,ref LIMIT 25 OFFSET ?').all(...args,(page-1)*25);
  return {items,total,page};
}
function setEnabled(db,actor,id,data){
  if(typeof data.enabled!=='boolean')fail(400,'INVALID','Choose an account status.');
  atomic(db,()=>{const u=db.prepare('SELECT * FROM users WHERE id=?').get(id);
    if(!u)fail(404,'NOT_FOUND','Account not found.');if(u.role==='admin')fail(403,'PROTECTED','The administrator account is managed on the server.');
    if(!data.enabled&&db.prepare("SELECT id FROM rides WHERE (passenger_id=? OR driver_id=?) AND status IN ('open','claimed','arrived','on_trip')").get(id,id))
      fail(409,'ACTIVE_RIDE','Resolve the active ride before suspending this user.');
    db.prepare('UPDATE users SET enabled=? WHERE id=?').run(data.enabled?1:0,id);
    if(!data.enabled)db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
    db.prepare('INSERT INTO audit(actor_id,action,subject,at) VALUES(?,?,?,?)').run(actor.id,data.enabled?'enable_user':'suspend_user',String(id),Date.now());
  });return {ok:true};
}
module.exports={createRide,transition,detail,listRides,activeRide,feedback,adminOverview,adminPeople,adminPending,setEnabled};
