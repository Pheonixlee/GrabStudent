'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const root = path.resolve(process.env.SG_QC_PROJECT || path.join(__dirname, '..', 'GrabStudent'));
const results = path.resolve(process.env.SG_QC_RESULTS || path.join(__dirname, 'latest'));
const app = name => require(path.join(root, 'server', name + '.cjs'));
function temp(label) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'student-grab-qc-' + label + '-'));
  return {folder, file: path.join(folder, 'rides.sqlite'), clean: () => fs.rmSync(folder, {recursive:true, force:true})};
}
function report(group) {
  const cases = [];
  const started = new Date().toISOString();
  async function check(id, scenario, expected, fn) {
    const start = performance.now();
    let status = 'PASS', actual;
    try { actual = await fn(); }
    catch (error) {status='FAIL'; actual=String(error.message).split('\n').slice(0,6).join(' '); }
    cases.push({id, scenario, expected, actual, status, ms: Math.round(performance.now()-start)});
    console.log(status, id, scenario, status==='FAIL'?actual:'');
  }
  function save(meta = {}) {
    fs.mkdirSync(results, {recursive: true});
    const out={group,started,ended:new Date().toISOString(),platform:os.platform()+' '+os.release(),node:process.version,sqlite:process.versions.sqlite,meta,cases};
    fs.writeFileSync(path.join(results, group+'.json'), JSON.stringify(out,null,2)+'\n');
    if(cases.some(row=>row.status==='FAIL'))process.exitCode=1;
  }
  return {check,save};
}
function member(db, name, role, passwordHash = 'fixture-only') {
  const email=name.toLowerCase().replace(/[^a-z0-9]/g,'')+'@siswa.ukm.edu.my';
  const id=Number(db.prepare('INSERT INTO users(email,name,role,password_hash,phone,vehicle,plate,created_at) VALUES(?,?,?,?,?,?,?,?)')
    .run(email,name,role,passwordHash,'+60123456789',role==='driver'?'Test car':'',role==='driver'?'QC 72':'',Date.now()).lastInsertRowid);
  return db.prepare('SELECT * FROM users WHERE id=?').get(id);
}
const route = (overrides={})=>({key:randomUUID(),pickup:'FTSM entrance, Bangi',dropoff:'Shah Alam library',pickupDistrict:'Hulu Langat',dropoffDistrict:'Petaling',...overrides});
const params = obj => new URLSearchParams(obj);
module.exports={root,results,app,temp,report,member,route,params};
