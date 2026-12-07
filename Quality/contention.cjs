'use strict';
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads');
const {once}=require('node:events'),assert=require('node:assert/strict');
const {app,temp,report,member,route,params}=require('./kit.cjs');
const R=app('rides'),{openDatabase}=app('db');
function percentile(values,p){
  const sorted=[...values].sort((a,b)=>a-b);
  return Number(sorted[Math.max(0,Math.ceil(sorted.length*p)-1)].toFixed(2));
}
function worker(){
  const db=openDatabase(workerData.file);
  parentPort.on('message',job=>{
    const gate=new Int32Array(job.buffer);parentPort.postMessage('ready');Atomics.wait(gate,0,0);
    const start=performance.now();let result;
    try{
      const row=job.action==='create'?R.createRide(db,job.user,job.data):R.transition(db,job.ride,job.user,{action:job.action,version:1});
      result={ok:true,id:row.id};
    }catch(e){result={ok:false,code:e.code||e.name};}
    result.ms=performance.now()-start;parentPort.postMessage(result);
  });parentPort.postMessage('online');
}
async function dispatch(workers,jobs){
  const buffer=new SharedArrayBuffer(4),gate=new Int32Array(buffer);
  const ready=workers.map((w,i)=>{const promise=once(w,'message');w.postMessage({...jobs[i],buffer});return promise;});
  assert((await Promise.all(ready)).every(x=>x[0]==='ready'));
  const finished=workers.map(w=>once(w,'message').then(([v])=>v));
  Atomics.store(gate,0,1);Atomics.notify(gate,0,workers.length);
  return Promise.all(finished);
}
async function main(){
  const tmp=temp('race'),db=openDatabase(tmp.file),{check,save}=report('contention'),count=20,rounds=30,workers=[],metrics={};
  const drivers=Array.from({length:count},(_,i)=>member(db,'Race Driver '+i,'driver'));
  const passengers=Array.from({length:count},(_,i)=>member(db,'Race Passenger '+i,'passenger'));
  const actor=u=>({id:u.id,role:u.role});const primary=passengers[0];
  const closeRide=(r,p)=>{const current=R.detail(db,r.id,p);if(['open','claimed'].includes(current.status))R.transition(db,r.id,p,{action:'cancel',version:current.version});};
  try{
    const startup=[];for(let i=0;i<count;i++){const w=new Worker(__filename,{workerData:{file:tmp.file}});workers.push(w);startup.push(once(w,'message'));}
    assert((await Promise.all(startup)).every(v=>v[0]==='online'));
    await check('CC-01','Twenty drivers concurrently claim the same request, thirty times','Each fresh request has exactly one winner, one durable claim and one claim event; all other calls get a normal conflict.',async()=>{
      let won=0,conflicts=0;const waits=[],perRound=[];
      for(let round=0;round<rounds;round++){
        const r=R.createRide(db,primary,route());const batch=await dispatch(workers,drivers.map(d=>({action:'claim',user:actor(d),ride:r.id})));
        const wins=batch.filter(x=>x.ok),losses=batch.filter(x=>x.code==='TAKEN');
        assert.equal(wins.length,1);assert.equal(losses.length,count-1);
        assert.equal(db.prepare('SELECT count(*) n FROM ride_claims WHERE ride_id=?').get(r.id).n,1);
        assert.equal(db.prepare("SELECT count(*) n FROM ride_events WHERE ride_id=? AND action='claim'").get(r.id).n,1);
        won+=wins.length;conflicts+=losses.length;waits.push(...batch.map(x=>x.ms));perRound.push({round:round+1,wins:wins.length,conflicts:losses.length});
        closeRide(r,primary);
      }
      metrics.sameRide={rounds,workers:count,attempts:rounds*count,wins:won,conflicts,p50_ms:percentile(waits,.5),p95_ms:percentile(waits,.95),max_ms:percentile(waits,1),perRound};
      return `${rounds*count} attempts, ${won} winners, ${conflicts} expected conflicts; one claim and one event for every ride.`;
    });
    await check('CC-02','One driver claims twenty distinct open rides at the same time','The driver holds one assignment. The other nineteen attempts return driver-busy conflicts.',async()=>{
      const rides=passengers.map(p=>R.createRide(db,p,route()));
      const batch=await dispatch(workers,rides.map(r=>({action:'claim',ride:r.id,user:actor(drivers[0])})));
      assert.equal(batch.filter(x=>x.ok).length,1);assert.equal(batch.filter(x=>x.code==='DRIVER_BUSY').length,count-1);
      assert.equal(db.prepare("SELECT count(*) n FROM rides WHERE driver_id=? AND status='claimed'").get(drivers[0].id).n,1);
      rides.forEach((r,i)=>closeRide(r,passengers[i]));return '1 assigned ride and 19 driver-busy conflicts across 20 independent connections.';
    });
    await check('CC-03','Simultaneous submission of twenty identical passenger forms','All callers receive one ride ID; the database has one request event and one matching request key.',async()=>{
      const data=route();const batch=await dispatch(workers,workers.map(()=>({action:'create',user:actor(primary),data})));
      assert(batch.every(x=>x.ok));const ids=new Set(batch.map(x=>x.id));assert.equal(ids.size,1);
      const [id]=ids;assert.equal(db.prepare("SELECT count(*) n FROM ride_events WHERE ride_id=? AND action='request'").get(id).n,1);
      assert.equal(db.prepare('SELECT count(*) n FROM rides WHERE request_key=?').get(data.key).n,1);closeRide({id},primary);
      return '20 successful retries returned the same ID; 1 ride row and 1 request event.';
    });
    await check('CC-04','Passenger cancellation and driver claim overlap','Each of twenty paired changes commits one winner at version 2. The stale change receives a conflict.',async()=>{
      let cancelled=0,claimed=0;
      for(let round=0;round<20;round++){
        const r=R.createRide(db,primary,route());
        const result=await dispatch(workers.slice(0,2),[{action:'cancel',user:actor(primary),ride:r.id},{action:'claim',user:actor(drivers[1]),ride:r.id}]);
        assert.equal(result.filter(x=>x.ok).length,1);assert(result.some(x=>['TAKEN','CHANGED'].includes(x.code)));
        const end=R.detail(db,r.id,primary);assert.equal(end.events.length,2);assert.equal(end.version,2);
        if(end.status==='cancelled')cancelled++;else{assert.equal(end.status,'claimed');claimed++;closeRide(r,primary);}
      }
      metrics.overlap={rounds:20,cancelledFirst:cancelled,claimedFirst:claimed};return '20 paired races; each committed exactly one state change at version 2.';
    });
    await check('CC-05','Database invariants after all racing transactions','Foreign keys and integrity pass; no ride/driver pair or ride/event version appears more than once.',async()=>{
      assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
      for(const sql of ['SELECT ride_id,driver_id FROM ride_claims GROUP BY ride_id,driver_id HAVING count(*)>1','SELECT ride_id,version FROM ride_events GROUP BY ride_id,version HAVING count(*)>1'])
        assert.equal(db.prepare(sql).all().length,0);
      return 'Integrity ok; 0 foreign-key violations, 0 duplicate claim pairs, 0 duplicate event versions.';
    });
  }finally{await Promise.all(workers.map(w=>w.terminate()));db.close();tmp.clean();save({layer:'production ride service + file-backed WAL SQLite; synchronized worker threads with separate connections',metrics});}
}
if(isMainThread)main().catch(e=>{console.error(e);process.exitCode=1;});else worker();
