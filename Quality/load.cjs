'use strict';
const assert=require('node:assert/strict');
const {app,temp,report,member,params}=require('./kit.cjs');
const {atomic,openDatabase}=app('db'), A=app('auth'), S=app('security'), R=app('rides');
const {check,save}=report('load');
function distribution(ms){
  const sorted=[...ms].sort((a,b)=>a-b),get=q=>Number(sorted[Math.ceil(sorted.length*q)-1].toFixed(2));
  return {samples:ms.length,p50_ms:get(.5),p95_ms:get(.95),max_ms:get(1)};
}
async function main(){
  const tmp=temp('load'),db=openDatabase(tmp.file),meta={};
  try{
    const secret=S.makePassword(),hash=await S.hashPassword(secret);
    const users=Array.from({length:32},(_,i)=>member(db,'Burst Student '+i,'passenger',hash));
    async function burst(n){
      return Promise.all(users.slice(0,n).map(async(u,i)=>{
        const start=performance.now();let result;
        try{const session=await A.login(db,{email:u.email,password:secret},'perf');assert.equal(session.user.id,u.id);result='signed-in';}
        catch(e){result=e.code||e.name;}
        return {index:i,result,ms:performance.now()-start};
      }));
    }
    await check('LD-01','Twelve students sign in together on one server process','All twelve valid accounts can sign in during this short arrival burst.',async()=>{
      const rows=await burst(12),accepted=rows.filter(r=>r.result==='signed-in');
      meta.login12={requested:12,accepted:accepted.length,busy:rows.filter(r=>r.result==='BUSY').length,acceptedLatency:distribution(accepted.map(r=>r.ms))};
      assert.equal(accepted.length,12,`${accepted.length}/12 signed in; ${meta.login12.busy} received BUSY.`);
      return `12/12 signed in; accepted-login p95 ${meta.login12.acceptedLatency.p95_ms} ms.`;
    });
    await check('LD-02','Bounded authentication load and retry','A larger burst remains bounded; excess calls return the busy response and succeed on a later retry.',async()=>{
      const rows=await burst(32),accepted=rows.filter(r=>r.result==='signed-in'),busy=rows.filter(r=>r.result==='BUSY');
      assert(accepted.length>0&&busy.length>0);assert.equal(accepted.length+busy.length,32);
      for(const r of busy){const s=await A.login(db,{email:users[r.index].email,password:secret},'retry');assert.equal(s.user.id,users[r.index].id);}
      meta.login32={requested:32,initialAccepted:accepted.length,busy:busy.length,eventualAccepted:32};
      return `${accepted.length}/32 signed in immediately or from queue; ${busy.length} busy responses; every retry succeeded.`;
    });
    await check('LD-03','Driver board and active-ride reads with 1,200 open requests','300 general and 300 district-filtered board reads return full pages; 600 driver active checks return idle. Latencies are recorded.',async()=>{
      const ds=app('config').districts,driver=member(db,'Read Driver','driver');
      atomic(db,()=>{const insert=db.prepare("INSERT INTO rides(passenger_id,request_key,pickup,pickup_district,dropoff,dropoff_district,status,created_at,updated_at) VALUES(?,?,?,?,?,?,'open',?,?)");
        const event=db.prepare("INSERT INTO ride_events(ride_id,actor_id,version,status,action,at) VALUES(?,?,1,'open','request',?)");const now=Date.now();
        for(let i=0;i<1200;i++){const p=member(db,'List Student '+i,'passenger'),r=insert.run(p.id,'workload-'+i,'School entrance '+i,ds[i%9],'Station exit '+i,ds[(i+1)%9],now,now);event.run(r.lastInsertRowid,p.id,now);}
      });
      const board=[],active=[];
      for(let i=0;i<600;i++){
        const district=i%2===0?'':ds[i%9];const start=performance.now(),list=R.listRides(db,driver,params({view:'board',district}));
        board.push(performance.now()-start);assert.equal(list.items.length,25);if(district)assert(list.items.every(x=>x.pickupDistrict===district));
        const t=performance.now();assert.equal(R.activeRide(db,driver),null);active.push(performance.now()-t);
      }
      meta.board={fixtures:1200,board:distribution(board),active:distribution(active)};
      return `600 board reads (p95 ${meta.board.board.p95_ms} ms) and 600 active reads (p95 ${meta.board.active.p95_ms} ms) with 1,200 open rides.`;
    });
  }finally{db.close();tmp.clean();save({layer:'single Node process, local SQLite; service latency excludes browser, network and TLS',...meta});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
