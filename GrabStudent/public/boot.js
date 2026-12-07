'use strict';
async function initialise(){
  const meta=await api('session');Object.assign(S,meta);
  if(S.user&&!protectedPage()&&!['/activate'].includes(path())){location.replace('/'+S.user.role);return;}
  if(protectedPage()&&(!S.user||path()!=='/'+S.user.role)){location.replace(S.user?'/'+S.user.role:'/login');return;}
  frame();if(protectedPage()){deskScaffold();await refreshDesk();}else authPage();
}
async function copyText(value){try{await navigator.clipboard.writeText(value);notify(t('Copied.','已复制。'));}catch{notify(t('Select the displayed value and copy it.','请选择显示的内容并复制。'));}}
function syncDriverFields(){
  const fields=$('#driver-fields');
  if(!fields)return;
  const driver=$('#register-form').elements.role.value==='driver';
  fields.hidden=!driver;
  fields.querySelectorAll('input').forEach(input=>{input.required=driver;input.disabled=!driver;});
}
function translatePage(){
  const form=$('#main form'),draft=form?readForm(form):null,requestKey=S.passKey;
  language=language==='en'?'zh':'en';
  try{localStorage.setItem('sg-language',language);}catch{}
  closeModal();frame();
  if(protectedPage()){deskScaffold();renderCurrent();}else authPage();
  const replacement=form&&document.getElementById(form.id);
  if(replacement){
    for(const [name,value] of Object.entries(draft)){
      const control=replacement.elements.namedItem(name);
      if(control)control.value=value;
    }
    if(replacement.id==='register-form')syncDriverFields();
    if(replacement.id==='ride-form')S.passKey=requestKey;
  }
  $('#header [data-act=language]').focus({preventScroll:true});
}
async function dispatch(el){
  const act=el.dataset.act;
  switch(act){
    case 'close':closeModal();break;
    case 'coverage':coverage();break;
    case 'language':translatePage();if(protectedPage())await refreshDesk();break;
    case 'reveal':{const i=el.closest('.password-wrap').querySelector('input');i.type=i.type==='text'?'password':'text';el.setAttribute('aria-pressed',String(i.type==='text'));break;}
    case 'copy-password':if(S.generated)await copyText(S.generated.password);break;
    case 'copy-code':if(S.modal?.code)await copyText(S.modal.code);break;
    case 'account':openAccount();break;
    case 'logout':await api('logout',{});location.replace(S.user.role==='admin'?'/admin/login':'/login');break;
    case 'refresh':await refreshDesk();break;
    case 'tab':S.tab=el.dataset.tab;S.page=1;S.query='';S.extended=false;S.items=[];S.next=null;deskScaffold();await refreshDesk();break;
    case 'more':if(S.next)await refreshDesk(true);break;
    case 'admin-prev':S.page=Math.max(1,S.page-1);await refreshDesk();break;
    case 'admin-next':S.page++;await refreshDesk();break;
    case 'detail':await openTrip(Number(el.dataset.id));break;
    case 'ride-action':await rideAction(el);break;
    case 'issue-code':{
      const r=S.items.find(x=>x.ref===el.dataset.ref);if(!r)return;
      modal(t('Verify school identity','核实学校身份'),`<p>${t('Check the student or staff ID against this name, school email and request reference before issuing a code. Give the individual code only to this account owner.','请先核对学生证或职员证、姓名、学校邮箱及申请编号。个人验证码只交给该账号本人。')}</p><div class="info wrap-any"><b>${esc(r.name)}</b><br>${esc(r.email)}<br>${esc(r.ref)}</div>${btn('confirm-issue',t('Identity checked · issue code','已核实身份，签发验证码'),'btn')}`,{kind:'issue',ref:r.ref});break;
    }
    case 'confirm-issue':{
      const out=await api(`admin/registrations/${S.modal.ref}/code`,{});
      modal(t('One-time verification code','一次性验证码'),`<p>${esc(out.email)} · ${esc(out.ref)}</p><code class="secret">${esc(out.code)}</code><p class="fine">${t('Valid until','有效期至')} ${esc(clock(out.expiresAt))} MYT</p>${btn('copy-code',ico('copy')+t('Copy code','复制验证码'),'secondary')}`,{kind:'issued',code:out.code});break;
    }
    case 'account-status':{
      const id=Number(el.dataset.id),yes=el.dataset.enable==='1',u=S.items.find(x=>x.id===id);if(!u)return;
      modal(yes?t('Restore account access?','恢复账号权限？'):t('Suspend account access?','停用此账号？'),`<strong>${esc(u.name)}</strong><p>${esc(u.email)}</p>${btn('confirm-status',yes?t('Restore access','恢复权限'):t('Suspend access','停用账号'),yes?'btn':'danger')}`,{kind:'status',id,yes});break;
    }
    case 'confirm-status':await api(`admin/users/${S.modal.id}/status`,{enabled:S.modal.yes});closeModal();await refreshDesk();break;
  }
}
async function formAction(f){
  if(['login-form','register-form','recover-form','activate-form'].includes(f.id))return authForm(f);
  const data=readForm(f);
  if(f.id==='password-form'){const o=await api('password',data);S.user=o.user;S.csrf=o.csrf;closeModal();notify(t('Password changed.','密码已修改。'));return;}
  if(f.id==='ride-form'){
    try{await api('rides',{...data,key:S.passKey});S.passKey=uuid();await refreshDesk();notify(t('Request posted to all drivers.','已向所有司机发布订单。'));}
    catch(e){if(e.code==='ACTIVE_RIDE'){await refreshDesk();errorAt(null,e);}else throw e;}return;
  }
  if(f.id==='transition-form'){const m=S.modal;await doAction(m.id,m.op,m.version,data.note||'');return;}
  if(f.id==='feedback-form'){const id=S.modal.id;await api(`rides/${id}/feedback`,{stars:Number(data.stars),comment:data.comment});await openTrip(id);return;}
  if(f.id==='admin-search'){S.query=data.q||'';S.page=1;await refreshDesk();}
}
document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-act]');if(!el||el.disabled)return;e.preventDefault();
  el.disabled=true;try{await dispatch(el);}catch(err){errorAt(null,err);}finally{el.disabled=false;}
});
document.addEventListener('submit',async e=>{
  const f=e.target;e.preventDefault();const b=e.submitter;if(b)b.disabled=true;
  const err=$('[data-error]',f);if(err)err.textContent='';
  try{await formAction(f);}catch(ex){errorAt(f,ex);}finally{if(b)b.disabled=false;}
});
document.addEventListener('change',e=>{
  const el=e.target;
  if(el.name==='role')syncDriverFields();
  if(el.id==='district-filter'){S.district=el.value;refreshDesk();}
  if(el.id==='status-filter'){S.status=el.value;refreshDesk();}
  if(['pickup','dropoff'].includes(el.name)){const match=commonStops.find(([v])=>v.toLowerCase()===el.value.trim().toLowerCase());if(match&&el.form)el.form.elements[el.name+'District'].value=match[1];}
});
$('#modal').addEventListener('cancel',()=>{S.modal=null;});
$('#modal').addEventListener('click',e=>{const d=$('#modal');if(e.target!==d)return;const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeModal();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&S.user&&protectedPage())refreshDesk(false,true);});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
setInterval(()=>{if(S.user&&protectedPage())refreshDesk(false,true);},8000);
initialise().catch(e=>{$('#main').innerHTML=`<div class="wait"><h2>${t('Couldn’t open Student Grab','暂时无法打开网站')}</h2><p>${esc(msg(e))}</p><a class="secondary" href="/login">${t('Try again','再试一次')}</a></div>`;});
