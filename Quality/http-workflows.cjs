'use strict';
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const {root,results,report}=require('./kit.cjs');
const catalog=[
  ['public pages, distinct protected','Account permissions over HTTP','Role-appropriate interfaces, school restriction, origin and session checks hold.','Public and protected routes, district board access, and request origin/token validation passed.'],
  ['duplicate submissions yield','HTTP retry of a passenger request','Independent server processes return one ride ID and the open board contains one anonymous request.','Two real HTTP submissions returned one ID and the same board entry.'],
  ['two independent server processes race','Two HTTP servers contend for one ride','One claim succeeds and one returns 409. The retry creates no extra event.','HTTP 200 and HTTP 409, one claim event, matched contact visible only to the parties.'],
  ['one driver claiming two different','Competing HTTP actions on different rides','One assignment per driver, stale and repeat claims rejected, replacement driver and no-show recorded.','Conflicts, release, replacement claim, no-show and passenger cancellation matched expectations.'],
  ['assigned driver completes','Trip, feedback and account administration over HTTP','Only valid transitions succeed; feedback saves and account suspension takes effect.','Trip progression, feedback, suspension and re-enablement passed.'],
  ['password recovery rotates','Password recovery, change and logout over HTTP','Recovery invalidates the old login/session; password change and logout revoke earlier sessions.','Recovery, password rotation and logout rejected obsolete credentials or session cookies.'],
  ['SQLite data persists','Database persistence after two HTTP processes stop','Completed, cancelled and no-show trips and feedback survive reopening the database.','Three terminal rides and saved feedback recovered; SQLite integrity passed.'],
  ['school-mail activation contract','Mail adapter contract in original suite','A test delivery can activate an account; a delivery failure leaves no active email code.','Adapter delivery exercised and failed-dispatch cleanup verified.']
];
async function main(){
  const {check,save}=report('http-workflows');
  const run=spawnSync(process.execPath,['--test','--test-reporter=tap','test/workflows.test.cjs'],{cwd:root,encoding:'utf8',windowsHide:true,timeout:125000});
  if(run.error)throw run.error;fs.mkdirSync(results,{recursive:true});fs.writeFileSync(path.join(results,'http-workflows.tap'),run.stdout);
  const lines=run.stdout.split(/\r?\n/).map(s=>s.trim());const summary=Object.fromEntries(lines.map(l=>l.match(/^# (tests|pass|fail|skipped) (\d+)$/)).filter(Boolean).map(v=>[v[1],Number(v[2])]));
  for(const [i,[prefix,scenario,expected,observed]] of catalog.entries())await check('HT-0'+(i+1),scenario,expected,async()=>{
    assert(lines.some(line=>/^ok \d+ - /.test(line)&&line.replace(/^ok \d+ - /,'').startsWith(prefix)),'Named test did not pass. See TAP output.');return observed;
  });
  save({native:summary,transport:'Two production HTTP server processes sharing one SQLite database over local sockets; HT-08 uses an in-process mail adapter.'});
  if(run.status!==0||summary.fail!==0||summary.tests!==9)process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
