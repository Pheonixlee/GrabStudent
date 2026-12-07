'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {once}=require('node:events'),{randomUUID}=require('node:crypto');
const {app,temp,report,results}=require('./kit.cjs');
function playwright() {
  if(process.env.SG_QC_PLAYWRIGHT)return require(process.env.SG_QC_PLAYWRIGHT);
  try {return require('playwright');} catch {
    return require(path.join(process.env.USERPROFILE||'', '.cache','codex-runtimes','codex-primary-runtime','dependencies','node','node_modules','playwright'));
  }
}
async function main(){
  const group=process.argv[2]==='edge'?'edge':'chrome', {check,save}=report(group);
  const exe=process.env.SG_QC_BROWSER || (process.platform==='win32'?
    group==='edge'?path.join(process.env['ProgramFiles(x86)'],'Microsoft/Edge/Application/msedge.exe'):
      path.join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe'):undefined);
  const tmp=temp('browser'), db=app('db').openDatabase(tmp.file);
  const cfg=app('config').configuration({DB_PATH:tmp.file}), admin=await app('auth').bootstrapAdmin(db);
  const server=app('app').createApp(cfg,db);server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  let pipeServer,pipe;
  const agent=new http.Agent({keepAlive:true,maxSockets:1});
  const errors=[],httpErrors=[],outside=new Set(),pages=[];
    let browser,version;
    async function localResponse(route) {
    const req=route.request(), url=new URL(req.url()), headers={...await req.allHeaders(),host:url.host};
    delete headers.connection;delete headers['accept-encoding'];
    const response=await new Promise((resolve,reject)=>{
      const call=http.request({socketPath:pipe,path:url.pathname+url.search,method:req.method(),headers,agent},incoming=>{
        const bytes=[];incoming.on('data',b=>bytes.push(b));incoming.on('end',()=>resolve({status:incoming.statusCode,headers:incoming.headers,body:Buffer.concat(bytes)}));
      });call.on('error',reject);call.end(req.postDataBuffer()||undefined);
    });
    response.headers=Object.fromEntries(Object.entries(response.headers).filter(([k])=>!['connection','keep-alive','transfer-encoding'].includes(k)).map(([k,v])=>[k,Array.isArray(v)?v.join('\n'):String(v)]));
      return response;
  }
  try {
      browser=await playwright().chromium.launch({headless:true,executablePath:exe});
      version=browser.version();
    try {assert.equal((await fetch(origin+'/healthz',{signal:AbortSignal.timeout(1200)})).status,200);}
    catch {pipe=process.platform==='win32'?'\\\\.\\pipe\\sg-qa-'+randomUUID():path.join(tmp.folder,'ui.sock');pipeServer=app('app').createApp(cfg,db);pipeServer.listen(pipe);await once(pipeServer,'listening');}
    async function page(width=1440,height=900) {
      const ctx=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,hasTouch:width<500,isMobile:width<500});
        if(pipe)await ctx.route(origin+'/**',async route=>route.fulfill(await localResponse(route)));
      const p=await ctx.newPage();p.setDefaultTimeout(8000);pages.push(p);
      p.on('pageerror',e=>errors.push(e.message));p.on('response',r=>{if(r.status()>=500)httpErrors.push(r.status());});
      p.on('request',r=>{const u=new URL(r.url());if(/^https?:$/.test(u.protocol)&&u.origin!==origin)outside.add(u.origin);});
      return p;
    }
    const click=(p,a)=>p.locator('[data-act="'+a+'"]:visible').first().click();
    const submit=(p,id)=>p.locator('#'+id+' [type=submit]').click();
    const input=(p,n)=>p.locator('[name="'+n+'"]');
    const changeLang=async(p,locale)=>{await click(p,'language');await p.waitForFunction(lang=>document.documentElement.lang===lang,locale);};
    const hp=await page(), pp=await page(390,844), dp=await page(), ap=await page(768,1024);
    const id=code=> (group==='edge'?'ED':'UI')+'-'+code;
    async function sign(p,email,password,role){
      await p.goto(origin+(role==='admin'?'/admin/login':'/login'));
      await input(p,'email').fill(email);await input(p,'password').fill(password);await submit(p,'login-form');
      await p.waitForURL('**/'+role);await p.locator(role==='admin'?'#list':'#current-area').waitFor();
    }
    async function enroll(p,name,role){
      const email=name.toLowerCase().replaceAll(' ','')+'@siswa.ukm.edu.my';
      await p.goto(origin+'/register');await p.locator('input[value='+role+']').check();await input(p,'name').fill(name);await input(p,'email').fill(email);
      if(role==='driver'){await input(p,'vehicle').fill('Silver Myvi');await input(p,'plate').fill('QC 772');}
      await submit(p,'register-form');await p.waitForURL('**/activate?ref=*');
      const ref=await input(p,'ref').inputValue();await ap.locator('[data-tab=registrations]').click();
      await input(ap,'q').fill(ref);await submit(ap,'admin-search');await ap.locator(`[data-ref="${ref}"]`).click();await click(ap,'confirm-issue');
      const code=await ap.locator('code.secret').textContent();await click(ap,'close');
      await input(p,'code').fill(code);await submit(p,'activate-form');
      const password=await p.locator('#generated').textContent();assert.equal(password.length,24);
      await sign(p,email,password,role);return password;
    }
    await check(id('01'),'Public sign-in and responsive widths','Login controls and campus image load at 320, 390, 768 and 1440 CSS pixels without horizontal overflow.',async()=>{
      await hp.goto(origin+'/login');await hp.getByRole('heading',{name:'Welcome back.'}).waitFor();await hp.locator('.poster-photo').evaluate(el=>el.decode());
      for(const width of [320,390,768,1440]){await hp.setViewportSize({width,height:900});
        assert(await hp.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow at '+width);
        await hp.locator('#login-form button[type=submit]').waitFor();}
      return 'All four widths passed; image decoded and submit button rendered.';
    });
    await check(id('02'),'Keyboard and nine-district service area','An accessible dialog lists all nine districts. Escape closes it and returns focus to the opener.',async()=>{
      const opener=hp.locator('.poster-foot [data-act=coverage]');await opener.focus();await hp.keyboard.press('Enter');
      await hp.getByRole('dialog').waitFor();assert.equal(await hp.locator('#modal .chiplist .badge').count(),9);
      assert(await hp.locator('#modal-title').evaluate(el=>el===document.activeElement));await hp.keyboard.press('Escape');await hp.getByRole('dialog').waitFor({state:'hidden'});
      assert(await opener.evaluate(el=>el===document.activeElement),'Focus left the coverage button after Escape.');
      return 'Nine named districts; keyboard open, heading focus, Escape and return passed.';
    });
    await check(id('03'),'Switch language while registering as a driver','The selected role, name, email, vehicle and plate remain in the form after switching language.',async()=>{
      await hp.goto(origin+'/register');await hp.locator('input[value=driver]').check();
      for(const [key,val] of Object.entries({name:'Bilingual Student',email:'bilingual@siswa.ukm.edu.my',vehicle:'Green Myvi',plate:'QC 20'}))await input(hp,key).fill(val);
      await changeLang(hp,'zh-CN');assert(await hp.locator('input[value=driver]').isChecked(),'Driver selection was lost.');
      for(const [key,val] of Object.entries({name:'Bilingual Student',email:'bilingual@siswa.ukm.edu.my',vehicle:'Green Myvi',plate:'QC 20'}))assert.equal(await input(hp,key).inputValue(),val);
      assert(await input(hp,'plate').isEnabled());return 'Four field values, the driver selection and enabled vehicle controls survived the switch.';
    });
    await check(id('04'),'School coordinator and student onboarding','The admin verifies a passenger and driver. Each logs in to the matching desk using a different generated password.',async()=>{
      await sign(ap,admin.login,admin.password,'admin');const a=await enroll(pp,'Mobile Passenger','passenger'), b=await enroll(dp,'Desktop Driver','driver');assert.notEqual(a,b);
      await pp.getByRole('heading',{name:'Passenger desk'}).waitFor();await dp.getByRole('heading',{name:'Driver desk'}).waitFor();return 'Three independent signed-in browser profiles; distinct 24-character generated passwords.';
    });
    const locations={pickup:'FTSM Bangi gate C',dropoff:'Shah Alam library entrance',pickupDistrict:'Hulu Langat',dropoffDistrict:'Petaling'};
    async function fillTrip(){for(const [k,v] of Object.entries(locations)){if(k.endsWith('District'))await input(pp,k).selectOption(v);else await input(pp,k).fill(v);}}
    await check(id('05'),'Switch language while writing a ride request','Both addresses and district selections survive the switch and the passenger can continue editing.',async()=>{
      await fillTrip();await changeLang(pp,'zh-CN');await pp.locator('#ride-form').waitFor();
      for(const [k,v] of Object.entries(locations))assert.equal(await input(pp,k).inputValue(),v,k+' lost after language switch');
      return 'Pickup, destination and both districts preserved on the mobile passenger form.';
    });
    await check(id('06'),'Passenger posts; driver sees the new request automatically','The real board polling cycle shows the passenger request without a manual driver refresh.',async()=>{
      if(await pp.locator('html').getAttribute('lang')!=='en')await changeLang(pp,'en');await fillTrip();await submit(pp,'ride-form');
      await pp.getByRole('heading',{name:'Your active ride'}).waitFor();await dp.bringToFront();
      await dp.locator('[data-op=claim]').waitFor({timeout:18500});
      return 'An open request appeared on the driver board within two 8-second polling intervals.';
    });
    await check(id('07'),'Keyboard focus on the live driver board','An unchanged claim button keeps keyboard focus through a real background refresh.',async()=>{
      const claim=dp.locator('[data-op=claim]');await claim.focus();
      await dp.waitForResponse(r=>new URL(r.url()).pathname==='/api/rides'&&r.status()===200,{timeout:18500});
      await dp.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert(await claim.evaluate(el=>el===document.activeElement),'Polling removed focus from the unchanged Claim ride button.');
      return 'Focus remained on Claim ride after the driver board received another successful list response.';
    });
    await check(id('08'),'Claim, arrival, trip and passenger feedback','Driver advances the trip; passenger sees vehicle/contact then submits a five-star review; completed ride appears in admin.',async()=>{
      await dp.locator('[data-op=claim]').click();await dp.getByRole('heading',{name:'Your assigned ride'}).waitFor();
      await click(pp,'refresh');await pp.getByText('Silver Myvi',{exact:false}).first().waitFor();assert.equal(await pp.locator('#current-area a[href^="mailto:"]').count(),1);
      for(const op of ['arrive','start','complete'])await dp.locator('#current-area [data-op='+op+']').click();
      await click(pp,'refresh');await pp.locator('#ride-form').waitFor();await pp.locator('[data-act=detail]').first().click();await pp.locator('[data-op=feedback]').click();
      await input(pp,'stars').selectOption('5');await input(pp,'comment').fill('Pickup matched the request.');await submit(pp,'feedback-form');
      await pp.getByText('Pickup matched the request.',{exact:false}).waitFor();await click(pp,'close');
      await ap.locator('[data-tab=rides]').click();await ap.locator('#status-filter').selectOption('completed');await ap.getByText(locations.pickup,{exact:true}).waitFor();
      await dp.reload();await dp.locator('[data-tab=history]').click();await dp.getByText('Completed',{exact:true}).waitFor();
      return 'Assigned vehicle visible; all driver stages, stored feedback, admin filter and history after reload passed.';
    });
    await check(id('09'),'Mobile, tablet and desktop role layouts','Passenger, driver and admin dashboards have labelled inputs and fit their assigned viewports.',async()=>{
      for(const p of [pp,dp,ap]){assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Dashboard overflow');
        const unlabelled=await p.locator('input:visible, select:visible, textarea:visible').evaluateAll(list=>list.filter(e=>!e.labels?.length&&!e.getAttribute('aria-label')&&!e.getAttribute('aria-labelledby')).length);assert.equal(unlabelled,0);}
      if(process.env.SG_QC_SCREENSHOTS==='1'){fs.mkdirSync(results,{recursive:true});for(const [p,n] of [[pp,'passenger-mobile'],[dp,'driver-desktop'],[ap,'admin-tablet']])await p.screenshot({path:path.join(results,group+'-'+n+'.png'),fullPage:true});}
      return '390px passenger, 1440px driver and 768px admin passed overflow and visible-input label checks.';
    });
      await check(id('12'),'Retry after a lost submission response','After the server commits a ride but the browser loses the reply, the form displays the error. Retry returns the same ride.',async()=>{
        await pp.bringToFront();await pp.waitForResponse(r=>new URL(r.url()).pathname==='/api/rides'&&r.status()===200,{timeout:18500});
        await fillTrip();await input(pp,'pickup').fill('Retry gate QC');
        await pp.route(origin+'/api/rides',async route=>{
          if(route.request().method()!=='POST')return route.fallback();
          const code=pipe?(await localResponse(route)).status:(await route.fetch()).status();
          if(code!==201)throw Error('The initial submission was not committed.');
          await route.abort('failed');
        },{times:1});
        await submit(pp,'ride-form');await pp.locator('#ride-form [data-error]').filter({hasText:'Connection unavailable'}).waitFor();
        await submit(pp,'ride-form');await pp.getByRole('heading',{name:'Your active ride'}).waitFor();
        const rows=db.prepare('SELECT id FROM rides WHERE pickup=?').all('Retry gate QC');assert.equal(rows.length,1);
        assert.equal(db.prepare("SELECT count(*) n FROM ride_events WHERE ride_id=? AND action='request'").get(rows[0].id).n,1);
        await pp.locator('#current-area [data-op=cancel]').click();await submit(pp,'transition-form');await pp.locator('#ride-form').waitFor();
        return 'Lost reply produced a visible form error. One click to retry recovered the committed ride; 1 ride row and 1 request event.';
      });
      await check(id('10'),'Language preference and sign-out','Chinese preference survives reload; sign-out returns the driver to login and closes access to the desk.',async()=>{
        await hp.reload();await hp.waitForFunction(()=>document.documentElement.lang==='zh-CN');
        await click(dp,'account');await click(dp,'logout');await dp.waitForURL('**/login');await dp.locator('#login-form').waitFor();
        assert.equal(await dp.evaluate(async()=>(await fetch('/api/active')).status),401);
        return 'Chinese locale persisted; sign-out showed login and the former session received HTTP 401 for active rides.';
    });
    await check(id('11'),'Browser runtime and asset requests','The exercised journey has zero page exceptions, server 5xx responses and third-party or map requests.',async()=>{
      assert.equal(errors.length,0,errors.join(' | '));assert.equal(httpErrors.length,0);assert.equal(outside.size,0);
      return '0 uncaught page exceptions, 0 HTTP 5xx responses, 0 third-party origins.';
    });
  } finally {
      if(browser)await browser.close();agent.destroy();
    if(pipeServer)await new Promise(r=>pipeServer.close(r));await new Promise(r=>server.close(r));db.close();tmp.clean();
      if(browser)save({browser:group,version,transport:pipe?'production HTTP handler via local socket':'loopback TCP',viewports:[320,390,768,1440]});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
