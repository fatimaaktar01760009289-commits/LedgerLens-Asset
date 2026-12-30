const assert=require('node:assert/strict');
const base=(process.env.PREVIEW_URL||'https://ledgerlens-fullstack-preview.onrender.com').replace(/\/$/,'');
async function get(path,options={}){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
 try{return await fetch(base+path,{...options,signal:controller.signal,redirect:'manual'})}
 finally{clearTimeout(timer)}
}
(async()=>{
 const expectedCommit=process.env.GITHUB_SHA;
 let healthJson=null;
 for(let attempt=0;attempt<72;attempt++){
  try{
   const health=await get('/healthz');
   if(health.status===200){
    const candidate=await health.json();
    if(candidate.status==='ok'&&candidate.database==='ok'&&
       (!expectedCommit||candidate.commit===expectedCommit)){
     healthJson=candidate;
     break;
    }
   }
  }catch{}
  await new Promise(resolve=>setTimeout(resolve,5000));
 }
 assert.ok(healthJson,'Preview did not become healthy on the expected GitHub commit within six minutes');
 if(expectedCommit)assert.equal(healthJson.commit,expectedCommit,'Live Render commit must match the GitHub workflow SHA');
 console.log('PASS: live PostgreSQL health and exact deployed commit',healthJson.commit||'(commit metadata unavailable)');
 let html='',js='',ready=false;
 for(let attempt=0;attempt<72;attempt++){
  try{
   const home=await get('/');
   if(home.status===200){
    html=await home.text();
    const appScript=await get('/app.js');
    if(appScript.status===200){
     js=await appScript.text();
     ready=html.includes('id="customers"')&&html.includes('id="workspaceMembersPanel"')&&
       html.includes('src="/app.js" defer')&&js.includes('renderTeamMembers')&&js.includes('initWebGL');
     if(ready)break;
    }
   }
  }catch{}
  await new Promise(resolve=>setTimeout(resolve,5000));
 }
 assert.ok(ready,'Latest customer/team/WebGL build did not become live within six minutes');
 for(const token of ['id="scene3d"','id="authGate"','id="loginForm"','id="registerForm"','src="/app.js" defer']){
  assert.ok(html.includes(token),'Application page missing '+token);
 }
 assert.ok(!html.includes('localStorage'),'Financial UI must not claim browser local storage as its database');
 for(const token of ['initWebGL','/api/invoices','prefers-reduced-motion','/api/customers','/api/org/members'])assert.ok(js.includes(token),'External app script missing '+token);
 console.log('PASS: latest authenticated app shell, customer/team workflows and interactive WebGL scene are served');
 let r=await get('/api/me');
 assert.equal(r.status,401,'Session-protected profile endpoint must reject anonymous requests');
 r=await get('/api/invoices');
 assert.equal(r.status,401,'Invoice endpoint must reject anonymous requests');
 r=await get('/api/backup');
 assert.equal(r.status,401,'Backup endpoint must reject anonymous requests');
 console.log('PASS: API authentication gates');
 r=await get('/api/customers',{method:'POST',headers:{Origin:'https://attacker.invalid','Content-Type':'application/json'},body:JSON.stringify({name:'Must not be created'})});
 assert.equal(r.status,403,'Cross-origin browser writes must be rejected');
 console.log('PASS: cross-origin write guard');
 console.log('LedgerLens deployed preview smoke tests passed.');
})().catch(error=>{console.error(error);process.exit(1)});
