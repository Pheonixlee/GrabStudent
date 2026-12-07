'use strict';
const commonStops=[
  ['KTM UKM Station, Bangi','Hulu Langat'],['Kolej Pendeta Za’ba, UKM','Hulu Langat'],['FTSM, UKM Bangi','Hulu Langat'],['Kajang MRT Station','Hulu Langat'],
  ['Kompleks PKNS, Shah Alam','Petaling'],['Subang Jaya LRT Station','Petaling'],['Kelana Jaya LRT Station','Petaling'],['Klang KTM Station','Klang'],
  ['Gombak LRT Station','Gombak'],['Rawang KTM Station','Gombak'],['KLIA Terminal 1','Sepang'],['Cyberjaya City Centre MRT Station','Sepang'],
  ['Banting Bus Terminal','Kuala Langat'],['Kuala Selangor Bus Terminal','Kuala Selangor'],['Kuala Kubu Bharu KTM Station','Hulu Selangor'],['Pekan Sabak Bernam','Sabak Bernam']
];
function placeFields(key,title){
  return `<div class="place-fields"><div class="place-head"><i class="marker ${key==='dropoff'?'to':''}"></i>${title}</div><label class="field"><span class="visually-hidden">${title} ${t('address','地址')}</span><input name="${key}" list="stops" required minlength="2" maxlength="160" placeholder="${t('Building, landmark or street address','建筑、地标或街道地址')}"></label><label class="field"><span class="visually-hidden">${title} ${t('district','县区')}</span><select name="${key}District" required>${listOptions(S.config.districts,'',t('Select district','选择县区'))}</select></label></div>`;
}
function bookingForm(){
  return `<div class="panel-title">${sym('route')}<h2>${t('Request a ride','发布乘车需求')}</h2></div><form id="ride-form" class="form">${placeFields('pickup',t('Pickup','上车地点'))}${placeFields('dropoff',t('Destination','目的地'))}<datalist id="stops">${commonStops.map(([n])=>`<option value="${esc(n)}"></option>`).join('')}</datalist>${submit(t('Post ride request','发布订单'))}<p class="fine">${t('Your request is visible to every registered driver in Selangor.','订单会显示给所有已激活的司机。')}</p></form>`;
}
function locations(r){return `<div class="locations">${[['pickup','pickupDistrict'],['dropoff','dropoffDistrict']].map(([k,d],i)=>`<div class="location"><i aria-hidden="true" class="marker ${i?'to':''}"></i><span><strong>${esc(r[k])}</strong><small>${esc(r[d])}</small></span></div>`).join('')}</div>`;}
function refLabel(r){return `<span class="route-ref">SG-${String(r.id).padStart(5,'0')}</span>`;}
function contact(r){
  const c=S.user.role==='driver'?r.passenger:r.driver;
  if(!c)return '';
  return `<div class="contacts"><span class="micro">${S.user.role==='driver'?t('Your passenger','乘客'):t('Assigned driver','接单司机')}</span><strong>${esc(c.name)}</strong>${c.vehicle?`<span>${esc(c.vehicle)} · <b>${esc(c.plate)}</b></span>`:''}${c.email?`<span class="row-actions"><a class="inline-link" href="mailto:${esc(encodeURIComponent(c.email))}">${t('Email','电邮')}</a>${c.phone?`<a class="inline-link" href="tel:${esc(c.phone)}">${esc(c.phone)}</a>`:''}</span>`:''}</div>`;
}
const tokens={claim:['Claim ride','接单'],arrive:['Mark arrived','标记已到达'],start:['Start trip','开始行程'],complete:['Complete trip','完成行程'],release:['Release request','释放订单'],cancel:['Cancel request','取消订单'],no_show:['Record no-show','记录未到场'],feedback:['Rate trip','评价行程']};
function rideBtn(r,act,cl='secondary',disabled=false){return btn('ride-action',t(...tokens[act]),cl,`data-op="${act}" data-id="${r.id}" data-v="${r.version}" ${disabled?'disabled':''}`);}
function actions(r,board=false){
  const role=S.user.role,items=[];
  if(board){items.push(rideBtn(r,'claim','btn',!!S.active));}
  else if(role==='passenger'){
    if(['open','claimed','arrived'].includes(r.status))items.push(rideBtn(r,'cancel','plain'));
    if(['completed','no_show'].includes(r.status))items.push(rideBtn(r,'feedback','secondary'));
  }else if(role==='driver'){
    const next={claimed:'arrive',arrived:'start',on_trip:'complete'}[r.status];if(next)items.push(rideBtn(r,next,'btn'));
    if(['claimed','arrived'].includes(r.status))items.push(rideBtn(r,'release','plain'));
    if(r.status==='arrived')items.push(rideBtn(r,'no_show','plain'));
  }else if(role==='admin'&&['open','claimed','arrived','on_trip'].includes(r.status))items.push(rideBtn(r,'cancel','plain'));
  return items.length?`<div class="row-actions">${items.join('')}</div>`:'';
}
function rideCard(r,board=false){
  return `<article class="ride-item"><div class="between">${refLabel(r)}${stateTag(r.status)}</div>${locations(r)}<span class="sub">${esc(clock(r.createdAt))} MYT</span><div class="row-actions">${board?rideBtn(r,'claim','btn tiny',!!S.active):btn('detail',t('Trip details','查看行程'),'secondary tiny',`data-id="${r.id}"`)}</div></article>`;
}
function activeCard(r){
  const h=S.user.role==='driver'?t('Your assigned ride','已接行程'):t('Your active ride','当前行程');
  return `<div class="panel-title">${sym('car')}<h2>${h}</h2></div><div class="space"><div class="between">${refLabel(r)}${stateTag(r.status)}</div>${locations(r)}${contact(r)}${r.status==='open'?`<p class="info">${t('Your request is on the driver board. This page updates when a driver claims it.','订单已发布。司机接单后，这里会自动显示司机和车辆资料。')}</p>`:''}${actions(r)}${btn('detail',t('View trip history','查看状态记录'),'plain',`data-id="${r.id}"`)}</div>`;
}
const titles={passenger:['Passenger desk','乘客中心'],driver:['Driver desk','司机工作台'],admin:['Campus operations','校园管理']};
const leads={passenger:['Post your pickup and destination anywhere in Selangor.','填写雪兰莪州内的上车地点和目的地。'],driver:['Choose an open request and manage your assigned ride.','浏览待接订单，并管理已接行程。'],admin:['Manage campus access and monitor ride requests.','管理账号权限，查看和处理叫车订单。']};
function tabs(items){return `<nav class="tabs" aria-label="${t('Workspace sections','工作台栏目')}">${items.map(([v,l])=>btn('tab',l,'',`data-tab="${v}" aria-pressed="${S.tab===v}"`)).join('')}</nav>`;}
function deskScaffold(){
  const role=S.user.role;document.title=t(...titles[role])+' · Student Grab';
  if(!S.tab)S.tab=role==='driver'?'board':role==='admin'?'rides':'history';
  let content;
  if(role==='admin'){
    content=`<div id="stats" class="stats"></div>${tabs([['rides',t('Rides','行程')],['registrations',t('Verification requests','验证申请')],['users',t('Accounts','账号')]])}<section class="panel"><div class="section-line"><h2>${S.tab==='rides'?t('Ride register','订单记录'):S.tab==='users'?t('School accounts','学校账号'):t('Verification requests','验证申请')}</h2>${S.tab==='rides'?`<label class="filter"><select id="status-filter" aria-label="${t('Filter by status','按状态筛选')}"><option value="">${t('All statuses','全部状态')}</option>${Object.keys(statuses).map(x=>`<option value="${x}" ${S.status===x?'selected':''}>${statusName(x)}</option>`).join('')}</select></label>`:''}</div>${S.tab!=='rides'?`<form id="admin-search" class="searchbar"><input class="search" name="q" value="${esc(S.query)}" aria-label="${t('Search','搜索')}" placeholder="${S.tab==='users'?t('Search name or email','搜索姓名或邮箱'):t('Search email or reference','搜索邮箱或申请编号')}"><button type="submit" class="secondary">${t('Search','搜索')}</button></form>`:''}<div id="list"></div></section>`;
  }else{
    const rs=role==='driver'?tabs([['board',t('Open requests','待接订单')],['history',t('My rides','我的行程')]]):'';
    content=`${rs}<div class="grid2"><section class="panel" id="current-area"></section><section class="panel"><div class="section-line"><h2>${S.tab==='board'?t('Available rides','可接订单'):t('Ride history','行程记录')}</h2>${S.tab==='board'?`<label class="filter"><select id="district-filter" aria-label="${t('Filter pickup district','筛选上车县区')}">${listOptions(S.config.districts,S.district,t('All districts','全部县区'))}</select></label>`:''}</div><div id="list"></div></section></div>`;
  }
  $('#main').innerHTML=`<div class="dash-page"><div class="intro"><div><span class="micro stamp"><i class="dash"></i>${t('Selangor ride service','雪兰莪叫车服务')}</span><h1>${t(...titles[role])}</h1><p>${t(...leads[role])}</p></div>${btn('refresh',ico('refresh')+t('Refresh','刷新'),'secondary tiny')}</div><p id="page-error" class="error load-fail" role="alert" hidden></p>${content}</div>`;
}
function updatePanel(container, markup){
  if(container.renderedMarkup===markup)return;
  const focused=document.activeElement;
  const oldAction=container.contains(focused)?focused.closest('[data-act]'):null;
  container.innerHTML=markup;
  container.renderedMarkup=markup;
  if(!oldAction)return;
  const identity=['act','op','id','ref'];
  const next=[...container.querySelectorAll('[data-act]:not(:disabled)')].find(control=>
    identity.every(key=>control.dataset[key]===oldAction.dataset[key]));
  if(next){next.focus({preventScroll:true});}
  else{container.tabIndex=-1;container.focus({preventScroll:true});}
}
function renderCurrent(){
  const target=$('#current-area');if(!target)return;
  if(S.active){updatePanel(target,activeCard(S.active));return;}
  if(S.user.role==='passenger'){if(!$('#ride-form',target)){S.passKey=uuid();updatePanel(target,bookingForm());}return;}
  updatePanel(target,`<div class="panel-title">${sym('wheel')}<h2>${t('Your current ride','当前行程')}</h2></div>${empty('car',t('Ready for a pickup','等待接单'),t('Choose an open request. Its passenger and pickup details will appear here.','选择一笔待接订单，乘客和接送资料便会显示在这里。'))}`);
}
function renderStats(v){$('#stats').innerHTML=[['open',t('Open requests','待接订单')],['active',t('Assigned rides','已接行程')],['users',t('Active members','已激活成员')],['pending',t('Pending verification','待验证')]].map(([k,l])=>`<div class="stat"><strong>${v[k]}</strong><span>${l}</span></div>`).join('');}
function adminRows(items){
  if(!items.length)return empty('list',t('No matching records','暂无匹配记录'),t('New records appear here as students use the service.','学生开始使用服务后，相关记录会显示在这里。'));
  return items.map(r=>{
    const verify=S.tab==='registrations';
    return `<article class="person-card"><div class="split"><div class="wrap-any"><h3>${esc(r.name)}</h3><p>${esc(r.email)}</p><span class="sub">${t(...roles[r.role])}${verify?' · '+(r.kind==='recover'?t('Password recovery','找回密码'):t('Registration','注册')):r.vehicle?' · '+esc(r.vehicle)+' · '+esc(r.plate):''}</span></div>${verify?`<span class="route-ref">${esc(r.ref)}</span>`:`<span class="state ${r.enabled?'live':'stop'}">${r.enabled?t('Active','已启用'):t('Suspended','已停用')}</span>`}</div><div class="row-actions">${verify?btn('issue-code',t('Issue verification code','签发验证码'),'secondary tiny',`data-ref="${esc(r.ref)}"`):r.role==='admin'?'':btn('account-status',r.enabled?t('Suspend access','停用账号'):t('Restore access','恢复权限'),'plain tiny',`data-id="${r.id}" data-enable="${r.enabled?'0':'1'}"`)}</div></article>`;
  }).join('');
}
async function refreshDesk(append=false,automatic=false){
  if(!protectedPage()||!S.user)return;
  if(automatic&&(document.hidden||S.modal||S.extended))return;
  const seq=++S.seq,role=S.user.role,admin=role==='admin',table=admin&&S.tab!=='rides';
  const endpoint=table?'admin/'+(S.tab==='users'?'users':'registrations')+'?'+new URLSearchParams({q:S.query,page:String(S.page)}):
    'rides?'+new URLSearchParams({view:admin?'all':S.tab==='board'?'board':'mine',before:append&&S.next?String(S.next):'',district:S.tab==='board'?S.district:'',status:admin?S.status:''});
  try{
    const [live,list]=await Promise.all([api(admin?'admin/overview':'active'),api(endpoint)]);if(seq!==S.seq)return;
    const err=$('#page-error');if(err){err.hidden=true;err.textContent='';}
    if(admin)renderStats(live);else{S.active=live.ride;renderCurrent();}
    if(append)S.extended=true;else if(!automatic)S.extended=false;
    S.items=append?[...S.items,...list.items.filter(x=>!S.items.some(y=>y.id===x.id))]:list.items;S.next=list.next||null;
    const l=$('#list');if(!l)return;
    if(table){updatePanel(l,`<div class="admin-list">${adminRows(list.items)}</div>${list.total>25?`<div class="row-actions">${btn('admin-prev',t('Previous','上一页'),'plain tiny',S.page<=1?'disabled':'')}<span class="sub">${S.page} / ${Math.ceil(list.total/25)}</span>${btn('admin-next',t('Next','下一页'),'plain tiny',S.page*25>=list.total?'disabled':'')}</div>`:''}`);return;}
    updatePanel(l,`<div class="ride-list">${S.items.length?S.items.map(r=>rideCard(r,S.tab==='board')).join(''):empty('list',S.tab==='board'?t('No open requests','暂无待接订单'):t('No rides here yet','暂无行程'),S.tab==='board'?t('New requests appear automatically.','新的乘车需求会自动显示。'):t('Ride records will appear here.','行程记录会在这里显示。'))}${S.next?btn('more',t('Load more rides','加载更多行程'),'secondary more'):''}</div>`);
  }catch(e){if(seq===S.seq)errorAt(null,e);}
}
const eventNames={request:['Request posted','已发布'],claim:['Driver claimed ride','司机接单'],release:['Released to all drivers','已重新开放给所有司机'],arrive:['Driver arrived','司机已到'],start:['Trip started','行程开始'],complete:['Trip completed','行程完成'],cancel:['Cancelled','已取消'],no_show:['No-show recorded','已记录未到场']};
async function openTrip(id){
  const r=await api('rides/'+id);
  modal(t('Trip details','行程详情'),`<div class="between">${refLabel(r)}${stateTag(r.status)}</div>${locations(r)}${contact(r)}${S.user.role==='admin'&&r.passenger?`<p class="sub">${t('Passenger','乘客')} · ${esc(r.passenger.name)}</p>`:''}${actions(r)}
   ${r.events?.length?`<hr class="line"><h3>${t('Trip timeline','行程记录')}</h3><ol class="timeline">${r.events.map(e=>`<li><span>${esc(clock(e.at))} · ${t(...eventNames[e.action])}${e.note?`<br>${esc(e.note)}`:''}</span></li>`).join('')}</ol>`:''}
   ${r.feedback?`<p class="info">${t('Passenger rating','乘客评分')} · ${r.feedback.stars}/5 ${esc(r.feedback.comment)}</p>`:''}`,{kind:'trip',ride:r});
}
async function doAction(id,op,version,note=''){
  try{await api(`rides/${id}/action`,{action:op,version,note});closeModal();await refreshDesk();notify(op==='claim'?t('Ride assigned to you.','接单成功。'):t('Ride updated.','行程已更新。'));}
  catch(e){
    if(e.status===409||e.status===404){closeModal();await refreshDesk();errorAt(null,e);return;}
    throw e;
  }
}
async function rideAction(el){
  const id=Number(el.dataset.id),op=el.dataset.op,version=Number(el.dataset.v);
  if(op==='feedback'){
    const r=await api('rides/'+id);
    modal(t('Rate this ride','评价行程'),`<form class="form" id="feedback-form"><label class="field">${t('Rating','评分')}<select required name="stars">${listOptions(['1','2','3','4','5'],String(r.feedback?.stars||''),t('Select a rating out of 5','选择 1 至 5 分'))}</select></label><label class="field">${t('Comment (optional)','留言（选填）')}<textarea maxlength="350" name="comment">${esc(r.feedback?.comment||'')}</textarea></label>${submit(t('Save feedback','保存评价'))}</form>`,{kind:'feedback',id});return;
  }
  if(['cancel','release','no_show'].includes(op)){
    const noteRequired=op==='no_show'||S.user.role==='admin';
    modal(t(...tokens[op]),`<form class="form" id="transition-form"><p>${op==='release'?t('Another driver can take this request after you release it. You can claim a different request.','释放后这笔订单将交给其他司机接取，你可以接其他订单。'):t('This will update the shared trip record.','此操作会更新乘客和司机看到的同一笔行程。')}</p><label class="field">${noteRequired?t('Reason','原因'):t('Reason (optional)','原因（选填）')}<textarea name="note" maxlength="240" ${noteRequired?'required':''}></textarea></label>${submit(t(...tokens[op]))}</form>`,{kind:'transition',id,version,op});return;
  }
  await doAction(id,op,version);
}
