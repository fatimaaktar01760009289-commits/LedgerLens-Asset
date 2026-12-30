const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {Pool}=require('pg');
const crypto=require('node:crypto');
const dbPool=new Pool({connectionString:process.env.DATABASE_URL});
const port=Number(process.env.PORT||3321);
const origin='http://127.0.0.1:'+port;
const db=process.env.DATABASE_URL;
if(!db){console.log('Integration tests skipped: DATABASE_URL is not set.');process.exit(0)}
const child=spawn(process.execPath,['dist/server.js'],{env:{...process.env,PORT:String(port),NODE_ENV:'test',APP_ORIGIN:origin,SESSION_SECRET:'integration-test-secret-that-is-long-enough-123456',COOKIE_SECURE:'false'},stdio:'inherit'});
let cookie='';
async function waitServer(){
 for(let i=0;i<60;i++){try{const r=await fetch(origin+'/healthz');if(r.ok)return}catch{}await new Promise(r=>setTimeout(r,500))}
 throw new Error('API server did not become healthy');
}
async function request(path,method='GET',body,session=cookie,originHeader=origin){
 const headers={};if(session)headers.Cookie=session;if(originHeader)headers.Origin=originHeader;if(body!==undefined)headers['Content-Type']='application/json';
 const response=await fetch(origin+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
 const type=response.headers.get('content-type')||'';
 const data=type.includes('application/json')?await response.json():await response.text();
 return {response,data};
}
async function register(email){
 const result=await request('/api/auth/register','POST',{name:'Test Owner',email,password:'correct-horse-battery-staple',organizationName:'Integration Workspace'},'');
 assert.equal(result.response.status,201,JSON.stringify(result.data));
 const setCookie=result.response.headers.get('set-cookie');assert.ok(setCookie,'Registration must create a session cookie');
 return setCookie.split(';')[0];
}
(async()=>{
 try{
  await waitServer();
  const email='owner-'+Date.now()+'@example.test';
  cookie=await register(email);
  let r=await request('/api/me');assert.equal(r.response.status,200);assert.equal(r.data.user.email,email);const firstWorkspaceId=r.data.workspace.id;const firstUserId=r.data.user.id;
  r=await request('/api/customers','POST',{name:'Northwind Ltd'});assert.equal(r.response.status,201);const customerId=r.data.id;
  r=await request('/api/customers/'+customerId,'PATCH',{email:'accounts@northwind.example.test',phone:'+15550001111'});assert.equal(r.response.status,200);assert.equal(r.data.email,'accounts@northwind.example.test');
  r=await request('/api/customers/'+customerId,'PATCH',{name:'=1+1'});assert.equal(r.response.status,200);
  r=await request('/api/customers','POST',{name:'Temporary Contact'});assert.equal(r.response.status,201);
  r=await request('/api/customers/'+r.data.id,'DELETE');assert.equal(r.response.status,204);
  r=await request('/api/invoices','POST',{number:'LL-INVALID-LINES',customerId,issueDate:'2026-12-01',dueDate:'2027-01-15',total:250,lineItems:[{description:'Wrong sum',quantity:1,unitPrice:100}],currency:'USD',status:'SENT'});assert.equal(r.response.status,400,'Invoice lines must sum to the invoice total');
  r=await request('/api/invoices','POST',{number:'LL-TEST-001',customerId,issueDate:'2026-12-01',dueDate:'2027-01-15',total:250,lineItems:[{description:'Consulting',quantity:2,unitPrice:100},{description:'Support',quantity:1,unitPrice:50}],currency:'USD',notes:'CI integration invoice',status:'SENT'});
  assert.equal(r.response.status,201,JSON.stringify(r.data));const invoiceId=r.data.id;assert.equal(r.data.lineItems.length,2,'Invoice should persist itemized lines');
  r=await request('/api/transactions','POST',{date:'2026-12-02',description:'=1+1',amount:1,currency:'EUR',externalRef:'WRONG-001'});assert.equal(r.response.status,201);const wrongCurrencyTx=r.data.id;
  r=await request('/api/reconcile/'+wrongCurrencyTx+'/'+invoiceId,'POST',{amount:1});assert.equal(r.response.status,400,'Currency mismatch must be rejected');
  r=await request('/api/invoices/'+invoiceId+'/payments','POST',{amount:25,paidAt:'2026-12-02'});assert.equal(r.response.status,201,JSON.stringify(r.data));assert.equal(r.data.summary.balance,225);
  const manualPaymentId=r.data.payment.id;
  r=await request('/api/payments/'+manualPaymentId+'/reverse','POST',{reason:'Correct manual payment entry recorded twice'});assert.equal(r.response.status,200,JSON.stringify(r.data));assert.equal(r.data.transactionStatus,null);
  r=await request('/api/invoices');assert.equal(r.response.status,200);assert.equal(Number(r.data.find(i=>i.id===invoiceId).paid),0,'Reversing manual payment must restore the invoice balance');
  r=await request('/api/invoices/'+invoiceId+'/payments','POST',{amount:25,paidAt:'2026-12-02'});assert.equal(r.response.status,201);assert.equal(r.data.summary.balance,225);
  r=await request('/api/invoices/'+invoiceId,'PATCH',{currency:'EUR'});assert.equal(r.response.status,409,'Invoice currency must be immutable after a payment');
  r=await request('/api/invoices/'+invoiceId,'PATCH',{status:'VOID'});assert.equal(r.response.status,409,'Paid invoice must be reversed before it can be voided');
  r=await request('/api/invoices/'+invoiceId,'PATCH',{total:20});assert.equal(r.response.status,409,'Invoice total cannot be lowered below existing payments');
  r=await request('/api/invoices/'+invoiceId,'PATCH',{lineItems:[{description:'Consulting',quantity:2,unitPrice:100},{description:'Support',quantity:1,unitPrice:50}]});assert.equal(r.response.status,200,JSON.stringify(r.data));assert.equal(r.data.lineItems.length,2);
  r=await request('/api/transactions','POST',{date:'2026-12-03',description:'NORTHWIND LL-TEST-001 transfer',amount:100,currency:'USD',externalRef:'PAY-001'});assert.equal(r.response.status,201);const tx1=r.data.id;
  r=await request('/api/transactions','POST',{date:'2026-12-03',description:'NORTHWIND LL-TEST-001 transfer',amount:100,currency:'USD',externalRef:'PAY-001'});assert.equal(r.response.status,409,'Duplicate bank transaction must be rejected');
  r=await request('/api/reconcile/'+tx1+'/'+invoiceId,'POST',{amount:60});assert.equal(r.response.status,201,JSON.stringify(r.data));assert.equal(r.data.transactionStatus,'PARTIALLY_MATCHED');
  r=await request('/api/reconcile/'+tx1+'/'+invoiceId,'POST',{amount:40});assert.equal(r.response.status,201,JSON.stringify(r.data));assert.equal(r.data.transactionStatus,'MATCHED');
  const originalPaymentId=r.data.payment.id;
  r=await request('/api/payments/'+originalPaymentId+'/reverse','POST',{reason:'wrong'});assert.equal(r.response.status,400,'Payment reversal requires a meaningful reason');
  r=await request('/api/payments/'+originalPaymentId+'/reverse','POST',{reason:'Correct bank allocation entered in error'});assert.equal(r.response.status,200,JSON.stringify(r.data));assert.equal(r.data.transactionStatus,'PARTIALLY_MATCHED');
  r=await request('/api/invoices');assert.equal(r.response.status,200);
  const afterReversal=r.data.find(i=>i.id===invoiceId);
  const reversedRecord=afterReversal.payments.find(payment=>payment.id===originalPaymentId);
  assert.ok(reversedRecord&&reversedRecord.reversedAt,'Reversal must retain the original payment record');
  assert.equal(reversedRecord.reversalReason,'Correct bank allocation entered in error');
  assert.equal(Number(afterReversal.paid),85,'Reversal must remove the payment from applied balance');

  r=await request('/api/reconcile/'+tx1+'/'+invoiceId,'POST',{amount:40});assert.equal(r.response.status,201,JSON.stringify(r.data));assert.equal(r.data.transactionStatus,'MATCHED');
  r=await request('/api/payments/'+originalPaymentId+'/reverse','POST',{reason:'Duplicate reversal attempt with sufficient text'});assert.equal(r.response.status,404,'A reversed payment cannot be reversed a second time');
  r=await request('/api/reconcile/'+tx1+'/'+invoiceId,'POST',{amount:1});assert.equal(r.response.status,400,'An already allocated transaction cannot be over-reconciled');
  r=await request('/api/transactions','POST',{date:'2026-12-04',description:'NORTHWIND final transfer',amount:125,currency:'USD',externalRef:'PAY-002'});assert.equal(r.response.status,201);const tx2=r.data.id;
  r=await request('/api/reconcile/'+tx2+'/'+invoiceId,'POST',{amount:125});assert.equal(r.response.status,201);assert.equal(r.data.invoice.status,'PAID');
  r=await request('/api/invoices/'+invoiceId+'/payments','POST',{amount:1,paidAt:'2026-12-05'});assert.equal(r.response.status,400,'Overpayment must be blocked');
  const csv='date,description,amount,reference,currency,accountNumber\n2026-12-06,Other payment,12.50,BATCH-01,USD,ACCT-SECRET-999\n2026-12-06,Other payment,12.50,BATCH-01,USD,ACCT-SECRET-999';
  r=await request('/api/import/transactions','POST',{csv});assert.equal(r.response.status,201,JSON.stringify(r.data));assert.equal(r.data.created,1);assert.equal(r.data.duplicates.length,1);
  r=await request('/api/transactions');assert.equal(r.response.status,200);
  const importedTx=r.data.find(item=>item.externalRef==='BATCH-01');assert.ok(importedTx);
  assert.deepEqual(importedTx.rawData,{source:'CSV_IMPORT',sourceRow:2});
  assert.ok(!JSON.stringify(importedTx.rawData).includes('ACCT-SECRET-999'),'Raw bank CSV fields outside the allowlist must not be persisted');

  r=await request('/api/transactions','POST',{date:'2026-12-06',description:'Reviewable manual transaction',amount:35,currency:'USD',externalRef:'MANUAL-TX-01'});assert.equal(r.response.status,201);const editableTxId=r.data.id;
  r=await request('/api/transactions/'+editableTxId,'PATCH',{description:'Corrected manual transaction',externalRef:'MANUAL-TX-02'});assert.equal(r.response.status,200);assert.equal(r.data.description,'Corrected manual transaction');
  r=await request('/api/transactions/'+editableTxId+'/ignore','POST',{});assert.equal(r.response.status,200);assert.equal(r.data.status,'IGNORED');
  r=await request('/api/reconcile/'+editableTxId+'/'+invoiceId,'POST',{amount:1});assert.equal(r.response.status,400,'Ignored bank transactions must not be reconciled');
  r=await request('/api/transactions/'+editableTxId+'/unignore','POST',{});assert.equal(r.response.status,200);assert.equal(r.data.status,'UNMATCHED');
  r=await request('/api/transactions/'+editableTxId,'DELETE');assert.equal(r.response.status,204,'Unallocated bank transaction can be deleted');

  r=await request('/api/export/invoices.csv');assert.equal(r.response.status,200);assert.match(r.response.headers.get('content-type'),/text\/csv/);assert.match(r.data,/LL-TEST-001/);assert.ok(r.data.includes("'=1+1"),'CSV export must neutralize spreadsheet formula injection');
  r=await request('/api/export/transactions.csv');assert.equal(r.response.status,200);assert.ok((r.response.headers.get('content-type')||'').includes('text/csv'));
  assert.ok(r.data.includes("'=1+1"),'Transaction CSV export must neutralize spreadsheet formula injection');
  r=await request('/api/backup');assert.equal(r.response.status,200);assert.equal(r.data.format,'ledgerlens-backup-v1');assert.equal(r.data.invoices.length,1);assert.equal(r.data.invoices[0].lineItems.length,2,'Backup must include invoice line items');assert.ok(r.data.payments.some(p=>p.id===originalPaymentId&&p.reversedAt&&p.reversalReason),'Backup must preserve payment reversal history');
  r=await request('/api/backup/restore','POST',r.data);assert.equal(r.response.status,200,JSON.stringify(r.data));assert.equal(r.data.restored,true);
  const restoredPaymentRows=await dbPool.query('SELECT "reversedAt","reversedById","reversalReason" FROM "Payment" WHERE "organizationId"=$1',[firstWorkspaceId]);
  assert.ok(restoredPaymentRows.rows.some(payment=>payment.reversedAt&&payment.reversalReason==='Correct bank allocation entered in error'),'Database must persist reversal metadata after restore: '+JSON.stringify(restoredPaymentRows.rows));

  r=await request('/api/invoices');assert.equal(r.response.status,200);assert.equal(r.data.length,1);assert.equal(r.data[0].status,'PAID');assert.equal(r.data[0].lineItems.length,2,'Restore must preserve invoice line items');
  const restoredCustomerId=r.data[0].customerId;
  const restoredReversal=r.data[0].payments.find(payment=>payment.reversedAt&&payment.reversalReason==='Correct bank allocation entered in error');
  assert.ok(restoredReversal,'Restore must retain reversed payment history. Restored rows: '+JSON.stringify(r.data[0].payments));
  assert.equal(restoredReversal.reversalReason,'Correct bank allocation entered in error');
  r=await request('/api/invoices/'+r.data[0].id,'DELETE');assert.equal(r.response.status,409,'Paid invoice with payment history must not be deleted');
  r=await request('/api/audit');assert.equal(r.response.status,200);assert.ok(r.data.some(x=>x.action==='BACKUP_RESTORED'));
  r=await request('/api/invoices','POST',{number:'LL-EUR-001',customerId:restoredCustomerId,issueDate:'2026-12-01',dueDate:'2027-01-15',total:45,lineItems:[{description:'Euro work',quantity:1,unitPrice:45}],currency:'EUR',status:'SENT'});assert.equal(r.response.status,201);
  r=await request('/api/reports/summary');assert.equal(r.response.status,200);assert.ok(Array.isArray(r.data.currencies));const usdReport=r.data.currencies.find(x=>x.currency==='USD'),eurReport=r.data.currencies.find(x=>x.currency==='EUR');assert.ok(usdReport&&eurReport,'Report must separate USD and EUR rather than add them together');assert.equal(usdReport.invoiceCount,1);assert.equal(Number(usdReport.outstanding),0);assert.equal(Number(eurReport.outstanding),45);
  r=await request('/api/export/invoices.csv');assert.equal(r.response.status,200);
  const roundTripCsv=r.data.replace('LL-EUR-001','LL-EUR-ROUNDTRIP');
  r=await request('/api/import/invoices','POST',{csv:roundTripCsv});assert.equal(r.response.status,201,JSON.stringify(r.data));
  assert.equal(r.data.created,1,'CSV export should round-trip an unpaid itemized invoice');
  assert.ok(r.data.rejected.length>=1,'CSV import should explicitly reject invoices with existing paid balances');
  r=await request('/api/invoices');assert.equal(r.response.status,200);
  const roundTripInvoice=r.data.find(i=>i.number==='LL-EUR-ROUNDTRIP');assert.ok(roundTripInvoice);
  assert.equal(roundTripInvoice.lineItems.length,1);assert.equal(Number(roundTripInvoice.lineItems[0].unitPrice),45);
  r=await request('/api/transactions','POST',{date:'2026-12-07',description:'Ignored EUR payment attempt',amount:20,currency:'EUR',externalRef:'IGNORE-EUR-01'});assert.equal(r.response.status,201);const ignoredLinkedTxId=r.data.id;
  r=await request('/api/transactions/'+ignoredLinkedTxId+'/ignore','POST',{});assert.equal(r.response.status,200);
  r=await request('/api/invoices/'+(await request('/api/invoices')).data.find(i=>i.number==='LL-EUR-001').id+'/payments','POST',{amount:10,transactionId:ignoredLinkedTxId,paidAt:'2026-12-09'});assert.equal(r.response.status,400,'Ignored bank transaction cannot be attached as a payment');
  r=await request('/api/transactions/'+ignoredLinkedTxId+'/unignore','POST',{});assert.equal(r.response.status,200);
  const eurInvoiceId=(await request('/api/invoices')).data.find(i=>i.number==='LL-EUR-001').id;
  r=await request('/api/invoices/'+eurInvoiceId+'/payments','POST',{amount:10,transactionId:ignoredLinkedTxId,paidAt:'2026-12-09'});assert.equal(r.response.status,201);
  r=await request('/api/transactions/'+ignoredLinkedTxId,'PATCH',{description:'Attempt to rewrite allocated bank record'});assert.equal(r.response.status,409,'Allocated transactions must be immutable');
  r=await request('/api/transactions/'+ignoredLinkedTxId+'/ignore','POST',{});assert.equal(r.response.status,409,'Allocated transactions cannot be ignored');
  r=await request('/api/transactions/'+ignoredLinkedTxId,'DELETE');assert.equal(r.response.status,409,'Transactions with payment history cannot be deleted');

  r=await request('/api/invoices','POST',{number:'LL-VOID-001',customerId:restoredCustomerId,issueDate:'2026-12-08',dueDate:'2027-01-15',total:30,lineItems:[{description:'Voided invoice',quantity:1,unitPrice:30}],currency:'USD',status:'SENT'});
  assert.equal(r.response.status,201);const voidInvoiceId=r.data.id;
  r=await request('/api/invoices/'+voidInvoiceId,'PATCH',{status:'VOID'});assert.equal(r.response.status,200);
  r=await request('/api/invoices/'+voidInvoiceId,'PATCH',{status:'SENT'});assert.equal(r.response.status,409,'Voided invoices cannot be reactivated');
  r=await request('/api/invoices/'+voidInvoiceId,'PATCH',{notes:'This record must remain frozen'});assert.equal(r.response.status,409,'Voided invoice content must be locked');
  r=await request('/api/invoices/'+voidInvoiceId+'/payments','POST',{amount:5,paidAt:'2026-12-08'});assert.equal(r.response.status,400,'Voided invoices cannot accept payments');

  r=await request('/api/export/invoices.csv');assert.equal(r.response.status,200);
  const voidRoundTripCsv=r.data.replace('LL-VOID-001','LL-VOID-ROUNDTRIP');
  r=await request('/api/import/invoices','POST',{csv:voidRoundTripCsv});assert.equal(r.response.status,201,JSON.stringify(r.data));
  assert.ok(r.data.created>=1,'Void invoice CSV row should import as a new archived invoice');
  r=await request('/api/invoices');assert.equal(r.response.status,200);
  const voidRoundTrip=r.data.find(i=>i.number==='LL-VOID-ROUNDTRIP');assert.ok(voidRoundTrip);assert.equal(voidRoundTrip.status,'VOID','CSV round-trip must preserve void status');
  r=await request('/api/invoices/'+voidInvoiceId,'DELETE');assert.equal(r.response.status,204,'Void invoice with no payments can be removed after round-trip test');

  const invoiceCsv=['number,customer,issueDate,dueDate,total,notes,currency,quantity,unitPrice,email,phone','LL-CSV-001,CSV Customer,2026-12-08,2027-01-08,50,Consulting,USD,2,25,csv@example.test,+15551112222','LL-CSV-001,CSV Customer,2026-12-08,2027-01-08,50,Duplicate,USD,2,25,,',',Missing Number,2026-12-08,,0,Invalid,USD,,,,'].join('\n');
  r=await request('/api/import/invoices','POST',{csv:invoiceCsv});assert.equal(r.response.status,201,JSON.stringify(r.data));
  assert.equal(r.data.created,1,'A valid invoice CSV row should be created: '+JSON.stringify(r.data));assert.equal(r.data.duplicates.length,1);assert.equal(r.data.rejected.length,1);
  r=await request('/api/invoices');assert.equal(r.response.status,200);
  const csvInvoice=r.data.find(x=>x.number==='LL-CSV-001');assert.ok(csvInvoice);assert.equal(csvInvoice.lineItems.length,1);assert.equal(Number(csvInvoice.total),50);assert.equal(Number(csvInvoice.lineItems[0].quantity),2);assert.equal(Number(csvInvoice.lineItems[0].unitPrice),25);assert.equal(csvInvoice.customer.email,'csv@example.test');
  r=await request('/api/invoices','POST',{number:'LL-RACE-001',customerId:restoredCustomerId,issueDate:'2026-12-07',dueDate:'2027-01-15',total:100,lineItems:[{description:'Concurrency test',quantity:1,unitPrice:100}],currency:'USD',status:'SENT'});
  assert.equal(r.response.status,201,JSON.stringify(r.data));const raceInvoiceId=r.data.id;
  r=await request('/api/invoices/'+raceInvoiceId,'PATCH',{total:90});assert.equal(r.response.status,409,'Invoice total-only update cannot diverge from its itemized lines');
  r=await request('/api/invoices/'+raceInvoiceId,'PATCH',{lineItems:[{description:'Concurrency test',quantity:2,unitPrice:50}]});assert.equal(r.response.status,200);assert.equal(Number(r.data.total),100);
  r=await request('/api/transactions','POST',{date:'2026-12-07',description:'Concurrent transfer A',amount:80,currency:'USD',externalRef:'RACE-A'});assert.equal(r.response.status,201);const raceTxA=r.data.id;
  r=await request('/api/transactions','POST',{date:'2026-12-07',description:'Concurrent transfer B',amount:80,currency:'USD',externalRef:'RACE-B'});assert.equal(r.response.status,201);const raceTxB=r.data.id;
  const raceResults=await Promise.all([
    request('/api/reconcile/'+raceTxA+'/'+raceInvoiceId,'POST',{amount:70}),
    request('/api/reconcile/'+raceTxB+'/'+raceInvoiceId,'POST',{amount:70})
  ]);
  const raceStatuses=raceResults.map(x=>x.response.status);
  assert.equal(raceStatuses.filter(x=>x===201).length,1,'Only one concurrent payment may succeed');
  assert.ok(raceStatuses.filter(x=>x!==201).every(x=>x===400||x===409),'Losing concurrent payment must be rejected cleanly');
  r=await request('/api/invoices');assert.equal(r.response.status,200);
  const raceInvoice=r.data.find(x=>x.id===raceInvoiceId);assert.ok(raceInvoice);
  assert.ok(Number(raceInvoice.paid)<=100.001,'Concurrent reconciliation must not overpay the invoice');
  assert.equal(Number(raceInvoice.paid),70,'Exactly one 70-unit payment should be recorded');
  r=await request('/api/audit');assert.equal(r.response.status,200);
  assert.ok(r.data.filter(x=>x.action==='PAYMENT_APPLIED').length>=4,'Each successful payment should have an audit event');assert.ok(r.data.some(x=>x.action==='PAYMENT_REVERSED'),'Payment reversal must be audited');
  r=await request('/api/customers/'+restoredCustomerId,'DELETE');assert.equal(r.response.status,409,'Customer with linked invoices must not be deleted');
  r=await request('/api/org/members');assert.equal(r.response.status,200);assert.ok(r.data.some(m=>m.userId===firstUserId&&m.role==='OWNER'));
  const secondEmail='second-'+Date.now()+'@example.test';
  let secondCookie=await register(secondEmail);
  r=await request('/api/me','GET',undefined,secondCookie);assert.equal(r.response.status,200);const secondUserId=r.data.user.id;
  r=await request('/api/org/invites','POST',{email:secondEmail,role:'MEMBER'});assert.equal(r.response.status,201,JSON.stringify(r.data));assert.ok(r.data.inviteUrl);assert.equal(r.data.tokenHash,undefined,'Raw token hash must not be exposed');
  const inviteToken=new URL(r.data.inviteUrl).searchParams.get('invite');assert.ok(inviteToken);
  const storedInvite=await dbPool.query('SELECT "tokenHash" FROM "OrganizationInvite" WHERE "id"=$1',[r.data.id]);assert.equal(storedInvite.rowCount,1);
  assert.equal(storedInvite.rows[0].tokenHash,crypto.createHash('sha256').update(inviteToken).digest('hex'),'Only the invitation token hash may be stored');
  r=await request('/api/invites/'+inviteToken);assert.equal(r.response.status,200);assert.equal(r.data.email,secondEmail);assert.equal(r.data.existingUser,true);
  r=await request('/api/invites/accept','POST',{token:inviteToken,password:'wrong-password-123'},secondCookie);assert.equal(r.response.status,401,'Existing accounts must prove password ownership');
  r=await request('/api/invites/accept','POST',{token:inviteToken,password:'correct-horse-battery-staple'},secondCookie);assert.equal(r.response.status,201,JSON.stringify(r.data));assert.equal(r.data.authenticated,true,'Existing account may accept its invitation within its own session');
  secondCookie=r.response.headers.get('set-cookie').split(';')[0];
  r=await request('/api/me','GET',undefined,secondCookie);assert.equal(r.response.status,200);assert.equal(r.data.workspace.id,firstWorkspaceId);assert.equal(r.data.role,'MEMBER');
  r=await request('/api/auth/login','POST',{email:secondEmail,password:'correct-horse-battery-staple'},'');assert.equal(r.response.status,200);const secondOtherSessionCookie=r.response.headers.get('set-cookie').split(';')[0];
  r=await request('/api/auth/change-password','POST',{currentPassword:'wrong-current-password',newPassword:'replacement-password-12345'},secondCookie);assert.equal(r.response.status,401,'Wrong current password must not change credentials');
  r=await request('/api/auth/change-password','POST',{currentPassword:'correct-horse-battery-staple',newPassword:'replacement-password-12345'},secondCookie);assert.equal(r.response.status,200,JSON.stringify(r.data));assert.equal(r.data.sessionsRevoked,true);
  secondCookie=r.response.headers.get('set-cookie').split(';')[0];
  r=await request('/api/me','GET',undefined,secondOtherSessionCookie);assert.equal(r.response.status,401,'Password change must revoke older sessions');
  r=await request('/api/auth/login','POST',{email:secondEmail,password:'correct-horse-battery-staple'},'');assert.equal(r.response.status,401,'Old password must stop working after change');
  r=await request('/api/auth/login','POST',{email:secondEmail,password:'replacement-password-12345'},'');assert.equal(r.response.status,200,'New password must authenticate');
  secondCookie=r.response.headers.get('set-cookie').split(';')[0];

  r=await request('/api/invites/accept','POST',{token:inviteToken,password:'correct-horse-battery-staple'},secondCookie);assert.equal(r.response.status,404,'Invitation tokens are one-time use');
  r=await request('/api/org/members');assert.equal(r.response.status,200);assert.ok(r.data.some(m=>m.userId===secondUserId&&m.role==='MEMBER'));
  r=await request('/api/org/invites');assert.equal(r.response.status,200);assert.equal(r.data.length,0,'Accepted invitations must disappear from the pending list');
  r=await request('/api/org/invites','POST',{email:'new-user-'+Date.now()+'@example.test',role:'MEMBER'});assert.equal(r.response.status,201);const revokeId=r.data.id,revokeToken=new URL(r.data.inviteUrl).searchParams.get('invite');
  r=await request('/api/invites/'+revokeToken);assert.equal(r.response.status,200);assert.equal(r.data.existingUser,false);
  r=await request('/api/org/invites/'+revokeId,'DELETE');assert.equal(r.response.status,204);
  r=await request('/api/invites/'+revokeToken);assert.equal(r.response.status,404,'Revoked invitation links must stop working');
  const thirdEmail='new-member-'+Date.now()+'@example.test';
  r=await request('/api/org/invites','POST',{email:thirdEmail,role:'MEMBER'});assert.equal(r.response.status,201);
  const thirdToken=new URL(r.data.inviteUrl).searchParams.get('invite');
  r=await request('/api/invites/'+thirdToken);assert.equal(r.response.status,200);assert.equal(r.data.existingUser,false);
  r=await request('/api/invites/accept','POST',{token:thirdToken,name:'New Invite User',password:'new-invite-password-12345'});assert.equal(r.response.status,201,JSON.stringify(r.data));
  assert.equal(r.data.authenticated,false,'Accepting a new account invite must not replace a different signed-in owner session');
  const thirdUserId=r.data.user.id;
  r=await request('/api/me','GET',undefined,cookie);assert.equal(r.response.status,200);assert.equal(r.data.user.id,firstUserId,'Original owner session must remain valid after another account accepts an invite');
  r=await request('/api/auth/login','POST',{email:thirdEmail,password:'new-invite-password-12345'},'');assert.equal(r.response.status,200);assert.equal(r.data.organizationId,firstWorkspaceId,'Invitee login should select their invited workspace');
  const thirdCookie=r.response.headers.get('set-cookie').split(';')[0];
  r=await request('/api/me','GET',undefined,thirdCookie);assert.equal(r.response.status,200);assert.equal(r.data.workspace.id,firstWorkspaceId);assert.equal(r.data.user.email,thirdEmail);
  const incognitoEmail='incognito-member-'+Date.now()+'@example.test';
  r=await request('/api/org/invites','POST',{email:incognitoEmail,role:'MEMBER'});assert.equal(r.response.status,201);
  const incognitoInviteToken=new URL(r.data.inviteUrl).searchParams.get('invite');
  r=await request('/api/org/invites','POST',{email:incognitoEmail,role:'MEMBER'});assert.equal(r.response.status,409,'Only one active invitation per workspace email is permitted');
  r=await request('/api/invites/accept','POST',{token:incognitoInviteToken,name:'Incognito Invite User',password:'incognito-invite-password-123'},'');
  assert.equal(r.response.status,201,JSON.stringify(r.data));assert.equal(r.data.authenticated,true,'An anonymous invitee should receive a new authenticated session');
  const incognitoCookie=r.response.headers.get('set-cookie').split(';')[0];
  r=await request('/api/me','GET',undefined,incognitoCookie);assert.equal(r.response.status,200);assert.equal(r.data.user.email,incognitoEmail);assert.equal(r.data.workspace.id,firstWorkspaceId);

  const expiringEmail='expired-invite-'+Date.now()+'@example.test';
  r=await request('/api/org/invites','POST',{email:expiringEmail,role:'MEMBER'});assert.equal(r.response.status,201);
  const expiringToken=new URL(r.data.inviteUrl).searchParams.get('invite');
  await dbPool.query('UPDATE "OrganizationInvite" SET "expiresAt"=now()-interval \'1 minute\' WHERE "id"=$1',[r.data.id]);
  r=await request('/api/invites/'+expiringToken);assert.equal(r.response.status,404,'Expired invitation links must stop working');
  r=await request('/api/invites/accept','POST',{token:expiringToken,name:'Expired User',password:'new-invite-password-12345'});assert.equal(r.response.status,404);
  r=await request('/api/org/invites','POST',{email:expiringEmail,role:'MEMBER'});assert.equal(r.response.status,201,'Expired pending invitations should be replaceable');const refreshedInviteToken=new URL(r.data.inviteUrl).searchParams.get('invite');
  r=await request('/api/invites/'+refreshedInviteToken);assert.equal(r.response.status,200);
  r=await request('/api/org/invites/'+r.data.id,'DELETE');assert.equal(r.response.status,204);
  r=await request('/api/org/invites','POST',{email:'admin-invite-'+Date.now()+'@example.test',role:'ADMIN'},secondCookie);assert.equal(r.response.status,403,'Members cannot create workspace invitations');
  r=await request('/api/org/invites','POST',{email:'member-invite-'+Date.now()+'@example.test',role:'MEMBER'},secondCookie);assert.equal(r.response.status,403,'Members cannot invite new users');
  r=await request('/api/org/switch','POST',{organizationId:firstWorkspaceId},secondCookie);assert.equal(r.response.status,200);
  r=await request('/api/invoices','GET',undefined,thirdCookie);assert.equal(r.response.status,200);assert.ok(r.data.some(i=>i.number==='LL-TEST-001'),'Newly invited member should see workspace invoices');
  r=await request('/api/invoices','GET',undefined,secondCookie);assert.equal(r.response.status,200);assert.ok(r.data.some(i=>i.number==='LL-TEST-001'),'Existing invited member should see workspace invoices');assert.ok(r.data.some(i=>i.number==='LL-TEST-001'));
  r=await request('/api/audit','GET',undefined,thirdCookie);assert.equal(r.response.status,403,'Newly invited members must not read admin audit data');
  r=await request('/api/audit','GET',undefined,secondCookie);assert.equal(r.response.status,403,'Member role must not read admin audit data');
  const memberInvoice=r=await request('/api/invoices','GET',undefined,secondCookie);
  const memberPaidInvoice=memberInvoice.data.find(i=>i.number==='LL-TEST-001');
  assert.ok(memberPaidInvoice&&memberPaidInvoice.payments.length>0);
  r=await request('/api/payments/'+memberPaidInvoice.payments[0].id+'/reverse','POST',{reason:'Member role must not reverse payments'},secondCookie);
  assert.equal(r.response.status,403,'MEMBER role must not reverse a recorded payment');
  r=await request('/api/payments/'+memberPaidInvoice.payments[0].id+'/reverse','POST',{reason:'New invite member must not reverse payment'},thirdCookie);assert.equal(r.response.status,403,'Newly invited MEMBER role cannot reverse payments');
  r=await request('/api/backup','GET',undefined,secondCookie);assert.equal(r.response.status,403,'Member role must not export workspace backup');
  r=await request('/api/org','PATCH',{name:'Unauthorized workspace edit',baseCurrency:'USD'},secondCookie);assert.equal(r.response.status,403,'Member role must not change workspace settings');
  r=await request('/api/org/members/'+firstUserId,'DELETE',undefined,secondCookie);assert.equal(r.response.status,403,'Member role must not remove workspace users');
  r=await request('/api/org/members/'+secondUserId,'DELETE',undefined,cookie);assert.equal(r.response.status,204,'Owner must be able to remove a member');
  r=await request('/api/org/members/'+thirdUserId,'DELETE',undefined,cookie);assert.equal(r.response.status,204,'Owner must be able to remove newly invited members');
  r=await request('/api/invoices','GET',undefined,thirdCookie);assert.equal(r.response.status,401,'Removing a new invite membership invalidates its session');
  r=await request('/api/invoices','GET',undefined,secondCookie);assert.equal(r.response.status,401,'Removed membership must invalidate the active workspace session');
  r=await request('/api/customers','POST',{name:'Blocked cross-origin'},cookie,'https://attacker.invalid');assert.equal(r.response.status,403,'Cross-origin write must be blocked');
  r=await request('/api/customers','POST',{name:'Blocked missing origin'},cookie,null);assert.equal(r.response.status,403,'State-changing requests must provide a same-origin header');
  const logout=await request('/api/auth/logout','POST',{},cookie);assert.equal(logout.response.status,204);
  const unauthorized=await request('/api/invoices','GET',undefined,cookie);assert.equal(unauthorized.response.status,401);
  console.log('LedgerLens API integration tests passed: auth, tenant isolation, invoices, partial payments, duplicates, reconciliation, overpayment guard, CSV import, reports, export, backup/restore, audit, CSRF origin guard.');
 }catch(error){console.error(error);process.exitCode=1}
 finally{await dbPool.end();child.kill('SIGTERM');await new Promise(resolve=>{child.once('exit',resolve);setTimeout(resolve,3000)})}
})();
