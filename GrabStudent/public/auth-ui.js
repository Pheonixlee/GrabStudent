'use strict';
function authPage(){
  const page=path(),admin=page==='/admin/login';
  const poster=`<section class="poster"><div class="poster-copy"><span class="micro stamp"><i class="dash"></i>${t('UKM student transport','UKM 学生出行')}</span><h1>${t('Student rides in<br><em>Selangor.</em>','校园出行，<br><em>遍及雪兰莪。</em>')}</h1></div><img class="poster-photo" src="/selangor-ride.webp" alt="${t('A lime-green car waiting beneath rain trees on campus','一辆绿色轿车停在校园雨树下')}"><div class="poster-foot"><span class="inline">${ico('pin')}${t('All 9 Selangor districts','雪兰莪全部 9 个县区')}</span>${btn('coverage',t('View coverage','查看范围'),'')}</div></section>`;
  let body,title='';
  if(page==='/register'){
    title=t('Create your account','创建学生账号');
    body=`<p class="desc">${t('Choose how you use Student Grab. Your password is generated after your school identity is verified.','选择使用身份。学校身份验证完成后，系统会为你生成密码。')}</p><form class="form" id="register-form"><fieldset class="role-field"><legend>${t('Account type','账号类型')}</legend><div class="choices">${['passenger','driver'].map((r,i)=>`<label class="radio-choice"><input type="radio" name="role" value="${r}" ${i?'':'checked'}>${ico(i?'wheel':'person')}${t(...roles[r])}</label>`).join('')}</div></fieldset><label class="field">${t('Full name','姓名')}<input name="name" autocomplete="name" minlength="2" maxlength="70" required></label>${schoolEmail()}<label class="field">${t('Phone number (optional)','电话号码（选填）')}<input type="tel" autocomplete="tel" name="phone" maxlength="24" placeholder="+60"></label><div class="cols" id="driver-fields" hidden><label class="field">${t('Car model and colour','车型与颜色')}<input name="vehicle" maxlength="65" placeholder="${t('e.g. Silver Perodua Myvi','例如：银色 Perodua Myvi')}" disabled></label><label class="field">${t('Vehicle plate','车牌号码')}<input name="plate" maxlength="18" disabled></label></div>${submit(t('Continue to verification','继续身份验证'))}</form><div class="join"><a class="secondary" href="/login">${t('Back to sign in','返回登录')}</a></div>`;
  }else if(page==='/recover'){
    title=t('Recover your account','找回账号');
    body=`<p class="desc">${t('Verify your school identity to receive a new system-generated password.','验证学校身份后，系统会生成新密码。')}</p><form id="recover-form" class="form">${schoolEmail()}${submit(t('Request recovery','申请找回密码'))}</form><div class="join"><a class="secondary" href="/activate">${t('Already have a verification code?','已有验证码？')}</a><a class="txt" href="/login">${t('Back to sign in','返回登录')}</a></div>`;
  }else if(page==='/activate'){
    title=S.generated?t('Your account is ready','账号已就绪'):t('Verify your identity','验证学校身份');
    if(S.generated){
      const g=S.generated;
      body=`<div class="space"><p class="desc">${t('Save your generated password now. This is the only time it will be displayed.','请现在保存系统生成的密码。密码只在此页面显示一次。')}</p><label class="field">${t('School email','学校邮箱')}<span>${esc(g.email)}</span></label><div class="field">${t('Generated password','系统生成的密码')}<code class="secret" id="generated">${esc(g.password)}</code></div>${btn('copy-password',ico('copy')+t('Copy password','复制密码'),'secondary')}<a class="btn wide" href="/login">${t('Continue to sign in','前往登录')}</a></div>`;
    }else{
      const ref=new URLSearchParams(location.search).get('ref')||'';
      const automatic=S.config.mail;
      body=`<p class="desc">${automatic?t('If eligible, check your school inbox for the code. A campus coordinator can also issue a code after checking your student or staff ID.','如符合条件，请到学校邮箱查看验证码。也可携带学生证或职员证向管理员领取。'):t('Show your school ID and the reference below to a campus administrator. Enter the individual code they give you.','请向校园管理员出示学生证或职员证及下方申请编号，然后输入管理员发给你的个人验证码。')}</p><form id="activate-form" class="form"><label class="field">${t('Request reference','申请编号')}<input name="ref" required maxlength="25" value="${esc(ref)}" autocomplete="off" spellcheck="false"></label><label class="field">${t('One-time verification code','一次性验证码')}<input name="code" required maxlength="25" autocomplete="one-time-code" spellcheck="false"></label><p class="fine">${t('Codes expire in 20 minutes. Keep your reference if you return later.','验证码有效期为 20 分钟。若稍后再回来，请保存申请编号。')}</p>${submit(t('Generate my password','生成我的密码'))}</form><div class="join"><a class="txt" href="/login">${t('Back to sign in','返回登录')}</a></div>`;
    }
  }else{
    title=admin?t('Administrator sign in','管理员登录'):t('Welcome back.','欢迎回来。');
    body=`<p class="desc">${admin?t('Manage school accounts and oversee active rides.','管理学校账号，查看和处理正在进行的行程。'):t('Sign in to request a ride or pick up a fellow student.','登录后即可发布乘车需求，或作为司机接单。')}</p><form id="login-form" class="form"><label class="field">${admin?t('Administrator login','管理员账号'):t('School email','学校邮箱')}<input name="email" type="${admin?'text':'email'}" autocomplete="username" maxlength="190" placeholder="${admin?'admin':'name@'+esc(S.config.domains[0])}" required></label>${passwordField('password',t('Password','密码'))}${admin?'':`<a class="txt" href="/recover">${t('Forgot password?','忘记密码？')}</a>`}${submit(t('Sign in','登录'))}</form><div class="join">${admin?`<a class="secondary" href="/login">${t('Student sign-in','学生登录')}</a>`:`<p>${t('New to Student Grab?','第一次使用 Student Grab？')}</p><a class="secondary" href="/register">${t('Create a student account','创建学生账号')}</a><a class="txt resume-code" href="/activate">${t('Finish account verification','继续账号验证')}</a>`}</div>`;
  }
  document.title=title+' · Student Grab';
  $('#main').innerHTML=`<div class="auth-layout">${poster}<section class="auth-card"><span class="micro stamp"><i class="dash"></i>${admin?t('Campus operations','校园管理'):t('Student access','学生入口')}</span><h2>${title}</h2>${body}</section></div>`;
}
function schoolEmail(){return `<div class="space tight"><label class="field">${t('School email','学校邮箱')}<input type="email" name="email" autocomplete="email" maxlength="190" placeholder="name@${esc(S.config.domains[0])}" required></label><details class="fine"><summary>${t('Accepted school email domains','接受的学校邮箱域名')}</summary><span class="wrap-any">${esc(S.config.domains.map(d=>'@'+d).join(' · '))}</span></details></div>`;}
function submit(label){return `<p class="error" data-error role="alert"></p><button type="submit" class="btn big wide">${label}</button>`;}
async function authForm(f){
  const data=readForm(f);
  if(f.id==='login-form'){const out=await api('login',{...data,adminOnly:path()==='/admin/login'});location.assign('/'+out.user.role);return;}
  if(f.id==='register-form'||f.id==='recover-form'){
    const result=await api(f.id==='register-form'?'register':'recover',data);
    location.assign('/activate?ref='+encodeURIComponent(result.ref));return;
  }
  if(f.id==='activate-form'){const out=await api('activate',data);S.generated=out;authPage();window.scrollTo(0,0);}
}
