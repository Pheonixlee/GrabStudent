'use strict';
const path=require('node:path'),{spawnSync}=require('node:child_process');
const {results}=require('./kit.cjs');
const opts=new Set(process.argv.slice(2));
if([...opts].some(o=>!['--chrome','--edge'].includes(o))){console.error('Usage: node Quality/run.cjs [--chrome] [--edge]');process.exit(2);}
const jobs=[['http-workflows.cjs'],['service.cjs'],['operations.cjs'],['contention.cjs'],['load.cjs']];
if(opts.has('--chrome'))jobs.push(['browser.cjs','chrome']);
if(opts.has('--edge'))jobs.push(['browser.cjs','edge']);
let failed=false;
for(const [file,...args] of jobs){
  const run=spawnSync(process.execPath,[path.join(__dirname,file),...args],{stdio:'inherit',windowsHide:true});
  if(run.status!==0||run.error)failed=true;
}
console.log('Result directory:',results);process.exitCode=failed?1:0;
