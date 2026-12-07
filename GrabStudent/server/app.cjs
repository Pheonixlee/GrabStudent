'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {Problem,fail,same,findSession,requireRole,publicUser,cookieHeader}=require('./security.cjs');
const auth=require('./auth.cjs'),rides=require('./rides.cjs');
const staticTypes={'/style.css':'text/css; charset=utf-8','/app.js':'text/javascript; charset=utf-8','/selangor-ride.webp':'image/webp','/favicon.svg':'image/svg+xml'};
for(const file of ['auth-ui.js','desk.js','boot.js'])staticTypes['/'+file]='text/javascript; charset=utf-8';
const screens=new Set(['/','/login','/register','/recover','/activate','/admin/login','/passenger','/driver','/admin']);
function headers(res,secure){
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'");
  res.setHeader('Cache-Control','no-store');
  if(secure)res.setHeader('Strict-Transport-Security','max-age=31536000');
}
function json(res,status,body){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(body));}
async function readBody(req){
  if(String(req.headers['content-type']||'').split(';')[0].trim()!=='application/json')fail(415,'CONTENT_TYPE','Use JSON for this request.');
  let size=0;const chunks=[];
  for await(const part of req){size+=part.length;if(size>12*1024)fail(413,'TOO_LARGE','The request is too large.');chunks.push(part);}
  let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');}catch{fail(400,'JSON','Invalid JSON.');}
  if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'JSON','Expected a JSON object.');return body;
}
function createApp(cfg,db,options={}){
  const assets=new Map();
  for(const [name,type] of Object.entries(staticTypes))assets.set(name,{type,bytes:fs.readFileSync(path.join(cfg.root,'public',name))});
  const page=fs.readFileSync(path.join(cfg.root,'public','index.html'));
  const scope={districts:cfg.districts,domains:cfg.domains,mail:!!cfg.mailKey};
  const handler=async(req,res)=>{
    headers(res,cfg.secureCookie);
    try{
      const url=new URL(req.url,'http://student-grab.local'),p=url.pathname,method=req.method;
      if(!['GET','HEAD','POST'].includes(method))fail(405,'METHOD','Unsupported request method.');
      if(p==='/healthz'&&method==='GET'){db.prepare('SELECT 1').get();return json(res,200,{ok:true});}
      if(!p.startsWith('/api/')){
        if(method!=='GET'&&method!=='HEAD')fail(405,'METHOD','Unsupported request method.');
        const r=assets.get(p);
        if(r){res.setHeader('Content-Type',r.type);res.setHeader('Cache-Control','private, max-age=0, must-revalidate');res.end(method==='HEAD'?undefined:r.bytes);return;}
        if(screens.has(p)){
          const expectedRole=['/passenger','/driver','/admin'].includes(p)?p.slice(1):null;
          if(expectedRole){
            const sess=findSession(db,req.headers.cookie);
            if(!sess||sess.role!==expectedRole){res.writeHead(303,{Location:sess?'/'+sess.role:expectedRole==='admin'?'/admin/login':'/login'});res.end();return;}
          }
          res.setHeader('Content-Type','text/html; charset=utf-8');res.end(method==='HEAD'?undefined:page);return;
        }
        fail(404,'NOT_FOUND','Page not found.');
      }
      if(method==='HEAD')fail(405,'METHOD','Unsupported request method.');
      const user=findSession(db,req.headers.cookie);
      if(method==='GET'){
        let v;
        if(p==='/api/session')v={user:user?publicUser(user):null,csrf:user?.csrf||null,config:scope};
        else{
          requireRole(user);
          if(p==='/api/rides')v=rides.listRides(db,user,url.searchParams);
          else if(p==='/api/active')v={ride:rides.activeRide(db,user)};
          else if(/^\/api\/rides\/[1-9]\d*$/.test(p))v=rides.detail(db,Number(p.split('/')[3]),user);
          else if(p.startsWith('/api/admin/')){
            requireRole(user,'admin');
            if(p==='/api/admin/overview')v=rides.adminOverview(db);
            else if(p==='/api/admin/users')v=rides.adminPeople(db,url.searchParams);
            else if(p==='/api/admin/registrations')v=rides.adminPending(db,url.searchParams);
            else fail(404,'NOT_FOUND','Page not found.');
          }else fail(404,'NOT_FOUND','Page not found.');
        }return json(res,200,v);
      }
      // JSON, the application header and an exact browser Origin are required independently of role checks.
      const expected=cfg.origin||'http://'+req.headers.host;
      if(req.headers.origin!==expected||req.headers['x-student-grab']!=='1')fail(403,'ORIGIN','Open the form on the Student Grab website and try again.');
      const data=await readBody(req);
      // Only trust proxy IP headers when the server is explicitly deployed behind the bundled private reverse proxy.
      const ip=cfg.trustProxy?String(req.headers['x-forwarded-for']||req.socket.remoteAddress||'local').split(',').at(-1).trim():req.socket.remoteAddress||'local';
      if(p==='/api/register'||p==='/api/recover')return json(res,202,await auth.beginChallenge(db,cfg,data,p==='/api/register'?'register':'recover',ip,options.sendMail));
      if(p==='/api/activate')return json(res,201,await auth.activate(db,data,ip));
      if(p==='/api/login'){
        const s=await auth.login(db,data,ip);
        if(user)db.prepare('DELETE FROM sessions WHERE token_hash=?').run(user.token_hash);
        res.setHeader('Set-Cookie',cookieHeader(s.token,cfg.secureCookie));return json(res,200,{user:s.user,csrf:s.csrf});
      }
      requireRole(user);
      if(!same(req.headers['x-csrf-token'],user.csrf))fail(403,'CSRF','Refresh the page before submitting this action.');
      let result={},status=200;
      if(p==='/api/logout'){db.prepare('DELETE FROM sessions WHERE token_hash=?').run(user.token_hash);res.setHeader('Set-Cookie',cookieHeader('',cfg.secureCookie));}
      else if(p==='/api/password'){const s=await auth.changePassword(db,user,data);res.setHeader('Set-Cookie',cookieHeader(s.token,cfg.secureCookie));result={user:s.user,csrf:s.csrf};}
      else if(p==='/api/rides'){result=rides.createRide(db,user,data);status=201;}
      else if(/^\/api\/rides\/[1-9]\d*\/(action|feedback)$/.test(p)){
        const id=Number(p.split('/')[3]);result=p.endsWith('/action')?rides.transition(db,id,user,data):rides.feedback(db,id,user,data);
      }else if(/^\/api\/admin\/registrations\/[A-F0-9]{14}\/code$/.test(p)){
        requireRole(user,'admin');result=auth.adminIssue(db,p.split('/')[4],user);
      }else if(/^\/api\/admin\/users\/[1-9]\d*\/status$/.test(p)){
        requireRole(user,'admin');result=rides.setEnabled(db,user,Number(p.split('/')[4]),data);
      }else fail(404,'NOT_FOUND','Page not found.');
      json(res,status,result);
    }catch(e){
      if(res.headersSent){res.end();return;}
      if(e instanceof Problem){
        if(e.status===429)res.setHeader('Retry-After','900');
        if(e.code==='BUSY')res.setHeader('Retry-After','2');
        json(res,e.status,{error:e.code,message:e.message});}
      else if(e.errcode===5||e.errcode===6){res.setHeader('Retry-After','1');json(res,503,{error:'DB_BUSY',message:'The service is busy. Retry in a moment.'});}
      else{console.error('Student Grab request error:',e.code||e.name||'Error');json(res,500,{error:'INTERNAL',message:'The request could not be completed. Please try again.'});}
    }
  };
  const server=http.createServer({requestTimeout:20000,headersTimeout:12000,maxHeaderSize:16384},handler);
  server.keepAliveTimeout=5000;return server;
}
module.exports={createApp};
