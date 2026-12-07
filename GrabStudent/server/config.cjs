'use strict';
const path=require('node:path'), fs=require('node:fs');
const root=path.resolve(__dirname,'..');
if(fs.existsSync(path.join(root,'.env')))process.loadEnvFile(path.join(root,'.env'));
const districts=['Gombak','Hulu Langat','Hulu Selangor','Klang','Kuala Langat','Kuala Selangor','Petaling','Sabak Bernam','Sepang'];
function configuration(env=process.env){
  const production=env.NODE_ENV==='production';
  const origin=String(env.PUBLIC_ORIGIN||'').replace(/\/$/,'');
  if(origin && (new URL(origin).origin!==origin || !/^https?:\/\//.test(origin)))throw Error('PUBLIC_ORIGIN must be a complete origin, for example https://rides.example.edu.my.');
  if(production && (!origin.startsWith('https://') || !new URL(origin).hostname))throw Error('Set PUBLIC_ORIGIN to the HTTPS address of this deployment.');
  const port=Number(env.PORT||8787);
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('PORT must be between 1 and 65535.');
  const domains=(env.SCHOOL_DOMAINS||'siswa.ukm.edu.my,ukm.edu.my,hctm.ukm.edu.my,htabtar.edu.my,permatapintar.ukm.edu.my').split(',').map(v=>v.trim().toLowerCase()).filter(Boolean);
  if(!domains.length||domains.some(d=>!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(d)))throw Error('SCHOOL_DOMAINS contains an invalid domain.');
  const key=env.RESEND_API_KEY||'',from=env.MAIL_FROM||'';
  if(Boolean(key)!==Boolean(from))throw Error('Configure both RESEND_API_KEY and MAIL_FROM, or leave both empty for coordinator activation.');
  return {root,production,origin,host:env.HOST||'127.0.0.1',port,domains,districts,mailKey:key,mailFrom:from,trustProxy:env.TRUST_PROXY==='1',
    dbPath:path.resolve(root,env.DB_PATH||'data/grabstudent.sqlite'),secureCookie:origin.startsWith('https://')};
}
module.exports={configuration,root,districts};
