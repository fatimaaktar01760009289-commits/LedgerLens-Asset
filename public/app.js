(()=>{'use strict';
const $=id=>document.getElementById(id);
const state={invoices:[],transactions:[],customers:[],payments:[],user:null,workspace:null,role:null,memberships:[],teamMembers:[],teamInvites:[],inviteToken:null,inviteInfo:null,pendingInviteOrganizationId:null};
const today=()=>new Date().toISOString().slice(0,10);
const money=(n,currency=state.workspace?.baseCurrency||'USD')=>{
 const value=Number(n)||0;
 try{return new Intl.NumberFormat(undefined,{style:'currency',currency}).format(value)}
 catch{return currency+' '+value.toFixed(2)}
};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paid=i=>(i.payments||[]).filter(p=>!p.reversedAt).reduce((sum,p)=>sum+Number(p.amount),0);
const balance=i=>Math.max(0,Number(i.total)-paid(i));
const status=i=>i.status==='VOID'?'Void':balance(i)<=.005?'Paid':paid(i)>.005?'Partial':i.dueDate&&new Date(i.dueDate)<new Date(today())?'Overdue':i.status==='DRAFT'?'Draft':'Unpaid';
async function api(path,options={}){
 const headers={...(options.body?{'Content-Type':'application/json'}:{}),...(options.headers||{})};
 const res=await fetch(path,{...options,headers,credentials:'same-origin'});
 if(res.status===204)return null;
 const type=res.headers.get('content-type')||'';
 const data=type.includes('application/json')?await res.json():await res.text();
 if(!res.ok)throw new Error(data?.error||data||('Request failed ('+res.status+')'));
 return data;
}
function authMessage(message,kind=''){const el=$('authMessage');el.textContent=message;el.className='auth-message '+kind}
function authMode(mode){$('loginForm').hidden=mode!=='login';$('registerForm').hidden=mode!=='register';$('showLogin').classList.toggle('active',mode==='login');$('showRegister').classList.toggle('active',mode==='register');authMessage(mode==='login'?'Sign in to your workspace.':'Create an owner account and a new workspace.')}
$('showLogin').onclick=()=>authMode('login');$('showRegister').onclick=()=>authMode('register');
async function prepareInvite(token){
 state.inviteToken=token;
 try{
  const info=await api('/api/invites/'+encodeURIComponent(token));
  state.inviteInfo=info;
  $('authGate').hidden=false;$('appContent').hidden=true;$('workspace').hidden=true;$('accountBar').hidden=true;
  authMode('register');
  $('showLogin').hidden=true;$('showRegister').hidden=true;
  $('registerNameField').hidden=info.existingUser;
  $('registerName').required=!info.existingUser;
  $('registerName').value=info.existingName||'';
  $('registerEmail').value=info.email;$('registerEmail').readOnly=true;
  $('registerOrgField').hidden=true;$('registerOrg').required=false;
  $('registerPasswordLabel').textContent=info.existingUser?'Existing account password':'Create a password (12+ characters)';
  $('registerForm').querySelector('button[type=submit]').textContent='Accept workspace invitation';
  authMessage('Invited to '+info.organizationName+' as '+info.role+'. Link expires '+new Date(info.expiresAt).toLocaleString()+'.');
 }catch(error){
  showSignedOut(error.message||'This invitation is invalid or has expired.');
  authMessage(error.message||'This invitation is invalid or has expired.','error');
 }
}
function showWorkspace(){
 $('authGate').hidden=true;$('appContent').hidden=false;$('workspace').hidden=false;$('accountBar').hidden=false;
 $('accountName').textContent=state.user.name+' · '+state.role;
 $('workspaceSwitch').innerHTML=state.memberships.map(m=>'<option value="'+esc(m.id)+'">'+esc(m.name)+'</option>').join('');
 $('workspaceSwitch').value=state.workspace.id;
 $('businessName').value=state.workspace.name;$('currency').value=state.workspace.baseCurrency||'USD';
 $('sceneConnection').textContent='CONNECTED';$('sceneConnection').style.color='#65dfc1';
}
function showSignedOut(message){
 $('authGate').hidden=false;$('appContent').hidden=true;$('workspace').hidden=true;$('accountBar').hidden=true;
 $('sceneConnection').textContent='SIGN IN REQUIRED';$('sceneConnection').style.color='#ffcc86';
 ['sceneInvoiceCount','sceneReceived','sceneOutstanding'].forEach(id=>$(id).textContent='—');
 if(message)authMessage(message);
}
async function loadWorkspace(){
 const me=await api('/api/me');state.user=me.user;state.workspace=me.workspace;state.role=me.role;
 const values=await Promise.all([api('/api/invoices'),api('/api/transactions'),api('/api/customers'),api('/api/memberships')]);
 state.invoices=values[0];state.transactions=values[1];state.customers=values[2];state.memberships=values[3];
 state.payments=state.invoices.flatMap(i=>(i.payments||[]).map(p=>({...p,invoiceId:i.id})));
 try{state.teamMembers=await api('/api/org/members')}catch{state.teamMembers=[]}
 try{state.teamInvites=await api('/api/org/invites')}catch{state.teamInvites=[]}
 showWorkspace();render();
 try{renderAudit(await api('/api/audit'))}catch{$('auditRecords').innerHTML='<div class="empty">Audit trail is restricted to workspace owners and administrators.</div>'}
}
function renderAudit(rows){
 $('auditRecords').innerHTML=rows.length?'<table><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Record</th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+esc(new Date(x.createdAt).toLocaleString())+'</td><td>'+esc(x.actor?.name||'System')+'</td><td>'+esc(x.action)+'</td><td>'+esc(x.entityType)+' '+esc(x.entityId||'')+'</td></tr>').join('')+'</tbody></table>':'<div class="empty">No audit events recorded yet.</div>';
}
async function refresh(){await loadWorkspace()}
$('loginForm').onsubmit=async e=>{
 e.preventDefault();const b=$('loginForm').querySelector('button[type=submit]');b.disabled=true;authMessage('Signing in…');
 try{
  const loginPayload={email:$('loginEmail').value.trim(),password:$('loginPassword').value};
  if(state.pendingInviteOrganizationId)loginPayload.organizationId=state.pendingInviteOrganizationId;
  await api('/api/auth/login',{method:'POST',body:JSON.stringify(loginPayload)});
  state.pendingInviteOrganizationId=null;
  await loadWorkspace()
 }
 catch(err){authMessage(err.message,'error')}finally{b.disabled=false}
};
$('registerForm').onsubmit=async e=>{
 e.preventDefault();const b=$('registerForm').querySelector('button[type=submit]');b.disabled=true;
 try{
  if(state.inviteToken){
   authMessage('Accepting secure workspace invitation…');
   const accepted=await api('/api/invites/accept',{method:'POST',body:JSON.stringify({token:state.inviteToken,name:$('registerName').value.trim()||undefined,password:$('registerPassword').value})});
   state.inviteToken=null;state.inviteInfo=null;state.pendingInviteOrganizationId=accepted.authenticated?null:accepted.workspace.id;history.replaceState({},'',window.location.pathname);
   $('showLogin').hidden=false;$('showRegister').hidden=false;
   if(accepted.authenticated){
    await loadWorkspace();
   }else{
    authMode('login');
    $('loginEmail').value=accepted.user.email;
    $('loginPassword').value='';
    authMessage('Invitation accepted for '+accepted.user.email+'. Sign in with the password you just created to enter '+accepted.workspace.name+'.');
    $('loginPassword').focus();
   }
  }else{
   authMessage('Creating secure workspace…');
   await api('/api/auth/register',{method:'POST',body:JSON.stringify({name:$('registerName').value.trim(),email:$('registerEmail').value.trim(),organizationName:$('registerOrg').value.trim(),password:$('registerPassword').value})});
   await loadWorkspace();
  }
 }catch(err){authMessage(err.message,'error')}finally{b.disabled=false}
};
$('passwordChangeForm').onsubmit=async e=>{
 e.preventDefault();
 const currentPassword=$('currentPassword').value;
 const newPassword=$('newPassword').value;
 const confirmPassword=$('confirmNewPassword').value;
 const message=$('passwordChangeMessage');
 const button=$('changePassword');
 if(newPassword!==confirmPassword){message.textContent='New passwords do not match.';return}
 if(newPassword.length<12){message.textContent='Use at least 12 characters.';return}
 button.disabled=true;message.textContent='Updating password and revoking other sessions…';
 try{
  await api('/api/auth/change-password',{method:'POST',body:JSON.stringify({currentPassword,newPassword})});
  $('passwordChangeForm').reset();
  message.textContent='Password updated. Other active sessions have been signed out.';
  message.style.color='var(--success,#16845b)';
 }catch(error){
  message.textContent=error.message;message.style.color='var(--danger,#b13e3e)';
 }finally{button.disabled=false}
};
async function logout(){try{await api('/api/auth/logout',{method:'POST'})}catch{}state.invoices=[];state.transactions=[];state.customers=[];state.payments=[];state.user=null;state.workspace=null;state.inviteToken=null;state.inviteInfo=null;$('showLogin').hidden=false;$('showRegister').hidden=false;$('registerNameField').hidden=false;$('registerName').required=true;$('registerEmail').readOnly=false;$('registerOrgField').hidden=false;$('registerOrg').required=true;showSignedOut('You have signed out.')}
$('signOut').onclick=logout;$('clearData').onclick=logout;
$('workspaceSwitch').onchange=async()=>{try{await api('/api/org/switch',{method:'POST',body:JSON.stringify({organizationId:$('workspaceSwitch').value})});await loadWorkspace()}catch(e){alert(e.message)}};
function go(tab){document.querySelectorAll('.section').forEach(x=>x.classList.toggle('active',x.id===tab));document.querySelectorAll('.nav button').forEach(x=>x.classList.toggle('active',x.dataset.tab===tab));render()}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>go(b.dataset.tab));
function renderLineItemInputs(items){
 const list=items?.length?items:[{description:'Services',quantity:1,unitPrice:0}];
 $('lineItemsInput').innerHTML='<div class="line-item-head"><span>Description</span><span>Qty</span><span>Unit price</span><span></span></div>'+list.map(item=>'<div class="line-item-row"><input data-li-description maxlength="250" placeholder="Service or product" required value="'+esc(item.description||'')+'"><input data-li-quantity type="number" min=".001" step=".001" required value="'+esc(item.quantity??1)+'" aria-label="Quantity"><input data-li-price type="number" min=".01" step=".01" required value="'+esc(item.unitPrice??0)+'" aria-label="Unit price"><button type="button" data-remove-line aria-label="Remove line item">×</button></div>').join('');
 recalculateInvoiceTotal();
}
function collectInvoiceLines(){
 return [...$('lineItemsInput').querySelectorAll('.line-item-row')].map(row=>({
  description:row.querySelector('[data-li-description]').value.trim(),
  quantity:Number(row.querySelector('[data-li-quantity]').value),
  unitPrice:Number(row.querySelector('[data-li-price]').value)
 }));
}
function recalculateInvoiceTotal(){
 const rows=[...$('lineItemsInput').querySelectorAll('.line-item-row')];
 const total=rows.reduce((sum,row)=>{
  const qty=Number(row.querySelector('[data-li-quantity]').value)||0,price=Number(row.querySelector('[data-li-price]').value)||0;
  return sum+Math.round(qty*price*100)/100;
 },0);
 $('total').value=total.toFixed(2);
}
$('lineItemsInput').addEventListener('input',recalculateInvoiceTotal);
$('lineItemsInput').addEventListener('click',e=>{
 const button=e.target.closest('[data-remove-line]');if(!button)return;
 if($('lineItemsInput').querySelectorAll('.line-item-row').length<=1){alert('An invoice needs at least one line item.');return;}
 button.closest('.line-item-row').remove();recalculateInvoiceTotal();
});
$('addLineItem').onclick=()=>{
 const items=collectInvoiceLines();items.push({description:'',quantity:1,unitPrice:0});renderLineItemInputs(items);
 const inputs=$('lineItemsInput').querySelectorAll('[data-li-description]');inputs[inputs.length-1].focus();
};
function openModal(inv){
 $('invoiceForm').reset();$('editId').value=inv?.id||'';$('modalTitle').textContent=inv?'Edit invoice':'New invoice';
 $('invNo').value=inv?.number||'';$('customer').value=inv?.customer?.name||'';
 $('issueDate').value=inv?.issueDate?new Date(inv.issueDate).toISOString().slice(0,10):today();
 $('dueDate').value=inv?.dueDate?new Date(inv.dueDate).toISOString().slice(0,10):today();
 $('notes').value=inv?.notes||'';
 renderLineItemInputs(inv?.lineItems?.length?inv.lineItems:[{description:inv?.notes||'Services',quantity:1,unitPrice:inv?Number(inv.total):0}]);
 $('invoiceModal').classList.add('show');
}
function closeModal(){$('invoiceModal').classList.remove('show')}
$('cancelModal').onclick=closeModal;$('newTop').onclick=$('newQuick').onclick=$('newInvoice').onclick=()=>openModal();
async function ensureCustomer(name){
 let customer=state.customers.find(x=>x.name.trim().toLowerCase()===name.trim().toLowerCase());
 if(!customer)customer=await api('/api/customers',{method:'POST',body:JSON.stringify({name:name.trim()})});
 if(!state.customers.some(x=>x.id===customer.id))state.customers.push(customer);
 return customer;
}
$('invoiceForm').onsubmit=async e=>{
 e.preventDefault();const b=$('invoiceForm').querySelector('button[type=submit]');b.disabled=true;
 try{
  const id=$('editId').value,customer=await ensureCustomer($('customer').value);
  const lineItems=collectInvoiceLines();const item={number:$('invNo').value.trim(),customerId:customer.id,issueDate:$('issueDate').value,dueDate:$('dueDate').value||null,total:Math.round(Number($('total').value)*100)/100,lineItems,currency:state.workspace.baseCurrency||'USD',notes:$('notes').value.trim(),status:id?undefined:'SENT'};
  if(!item.number||!Number.isFinite(item.total)||item.total<=0)throw new Error('Enter a valid invoice number and positive amount.');
  if(id)await api('/api/invoices/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify(item)});
  else await api('/api/invoices',{method:'POST',body:JSON.stringify(item)});
  closeModal();await refresh();
 }catch(err){alert(err.message)}finally{b.disabled=false}
};
function invoiceRows(list){
 if(!list.length)return'<div class="empty">No invoices in this workspace yet. Create an invoice to begin.</div>';
 return'<table><thead><tr><th>Invoice</th><th>Customer</th><th>Due date</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th><th>Actions</th></tr></thead><tbody>'+list.map(i=>{
 const st=status(i),due=i.dueDate?new Date(i.dueDate).toISOString().slice(0,10):'—';
 const names=(i.lineItems||[]).map(x=>x.description).filter(Boolean);
 const detail=names.slice(0,2).join(' · ')+(names.length>2?' +'+(names.length-2)+' more':'');
 const voidAction=st==='Void'||paid(i)>.005?'':'<button class="danger" data-void="'+esc(i.id)+'">Void</button>';
 const editAction=st==='Void'?'':'<button class="secondary" data-edit="'+esc(i.id)+'">Edit</button>';
 const paymentHistory=(i.payments||[]).length?'<details class="payment-history"><summary>'+i.payments.length+' payment record(s) · active '+money(paid(i),i.currency)+'</summary>'+(i.payments||[]).map(p=>'<div class="payment-history-row"><span>'+esc(new Date(p.paidAt).toLocaleDateString())+' · '+money(p.amount,i.currency)+' · '+(p.transaction?'Bank: '+esc(p.transaction.externalRef||p.transaction.description):'Manual entry')+(p.reversedAt?' · <b>REVERSED</b> · '+esc(p.reversalReason||'No reason supplied'):'')+'</span>'+(!p.reversedAt&&(state.role==='OWNER'||state.role==='ADMIN')?'<button class="danger" data-reverse-payment="'+esc(p.id)+'">Reverse</button>':'')+'</div>').join('')+'</details>':'';
 return'<tr><td><strong>'+esc(i.number)+'</strong>'+(detail?'<small class="muted" style="display:block;max-width:180px;white-space:normal">'+esc(detail)+'</small>':'')+paymentHistory+'</td><td>'+esc(i.customer?.name||'—')+'</td><td>'+esc(due)+'</td><td>'+money(i.total,i.currency)+'</td><td>'+money(paid(i),i.currency)+'</td><td>'+money(balance(i),i.currency)+'</td><td><span class="pill '+esc(st)+'">'+esc(st)+'</span></td><td><div class="actions"><button class="secondary" data-print="'+esc(i.id)+'">Print / PDF</button><button class="secondary" data-edit="'+esc(i.id)+'">Edit</button><button class="secondary" data-pay="'+esc(i.id)+'" '+(st==='Void'?'disabled':'')+'>Add payment</button>'+voidAction+'<button class="danger" data-del="'+esc(i.id)+'">Delete</button></div></td></tr>';
 }).join('')+'</tbody></table>';
}
function renderCustomers(){
 $('customerTable').innerHTML=state.customers.length?'<table><thead><tr><th>Customer</th><th>Email</th><th>Phone</th><th>Invoices</th><th>Actions</th></tr></thead><tbody>'+state.customers.map(c=>{
  const count=state.invoices.filter(i=>i.customerId===c.id).length;
  return'<tr><td><strong>'+esc(c.name)+'</strong>'+(c.notes?'<small class="muted" style="display:block">'+esc(c.notes)+'</small>':'')+'</td><td>'+esc(c.email||'—')+'</td><td>'+esc(c.phone||'—')+'</td><td>'+count+'</td><td><div class="actions"><button class="secondary" data-customer-edit="'+esc(c.id)+'">Edit</button><button class="danger" data-customer-delete="'+esc(c.id)+'" '+(count?'disabled':'')+'>Delete</button></div></td></tr>';
 }).join('')+'</tbody></table>':'<div class="empty">No customers yet. Add one here or create one while drafting an invoice.</div>';
}
function openCustomerModal(customer){
 $('customerForm').reset();$('customerEditId').value=customer?.id||'';
 $('customerModalTitle').textContent=customer?'Edit customer':'Add customer';
 $('customerName').value=customer?.name||'';$('customerEmail').value=customer?.email||'';
 $('customerPhone').value=customer?.phone||'';$('customerNotes').value=customer?.notes||'';
 $('customerModal').classList.add('show');
}
function closeCustomerModal(){$('customerModal').classList.remove('show')}
$('newCustomer').onclick=()=>openCustomerModal();
$('cancelCustomer').onclick=closeCustomerModal;
$('customerForm').onsubmit=async e=>{
 e.preventDefault();const button=$('customerForm').querySelector('button[type=submit]');button.disabled=true;
 const id=$('customerEditId').value;
 const data={name:$('customerName').value.trim(),email:$('customerEmail').value.trim()||null,phone:$('customerPhone').value.trim()||null,notes:$('customerNotes').value.trim()||null};
 try{
  if(id)await api('/api/customers/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify(data)});
  else await api('/api/customers',{method:'POST',body:JSON.stringify(data)});
  closeCustomerModal();await refresh();go('customers');
 }catch(error){alert(error.message)}finally{button.disabled=false}
};
function renderTeamMembers(){
 const canManage=state.role==='OWNER'||state.role==='ADMIN';
 $('memberAddTools').hidden=!canManage;
 if(!canManage){$('memberList').innerHTML='<div class="empty">Ask a workspace owner or administrator to manage access.</div>';$('inviteList').innerHTML='';return}
 $('memberRole').querySelector('option[value="ADMIN"]').disabled=state.role!=='OWNER';
 $('memberList').innerHTML=state.teamMembers.length?'<table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody>'+state.teamMembers.map(m=>'<tr><td>'+esc(m.name)+'</td><td>'+esc(m.email)+'</td><td>'+esc(m.role)+'</td><td>'+(m.disabled?'Disabled':'Active')+'</td><td>'+(state.role==='OWNER'&&m.role!=='OWNER'?'<button class="danger" data-remove-member="'+esc(m.userId)+'">Remove</button>':'')+'</td></tr>').join('')+'</tbody></table>':'<div class="empty">No members found.</div>';
 $('inviteList').innerHTML=state.teamInvites.length?'<h3>Pending invitations</h3><table><thead><tr><th>Email</th><th>Role</th><th>Expires</th><th></th></tr></thead><tbody>'+state.teamInvites.map(inv=>'<tr><td>'+esc(inv.email)+'</td><td>'+esc(inv.role)+'</td><td>'+esc(new Date(inv.expiresAt).toLocaleDateString())+'</td><td><button class="danger" data-revoke-invite="'+esc(inv.id)+'">Revoke</button></td></tr>').join('')+'</tbody></table>':'<div class="muted" style="margin-top:10px">No pending invitations.</div>';
}
$('addMember').onclick=async()=>{
 const email=$('memberEmail').value.trim(),memberRole=$('memberRole').value;
 if(!email)return alert('Enter the recipient email address.');
 try{
  const result=await api('/api/org/invites',{method:'POST',body:JSON.stringify({email,role:memberRole})});
  $('inviteResult').hidden=false;$('inviteUrl').href=result.inviteUrl;$('inviteUrl').textContent=result.inviteUrl;
  $('memberEmail').value='';
  await refresh();
 }catch(error){alert(error.message)}
};
$('copyInviteLink').onclick=async()=>{
 try{await navigator.clipboard.writeText($('inviteUrl').href);$('copyInviteLink').textContent='Copied';setTimeout(()=>$('copyInviteLink').textContent='Copy invitation link',1600)}
 catch{alert('Copy is unavailable in this browser. Select and copy the invitation URL above.')}
};
function txRows(){
 if(!state.transactions.length)return'<div class="empty">No bank transactions imported yet. Add one manually or import a bank statement CSV.</div>';
 return'<table><thead><tr><th>Date</th><th>Description</th><th>Reference</th><th>Amount</th><th>Allocated</th><th>Remaining</th><th>Match status</th><th>Actions</th></tr></thead><tbody>'+state.transactions.map(t=>{
  const allocated=(t.payments||[]).filter(p=>!p.reversedAt).reduce((sum,p)=>sum+Number(p.amount),0);
  const remaining=Math.max(0,Number(t.amount)-allocated);
  const hasHistory=(t.payments||[]).length>0,ignored=t.status==='IGNORED';
  const details=hasHistory?'<small class="muted" style="display:block">'+(t.payments||[]).filter(p=>!p.reversedAt).length+' active allocation(s), '+(t.payments||[]).filter(p=>p.reversedAt).length+' reversed</small>':'';
  const controls=hasHistory
    ?'<button class="secondary" data-tx-edit="'+esc(t.id)+'" disabled>Locked</button>'
    :'<button class="secondary" data-tx-edit="'+esc(t.id)+'">Edit</button>'+
      (ignored?'<button class="secondary" data-tx-unignore="'+esc(t.id)+'">Restore</button>':'<button class="secondary" data-tx-ignore="'+esc(t.id)+'">Ignore</button>')+
      '<button class="danger" data-tx-delete="'+esc(t.id)+'">Delete</button>';
  return'<tr><td>'+esc(new Date(t.date).toISOString().slice(0,10))+'</td><td>'+esc(t.description)+details+'</td><td>'+esc(t.externalRef||'—')+'</td><td>'+money(t.amount,t.currency)+'</td><td>'+money(allocated,t.currency)+'</td><td>'+money(remaining,t.currency)+'</td><td><span class="pill '+(ignored?'Draft':'Unpaid')+'">'+esc(t.status||'UNMATCHED')+'</span></td><td><div class="actions">'+controls+'</div></td></tr>';
 }).join('')+'</tbody></table>';
}
function openTransactionModal(transaction){
 $('transactionForm').reset();
 $('transactionEditId').value=transaction?.id||'';
 $('transactionModalTitle').textContent=transaction?'Edit bank transaction':'Add bank transaction';
 $('transactionDate').value=transaction?.date?new Date(transaction.date).toISOString().slice(0,10):today();
 $('transactionDescription').value=transaction?.description||'';
 $('transactionReference').value=transaction?.externalRef||'';
 $('transactionAmount').value=transaction?.amount??'';
 $('transactionCurrency').value=transaction?.currency||state.workspace?.baseCurrency||'USD';
 $('transactionModal').classList.add('show');
}
function closeTransactionModal(){$('transactionModal').classList.remove('show')}
$('newTransaction').onclick=()=>openTransactionModal();
$('cancelTransaction').onclick=closeTransactionModal;
$('transactionForm').onsubmit=async e=>{
 e.preventDefault();
 const button=$('transactionForm').querySelector('button[type=submit]');button.disabled=true;
 const id=$('transactionEditId').value;
 const payload={
  date:$('transactionDate').value,
  description:$('transactionDescription').value.trim(),
  externalRef:$('transactionReference').value.trim()||null,
  amount:Number($('transactionAmount').value),
  currency:$('transactionCurrency').value
 };
 try{
  if(id)await api('/api/transactions/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify(payload)});
  else await api('/api/transactions',{method:'POST',body:JSON.stringify(payload)});
  closeTransactionModal();await refresh();go('transactions');
 }catch(error){alert(error.message)}finally{button.disabled=false}
};
function printInvoice(id){
 const i=state.invoices.find(x=>x.id===id);if(!i)return;
 const w=window.open('about:blank','_blank','width=900,height=720');if(!w){alert('Allow pop-ups to print this invoice.');return;}
 const currency=i.currency||state.workspace?.baseCurrency||'USD',fmt=n=>money(n,currency);
 const lines=(i.lineItems||[]).map(line=>'<tr><td>'+esc(line.description)+'</td><td class="num">'+esc(line.quantity)+'</td><td class="num">'+fmt(line.unitPrice)+'</td><td class="num">'+fmt(line.lineTotal)+'</td></tr>').join('');
 const issued=i.issueDate?new Date(i.issueDate).toLocaleDateString():'—',due=i.dueDate?new Date(i.dueDate).toLocaleDateString():'—';
 const paidValue=paid(i),remaining=balance(i);
 const page='<!doctype html><html><head><meta charset="utf-8"><title>Invoice '+esc(i.number)+'</title><style>*{box-sizing:border-box}body{margin:0;padding:48px;color:#182235;font:14px/1.55 Arial,sans-serif}.head{display:flex;justify-content:space-between;gap:30px;border-bottom:2px solid #1b2d50;padding-bottom:22px}.brand{font-size:23px;font-weight:800;letter-spacing:-.8px}.muted{color:#68758a}.label{font-size:10px;letter-spacing:1.3px;text-transform:uppercase;color:#73809a;font-weight:bold}.meta{display:grid;grid-template-columns:repeat(2,1fr);gap:14px;margin:25px 0}.box{padding:13px;background:#f5f7fb;border-radius:8px}.box strong{display:block;margin-top:4px}h1{font-size:34px;letter-spacing:-1px;margin:26px 0 12px}table{width:100%;border-collapse:collapse;margin-top:20px}th,td{padding:12px 9px;border-bottom:1px solid #e1e6ef;text-align:left}th{font-size:10px;letter-spacing:1px;text-transform:uppercase;color:#68758a;background:#f6f8fb}.num{text-align:right}.totals{width:min(360px,100%);margin:20px 0 0 auto}.totals div{display:flex;justify-content:space-between;padding:6px 0}.grand{border-top:2px solid #1b2d50;margin-top:8px;padding-top:12px!important;font-weight:800;font-size:18px}.notes{margin-top:34px;padding-top:15px;border-top:1px solid #e1e6ef}.foot{margin-top:55px;color:#79869b;font-size:11px}@media print{body{padding:0}.no-print{display:none!important}}@page{margin:16mm}</style></head><body><div class="head"><div><div class="brand">LedgerLens</div><div class="muted">'+esc(state.workspace?.name||'Business workspace')+'</div></div><div style="text-align:right"><div class="label">Invoice</div><h1 style="margin:2px 0">'+esc(i.number)+'</h1><div>'+esc(i.status)+'</div></div></div><div class="meta"><div class="box"><div class="label">Bill to</div><strong>'+esc(i.customer?.name||'Customer')+'</strong></div><div class="box"><div class="label">Invoice dates</div><div>Issued: '+esc(issued)+'</div><div>Due: '+esc(due)+'</div></div></div><table><thead><tr><th>Description</th><th class="num">Qty</th><th class="num">Unit price</th><th class="num">Line total</th></tr></thead><tbody>'+lines+'</tbody></table><div class="totals"><div><span>Invoice total</span><span>'+fmt(i.total)+'</span></div><div><span>Paid</span><span>'+fmt(paidValue)+'</span></div><div class="grand"><span>Balance due</span><span>'+fmt(remaining)+'</span></div></div>'+(i.notes?'<div class="notes"><div class="label">Notes</div><p>'+esc(i.notes)+'</p></div>':'')+'<div class="foot">Generated from LedgerLens. Verify business identity, tax treatment and statutory invoice requirements before issuing externally.</div><p class="no-print">Choose Print in the browser and select “Save as PDF” to export this invoice.</p></body></html>';
 w.document.open();w.document.write(page);w.document.close();w.focus();setTimeout(()=>w.print(),350);
}
function bindTables(){
 document.querySelectorAll('[data-tx-edit]').forEach(b=>{
  if(!b.disabled)b.onclick=()=>openTransactionModal(state.transactions.find(t=>t.id===b.dataset.txEdit));
 });
 document.querySelectorAll('[data-tx-ignore]').forEach(b=>b.onclick=async()=>{
  if(!confirm('Ignore this bank transaction? It will no longer appear in reconciliation suggestions.'))return;
  try{await api('/api/transactions/'+encodeURIComponent(b.dataset.txIgnore)+'/ignore',{method:'POST',body:JSON.stringify({})});await refresh()}catch(error){alert(error.message)}
 });
 document.querySelectorAll('[data-tx-unignore]').forEach(b=>b.onclick=async()=>{
  try{await api('/api/transactions/'+encodeURIComponent(b.dataset.txUnignore)+'/unignore',{method:'POST',body:JSON.stringify({})});await refresh()}catch(error){alert(error.message)}
 });
 document.querySelectorAll('[data-tx-delete]').forEach(b=>b.onclick=async()=>{
  if(!confirm('Delete this unallocated transaction? Transactions with payment history remain locked for audit.'))return;
  try{await api('/api/transactions/'+encodeURIComponent(b.dataset.txDelete),{method:'DELETE'});await refresh()}catch(error){alert(error.message)}
 });
 document.querySelectorAll('[data-print]').forEach(b=>b.onclick=()=>printInvoice(b.dataset.print));
 document.querySelectorAll('[data-customer-edit]').forEach(b=>b.onclick=()=>openCustomerModal(state.customers.find(c=>c.id===b.dataset.customerEdit)));
 document.querySelectorAll('[data-customer-delete]').forEach(b=>b.onclick=async()=>{if(!confirm('Delete this customer? Linked invoices prevent deletion.'))return;try{await api('/api/customers/'+encodeURIComponent(b.dataset.customerDelete),{method:'DELETE'});await refresh()}catch(e){alert(e.message)}});
 document.querySelectorAll('[data-revoke-invite]').forEach(b=>b.onclick=async()=>{if(!confirm('Revoke this invitation link? Anyone holding it will no longer be able to join.'))return;try{await api('/api/org/invites/'+encodeURIComponent(b.dataset.revokeInvite),{method:'DELETE'});await refresh()}catch(error){alert(error.message)}});
 document.querySelectorAll('[data-remove-member]').forEach(b=>b.onclick=async()=>{if(!confirm('Remove this member from the current workspace? Their account and other workspaces remain unchanged.'))return;try{await api('/api/org/members/'+encodeURIComponent(b.dataset.removeMember),{method:'DELETE'});await refresh()}catch(e){alert(e.message)}});
 document.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>openModal(state.invoices.find(i=>i.id===b.dataset.edit)));
 document.querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{if(!confirm('Delete this invoice? Invoices with recorded payments cannot be deleted.'))return;try{await api('/api/invoices/'+encodeURIComponent(b.dataset.del),{method:'DELETE'});await refresh()}catch(e){alert(e.message)}});
 document.querySelectorAll('[data-void]').forEach(b=>b.onclick=async()=>{
  if(!confirm('Void this invoice? Its payment history will remain in the audit record and it will no longer accept payments.'))return;
  try{await api('/api/invoices/'+encodeURIComponent(b.dataset.void),{method:'PATCH',body:JSON.stringify({status:'VOID'})});await refresh()}catch(e){alert(e.message)}
 });
 document.querySelectorAll('[data-reverse-payment]').forEach(b=>b.onclick=async()=>{
  const reason=prompt('Reason for reversing this payment (at least 10 characters). This action is recorded in the audit trail.');
  if(reason===null)return;
  if(reason.trim().length<10)return alert('Enter a reason of at least 10 characters.');
  if(!confirm('Reverse this payment allocation? The invoice balance will increase and the bank transaction will become partially matched or unmatched.'))return;
  try{await api('/api/payments/'+encodeURIComponent(b.dataset.reversePayment)+'/reverse',{method:'POST',body:JSON.stringify({reason:reason.trim()})});await refresh()}
  catch(error){alert(error.message)}
 });
 document.querySelectorAll('[data-pay]').forEach(b=>b.onclick=async()=>{
  const invoice=state.invoices.find(i=>i.id===b.dataset.pay);if(!invoice)return;
  const raw=prompt('Payment amount ('+(state.workspace.baseCurrency||'USD')+'). Outstanding: '+money(balance(invoice)));
  if(raw===null)return;const amount=Number(raw);if(!Number.isFinite(amount)||amount<=0)return alert('Enter a positive payment amount.');
  try{await api('/api/invoices/'+encodeURIComponent(invoice.id)+'/payments',{method:'POST',body:JSON.stringify({amount,paidAt:new Date().toISOString()})});await refresh()}catch(e){alert(e.message)}
 });
}
function renderReports(){
 const groups=new Map();
 for(const invoice of state.invoices.filter(item=>item.status!=='VOID')){
  const currency=invoice.currency||state.workspace?.baseCurrency||'USD';
  if(!groups.has(currency))groups.set(currency,{currency,invoiced:0,received:0,outstanding:0,overdue:0,aging:{current:0,days1to30:0,days31to60:0,days61to90:0,over90:0}});
  const group=groups.get(currency),invoicePaid=paid(invoice),due=balance(invoice);
  group.invoiced+=Number(invoice.total);group.received+=invoicePaid;group.outstanding+=due;
  let days=0;
  if(invoice.dueDate){
   const dueDate=new Date(invoice.dueDate);dueDate.setUTCHours(0,0,0,0);
   const now=new Date(today()+'T00:00:00Z');days=Math.floor((now-dueDate)/86400000);
  }
  if(due>.005){
   if(days<=0)group.aging.current+=due;
   else if(days<=30){group.aging.days1to30+=due;group.overdue+=due;}
   else if(days<=60){group.aging.days31to60+=due;group.overdue+=due;}
   else if(days<=90){group.aging.days61to90+=due;group.overdue+=due;}
   else{group.aging.over90+=due;group.overdue+=due;}
  }
 }
 const rows=[...groups.values()].sort((a,b)=>a.currency.localeCompare(b.currency));
 $('currencyReports').innerHTML=rows.length?'<table><thead><tr><th>Currency</th><th>Invoiced</th><th>Received</th><th>Outstanding</th><th>Overdue</th></tr></thead><tbody>'+rows.map(g=>'<tr><td><strong>'+esc(g.currency)+'</strong></td><td>'+money(g.invoiced,g.currency)+'</td><td>'+money(g.received,g.currency)+'</td><td>'+money(g.outstanding,g.currency)+'</td><td>'+money(g.overdue,g.currency)+'</td></tr>').join('')+'</tbody></table>':'<div class="empty">No reportable invoices yet.</div>';
 $('agingReports').innerHTML=rows.some(g=>g.outstanding>0.005)?'<table><thead><tr><th>Currency</th><th>Not overdue</th><th>1–30 days</th><th>31–60 days</th><th>61–90 days</th><th>90+ days</th></tr></thead><tbody>'+rows.filter(g=>g.outstanding>0.005).map(g=>'<tr><td><strong>'+esc(g.currency)+'</strong></td><td>'+money(g.aging.current,g.currency)+'</td><td>'+money(g.aging.days1to30,g.currency)+'</td><td>'+money(g.aging.days31to60,g.currency)+'</td><td>'+money(g.aging.days61to90,g.currency)+'</td><td>'+money(g.aging.over90,g.currency)+'</td></tr>').join('')+'</tbody></table>':'<div class="empty">No outstanding receivables.</div>';
}
function render(){
 const sum=arr=>arr.reduce((a,b)=>a+b,0);
 const groups=new Map();
 state.invoices.filter(i=>i.status!=='VOID').forEach(invoice=>{
  const currency=invoice.currency||state.workspace?.baseCurrency||'USD';
  if(!groups.has(currency))groups.set(currency,{invoiced:0,received:0,outstanding:0});
  const g=groups.get(currency);g.invoiced+=Number(invoice.total);g.received+=paid(invoice);g.outstanding+=balance(invoice);
 });
 const rows=[...groups.entries()];
 const displayMetric=key=>rows.length===0?money(0):rows.length===1?money(rows[0][1][key],rows[0][0]):'Multiple currencies';
 const overdue=state.invoices.filter(i=>i.status!=='VOID'&&balance(i)>.005&&i.dueDate&&new Date(i.dueDate)<new Date(today())).length;
 $('sceneInvoiceCount').textContent=String(state.invoices.length);$('sceneReceived').textContent=displayMetric('received');$('sceneOutstanding').textContent=displayMetric('outstanding');
 $('sInvoiced').textContent=displayMetric('invoiced');$('sReceived').textContent=displayMetric('received');$('sOutstanding').textContent=displayMetric('outstanding');$('sOverdue').textContent=String(overdue);
 $('recent').innerHTML=invoiceRows(state.invoices.slice(0,5));
 const q=($('invoiceSearch')?.value||'').toLowerCase();
 $('invoiceTable').innerHTML=invoiceRows(state.invoices.filter(i=>(i.number+' '+(i.customer?.name||'')).toLowerCase().includes(q)));
 $('transactionTable').innerHTML=txRows();$('outstanding').innerHTML=invoiceRows(state.invoices.filter(i=>balance(i)>.005&&i.status!=='VOID'));
 renderCustomers();renderTeamMembers();renderMatches();renderReports();bindTables();
}
function norm(s){return String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'')}
function importCSV(kind){$('csvFile').dataset.kind=kind;$('csvFile').click()}
$('importInv').onclick=()=>importCSV('inv');$('importTx').onclick=$('importTxQuick').onclick=()=>importCSV('tx');
$('csvFile').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;
 try{
  const raw=await file.text(),kind=e.target.dataset.kind;
  const endpoint=kind==='tx'?'/api/import/transactions':'/api/import/invoices';
  const result=await api(endpoint,{method:'POST',body:JSON.stringify({csv:raw})});
  await refresh();
  const label=kind==='tx'?'transactions':'invoices';
  alert('Imported '+label+': '+result.created+'\\nDuplicate rows: '+result.duplicates.length+'\\nRejected rows: '+result.rejected.length+
   (result.rejected.length?'\\nFirst rejection: row '+result.rejected[0].row+' — '+result.rejected[0].reason:''));
 }catch(err){alert(err.message||'Could not import CSV.')}finally{e.target.value=''}
};
function suggest(transaction){
 if(Number(transaction.amount)<=0)return[];
 const used=(transaction.payments||[]).filter(p=>!p.reversedAt).reduce((sum,p)=>sum+Number(p.amount),0);
 const available=Math.max(0,Number(transaction.amount)-used);if(!available)return[];
 return state.invoices.map(invoice=>{
  const due=balance(invoice);if(due<=.005||invoice.status==='VOID'||invoice.currency!==transaction.currency)return null;
  const hay=norm(transaction.description+' '+(transaction.externalRef||'')),number=norm(invoice.number),customer=norm(invoice.customer?.name||'');
  const exact=number.length>1&&hay.includes(number),name=customer.length>2&&hay.includes(customer);
  const amountScore=Math.abs(available-due)<.01?3:Math.abs(available-due)<=1?1:0;
  const score=(exact?5:0)+(name?3:0)+amountScore;
  return score?{invoice,score,amount:Math.min(available,due)}:null;
 }).filter(Boolean).sort((a,b)=>b.score-a.score);
}
function renderMatches(){
 const open=state.transactions.filter(t=>t.status!=='IGNORED'&&Number(t.amount)>(t.payments||[]).filter(p=>!p.reversedAt).reduce((sum,p)=>sum+Number(p.amount),0)+.005);
 if(!open.length){$('matches').innerHTML='<div class="empty">No unmatched incoming transactions. Import a bank CSV to begin.</div>';return}
 $('matches').innerHTML=open.map(t=>{
  const choices=suggest(t);
  return'<div style="padding:14px 0;border-bottom:1px solid var(--line)"><strong>'+esc(t.description)+'</strong><div class="muted">'+esc(new Date(t.date).toISOString().slice(0,10))+' · '+money(t.amount)+' · '+esc(t.externalRef||'')+'</div>'+
   (choices.length?choices.slice(0,3).map(x=>'<div class="notice" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap"><span><b>'+esc(x.invoice.number)+'</b> · '+esc(x.invoice.customer?.name||'')+' · suggested '+money(x.amount,x.invoice.currency)+'</span><button data-confirm="'+esc(t.id)+'" data-invoice="'+esc(x.invoice.id)+'" data-amount="'+x.amount+'">Confirm payment</button></div>').join(''):'<p class="muted">No confident match found. Review source records manually.</p>')+'</div>';
 }).join('');
 document.querySelectorAll('[data-confirm]').forEach(button=>button.onclick=async()=>{
  const transaction=state.transactions.find(x=>x.id===button.dataset.confirm),invoice=state.invoices.find(x=>x.id===button.dataset.invoice),amount=Number(button.dataset.amount);
  if(!transaction||!invoice||amount<=0||amount>balance(invoice)+.005)return alert('This match is no longer valid. Refresh and review again.');
  if(!confirm('Confirm '+money(amount,invoice.currency)+' payment for invoice '+invoice.number+'?'))return;
  try{await api('/api/reconcile/'+encodeURIComponent(transaction.id)+'/'+encodeURIComponent(invoice.id),{method:'POST',body:JSON.stringify({amount})});await refresh()}catch(err){alert(err.message)}
 });
}
$('runMatch').onclick=$('runQuick').onclick=()=>{renderMatches();alert('Suggestions refreshed. Every match still requires confirmation.')};
function download(name,blob,type){
 const data=blob instanceof Blob?blob:new Blob([blob],{type:type||'application/octet-stream'});
 const url=URL.createObjectURL(data),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
}
function cell(v){const raw=String(v??''),safe=/^\s*[-+=@]/.test(raw)?"'"+raw:raw;return'"'+safe.replace(/"/g,'""')+'"'}
$('exportInv').onclick=async()=>{
 try{const res=await fetch('/api/export/invoices.csv',{credentials:'same-origin'});if(!res.ok)throw new Error('Invoice export failed.');download('ledgerlens-invoices.csv',await res.blob())}catch(err){alert(err.message)}
};
$('exportTx').onclick=async()=>{
 try{const response=await fetch('/api/export/transactions.csv',{credentials:'same-origin'});if(!response.ok)throw new Error('Transaction export failed.');download('ledgerlens-transactions.csv',await response.blob())}
 catch(error){alert(error.message)}
};
async function backup(){
 try{const data=await api('/api/backup');download('ledgerlens-backup-'+today()+'.json',JSON.stringify(data,null,2),'application/json')}catch(err){alert(err.message)}
}
$('backup').onclick=$('backupTop').onclick=backup;
$('restoreBtn').onclick=()=>$('jsonFile').click();
$('jsonFile').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;
 try{
  const data=JSON.parse(await file.text());if(data.format!=='ledgerlens-backup-v1')throw new Error('Unsupported backup format.');
  if(!confirm('This will replace all records in this workspace. Export a current backup before continuing. Restore now?'))return;
  const result=await api('/api/backup/restore',{method:'POST',body:JSON.stringify(data)});await refresh();
  alert('Restore complete. Invoices: '+result.invoices+', transactions: '+result.transactions+', payments: '+result.payments);
 }catch(err){alert(err.message)}finally{e.target.value=''}
};
$('savePrefs').onclick=async()=>{
 try{state.workspace=await api('/api/org',{method:'PATCH',body:JSON.stringify({name:$('businessName').value.trim(),baseCurrency:$('currency').value})});await refresh();alert('Workspace settings saved.')}
 catch(err){alert(err.message)}
};
$('invoiceSearch').oninput=render;
$('sceneGoInvoices').onclick=()=>{if(!state.user){$('loginEmail').focus();return}go('invoices');openModal()};
$('sceneGoReconcile').onclick=()=>{if(!state.user){$('loginEmail').focus();return}go('reconcile')};
function initWebGL(){
 const canvas=$('scene3d');if(!canvas)return;
 const gl=canvas.getContext('webgl',{alpha:true,antialias:true,powerPreference:'low-power'});if(!gl)return;
 const vertex='attribute vec3 p; attribute float c; uniform float t; uniform float aspect; varying float v; void main(){float cy=cos(t*.28),sy=sin(t*.28),cx=cos(t*.17),sx=sin(t*.17);vec3 q=vec3(p.x*cy-p.z*sy,p.y,p.x*sy+p.z*cy);q=vec3(q.x,q.y*cx-q.z*sx,q.y*sx+q.z*cx);float z=q.z+4.2;gl_Position=vec4((q.x/z)*1.52/aspect,(q.y/z)*1.52,q.z*.12/z,1.0);gl_PointSize=1.4+2.6*c;v=c;}';
 const fragment='precision mediump float; varying float v; void main(){gl_FragColor=vec4(mix(vec3(.27,.42,.98),vec3(.28,.91,.77),v),.42+.48*v);}';
 function makeShader(type,source){const sh=gl.createShader(type);gl.shaderSource(sh,source);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(sh));return sh}
 let program;
 try{program=gl.createProgram();gl.attachShader(program,makeShader(gl.VERTEX_SHADER,vertex));gl.attachShader(program,makeShader(gl.FRAGMENT_SHADER,fragment));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program))}
 catch{return}
 const segments=112,tube=18,R=1.14,r=.075,coords=[],shades=[],pointCoords=[],pointShades=[];
 const verts=[];
 for(let i=0;i<segments;i++)for(let j=0;j<tube;j++){
  const u=i/segments*Math.PI*2,v=j/tube*Math.PI*2;
  const x=(R+r*Math.cos(v))*Math.cos(u),y=(R+r*Math.cos(v))*Math.sin(u),z=r*Math.sin(v);
  const tint=.5+.5*Math.sin(u*2);verts.push([x,y,z,tint]);pointCoords.push(x,y,z);pointShades.push(tint);
 }
 for(let i=0;i<segments;i++)for(let j=0;j<tube;j++){
  const a=verts[i*tube+j],b=verts[i*tube+(j+1)%tube],c=verts[((i+1)%segments)*tube+j];
  coords.push(...a.slice(0,3),...b.slice(0,3),...a.slice(0,3),...c.slice(0,3));
  shades.push(a[3],b[3],a[3],c[3]);
 }
 const pPoint=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,pPoint);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(pointCoords),gl.STATIC_DRAW);
 const cPoint=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,cPoint);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(pointShades),gl.STATIC_DRAW);
 const pb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,pb);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(coords),gl.STATIC_DRAW);
 const cb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,cb);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(shades),gl.STATIC_DRAW);
 const pLoc=gl.getAttribLocation(program,'p'),cLoc=gl.getAttribLocation(program,'c'),tLoc=gl.getUniformLocation(program,'t'),aLoc=gl.getUniformLocation(program,'aspect');
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;let raf=0;
 function draw(now){
  const rect=canvas.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,1.5),w=Math.max(1,Math.floor(rect.width*dpr)),h=Math.max(1,Math.floor(rect.height*dpr));
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
  gl.viewport(0,0,w,h);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE);gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER,pb);gl.enableVertexAttribArray(pLoc);gl.vertexAttribPointer(pLoc,3,gl.FLOAT,false,0,0);
  gl.bindBuffer(gl.ARRAY_BUFFER,cb);gl.enableVertexAttribArray(cLoc);gl.vertexAttribPointer(cLoc,1,gl.FLOAT,false,0,0);
  gl.uniform1f(tLoc,reduced?0:now*.001);gl.uniform1f(aLoc,w/h);gl.drawArrays(gl.LINES,0,coords.length/3);gl.bindBuffer(gl.ARRAY_BUFFER,pPoint);gl.vertexAttribPointer(pLoc,3,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ARRAY_BUFFER,cPoint);gl.vertexAttribPointer(cLoc,1,gl.FLOAT,false,0,0);gl.drawArrays(gl.POINTS,0,pointCoords.length/3);
  if(!reduced)raf=requestAnimationFrame(draw);
 }
 raf=requestAnimationFrame(draw);
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&raf)cancelAnimationFrame(raf);else if(!document.hidden&&!reduced)raf=requestAnimationFrame(draw)});
}
const stage=$('sceneStage');
if(stage&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
 stage.addEventListener('pointermove',e=>{const r=stage.getBoundingClientRect(),x=(e.clientX-r.left)/r.width-.5,y=(e.clientY-r.top)/r.height-.5;stage.style.setProperty('--px',(x*15).toFixed(2)+'deg');stage.style.setProperty('--py',(y*-12).toFixed(2)+'deg')});
 stage.addEventListener('pointerleave',()=>{stage.style.setProperty('--px','0deg');stage.style.setProperty('--py','0deg')});
}
initWebGL();
(async()=>{
 const token=new URLSearchParams(window.location.search).get('invite');
 if(token){history.replaceState({},'',window.location.pathname);await prepareInvite(token);return}
 try{await loadWorkspace()}
 catch(err){
  const m=String(err.message||err);
  if(m.includes('401')||m.toLowerCase().includes('authentication'))showSignedOut('Sign in or create a workspace to continue.');
  else showSignedOut('The secure API is not connected at this URL. Deploy the Docker full-stack application with PostgreSQL to enable account and data workflows.');
 }
})();
})();
