'use strict';
const $=(s,r=document)=>r.querySelector(s);
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let language='en';try{language=localStorage.getItem('sg-language')==='zh'?'zh':'en';}catch{}
const t=(en,zh)=>language==='zh'?zh:en;
const symbols={car:'<path d="m4 11 2-5h12l2 5m-17 1 2-2h14l2 2v6H3zM5 18v2m14-2v2M6 14h2m8 0h2"/>',
  pin:'<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.2"/>',
  route:'<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h5a3 3 0 0 0 0-6h-2a3 3 0 0 1 0-6h5"/>',
  wheel:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="m4 9 5 2m6 0 5-2m-8 6v5"/>',
  key:'<circle cx="8" cy="9" r="4"/><path d="m11 12 9 9m-5-5 3-3m-1 5 3-3"/>',
  person:'<circle cx="12" cy="8" r="3.5"/><path d="M4 20a8 8 0 0 1 16 0"/>',
  list:'<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8m-8 4h8m-8 4h5"/>',
  shield:'<path d="m12 3 7 3v5c0 4.3-2.9 7.3-7 10-4.1-2.7-7-5.7-7-10V6z"/><path d="m8.5 11.5 2.3 2.3 4.7-4.7"/>',
  eye:'<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/>',
  x:'<path d="m6 6 12 12M18 6 6 18"/>',refresh:'<path d="M20 10a8 8 0 0 0-14-4L3 9m0-5v5h5m-4 5a8 8 0 0 0 14 4l3-3m0 5v-5h-5"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 8V3H3v12h5"/>',mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>'};
const ico=k=>`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${symbols[k]||''}</svg>`;
const badge=(k,txt)=>`<span class="badge">${ico(k)}${txt}</span>`;
const sym=k=>`<span class="symbol">${ico(k)}</span>`;
const btn=(act,label,cl='secondary',attr='')=>`<button type="button" class="${cl}" data-act="${act}" ${attr}>${label}</button>`;
const roles={passenger:['Passenger','乘客'],driver:['Driver','司机'],admin:['Administrator','管理员']};
const statuses={open:['Waiting for a driver','等待司机接单'],claimed:['Driver assigned','司机已接单'],arrived:['Driver arrived','司机已到达'],on_trip:['On the way','行程中'],completed:['Completed','已完成'],cancelled:['Cancelled','已取消'],no_show:['No-show','未到场']};
const statusName=s=>statuses[s]?t(...statuses[s]):s;
const stateTag=s=>`<span class="state ${s==='completed'?'done':['cancelled','no_show'].includes(s)?'stop':'live'}">${esc(statusName(s))}</span>`;
const clock=ts=>new Intl.DateTimeFormat(language==='zh'?'zh-CN':'en-GB',{timeZone:'Asia/Kuala_Lumpur',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hour12:false}).format(ts);
const S={user:null,csrf:null,config:null,tab:null,active:null,items:[],next:null,ref:'',delivery:null,generated:null,page:1,query:'',district:'',status:'',overview:null,modal:null,seq:0,stale:false,passKey:null};
const path=()=>location.pathname.replace(/\/$/,'')||'/';
const protectedPage=()=>['/passenger','/driver','/admin'].includes(path());
const uuid=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
const errorZh={INVALID:'请检查必填栏和输入长度。',SCHOOL_EMAIL:'请使用页面列出的学校邮箱。',PHONE:'请输入有效电话号码，包括区号。',CREDENTIALS:'账号或密码不正确，或该账号已被停用。',CODE:'激活编号或验证码无效、过期或已使用。',ACTIVE_RIDE:'该账号已有进行中的行程，请先完成或取消。',TAKEN:'这笔订单已被其他司机接走，或已发生变更。',DRIVER_BUSY:'请先完成或释放当前行程。',CHANGED:'行程状态已更新，请重新查看。',SAME_STOP:'请选择两个不同的地点。',DISTRICT:'请为两个地点选择雪兰莪县区。',RATE_LIMIT:'尝试次数过多，请稍后再试。',FORBIDDEN:'此账号没有操作权限。',PASSWORD:'新密码需要 12 至 128 个字符。',LOGIN:'请重新登录。',CSRF:'请刷新页面再试。',NOTE:'请填写原因。',ACCOUNT_EXISTS:'该账号已注册，请登录或找回密码。',NETWORK:'连接失败，请检查网络后重试。',INACTIVE:'此账号已停用。'};
errorZh.ALREADY_CLAIMED='你已释放过这笔订单，其他司机可接单。';
function msg(e){return language==='zh'&&errorZh[e.code]?errorZh[e.code]:e.message;}
async function api(endpoint,body){
  const opt={credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}};
  if(body!==undefined){opt.method='POST';Object.assign(opt.headers,{'Content-Type':'application/json','X-Student-Grab':'1'});if(S.csrf)opt.headers['X-CSRF-Token']=S.csrf;opt.body=JSON.stringify(body);}
  let res;try{res=await fetch('/api/'+endpoint,opt);}catch{throw Object.assign(Error('Connection unavailable. Please try again.'),{code:'NETWORK'});}
  const result=await res.json().catch(()=>({}));if(!res.ok){
    if(res.status===401&&protectedPage())location.replace(path()==='/admin'?'/admin/login':'/login');
    throw Object.assign(Error(result.message||'The request could not be completed.'),{code:result.error,status:res.status});
  }return result;
}
function notify(message){const el=$('#toast');el.textContent=message;el.classList.add('on');clearTimeout(notify.timer);notify.timer=setTimeout(()=>el.classList.remove('on'),3000);}
function errorAt(form,e){const box=form?.querySelector('[data-error]')||$('#modal[open] [data-error]')||$('#page-error');if(box){box.textContent=msg(e);box.hidden=false;}else notify(msg(e));}
function modal(title,body,context={}){
  const d=$('#modal');S.modal=context;$('#modal-body').innerHTML=`<div class="modal-head"><h2 id="modal-title" tabindex="-1">${title}</h2>${btn('close',ico('x'),'iconbtn',`aria-label="${t('Close','关闭')}"`)}</div><div class="space">${body}<p class="error" role="alert" data-error></p></div>`;
  if(!d.open)d.showModal();$('#modal-title').focus({preventScroll:true});d.scrollTop=0;
}
function closeModal(){S.modal=null;if($('#modal').open)$('#modal').close();}
function frame(){
  const logged=S.user&&protectedPage();document.documentElement.lang=language==='zh'?'zh-CN':'en';
  $('.skip').textContent=t('Skip to content','跳至主要内容');
  $('#header').innerHTML=`<div class="bar wrap"><a class="brand" href="${logged?'/'+S.user.role:'/login'}"><img src="/favicon.svg" alt=""><b>Student</b><span>Grab</span></a><div class="end"><nav class="nav"><button class="area-nav" type="button" data-act="coverage">${t('Service area','服务地区')}</button>${logged?`<span class="role-tag">${badge(S.user.role==='admin'?'shield':S.user.role==='driver'?'wheel':'person',t(...roles[S.user.role]))}</span>`:`<a href="${path()==='/admin/login'?'/login':'/admin/login'}">${path()==='/admin/login'?t('Student sign-in','学生登录'):t('Admin sign-in','管理员登录')}</a>`}</nav><i class="divider"></i>${btn('language',t('中文','EN'),'lang',`aria-label="${t('Switch to Chinese','Switch to English')}"`)}${logged?btn('account',esc(S.user.name.split(/\s+/).slice(0,2).map(x=>[...x][0]).join('').toUpperCase()),'avatar',`aria-label="${t('Account settings','账号设置')}"`):''}</div></div>`;
  $('#footer').innerHTML=`<span class="inline">${ico('route')} Student Grab</span><span>${t('Selangor, Malaysia','马来西亚 · 雪兰莪')}</span>`;
}
function coverage(){
  modal(t('Selangor service area','雪兰莪服务范围'),`<p class="muted">${t('Both pickup and destination can be anywhere in these nine districts. Enter a landmark, building or street address for each stop.','上车点和目的地可位于以下九个县区。填写地标、建筑名称或街道地址即可。')}</p><div class="chiplist">${S.config.districts.map(d=>`<span class="badge">${esc(d)}</span>`).join('')}</div>`);
}
function passwordField(name,title,auto='current-password'){
  return `<label class="field"><span>${title}</span><span class="password-wrap"><input name="${name}" type="password" autocomplete="${auto}" maxlength="160" required>${btn('reveal',ico('eye'),'reveal',`aria-label="${t('Show or hide password','显示或隐藏密码')}" aria-pressed="false"`)}</span></label>`;
}
function openAccount(){
  modal(t('Your account','账号设置'),`<div><h3>${esc(S.user.name)}</h3><p class="muted">${esc(S.user.email)} · ${t(...roles[S.user.role])}</p>${S.user.vehicle?`<p class="sub">${esc(S.user.vehicle)} · ${esc(S.user.plate)}</p>`:''}</div><form class="form" id="password-form">${passwordField('currentPassword',t('Current password','当前密码'))}${passwordField('newPassword',t('New password · at least 12 characters','新密码 · 至少 12 个字符'),'new-password')}<p class="error" data-error role="alert"></p><button class="secondary" type="submit">${t('Change password','修改密码')}</button></form><hr class="line">${btn('logout',t('Sign out','退出登录'),'plain')}`,{kind:'account'});
}
function readForm(f){return Object.fromEntries(new FormData(f).entries());}
function listOptions(arr,value='',placeholder=''){return (placeholder?`<option value="">${esc(placeholder)}</option>`:'')+arr.map(x=>`<option value="${esc(x)}" ${x===value?'selected':''}>${esc(x)}</option>`).join('');}
function empty(i,h,d){return `<div class="empty">${sym(i)}<h3>${h}</h3><p>${d}</p></div>`;}
