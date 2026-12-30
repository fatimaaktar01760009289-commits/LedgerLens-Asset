const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const base=(process.env.PREVIEW_URL||'https://ledgerlens-fullstack-preview.onrender.com').replace(/\/$/,'');
(async()=>{
 const browser=await chromium.launch({
  headless:true,
  args:['--no-sandbox','--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']
 });
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});
  const pageErrors=[];
  page.on('pageerror',error=>pageErrors.push(error.message));
  const response=await page.goto(base,{waitUntil:'domcontentloaded',timeout:180000});
  assert.equal(response.status(),200,'Live preview root must load successfully');
  await page.waitForSelector('#authGate:not([hidden])',{timeout:60000});
  await page.waitForSelector('#scene3d',{timeout:15000});
  await page.waitForFunction(()=>{
   const canvas=document.querySelector('#scene3d');
   return canvas&&canvas.width>0&&canvas.height>0;
  },null,{timeout:15000});
  const rendering=await page.$eval('#scene3d',async canvas=>{
   const gl=canvas.getContext('webgl');
   if(!gl)return {available:false,width:canvas.width,height:canvas.height,renderer:null,drawnPixels:0};
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   gl.finish();
   const pixels=new Uint8Array(canvas.width*canvas.height*4);
   gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
   let drawnPixels=0;
   for(let i=3;i<pixels.length;i+=4)if(pixels[i]>0)drawnPixels++;
   return {
    available:true,width:canvas.width,height:canvas.height,
    renderer:String(gl.getParameter(gl.RENDERER)),
    version:String(gl.getParameter(gl.VERSION)),
    drawnPixels
   };
  });
  assert.equal(rendering.available,true,'Browser must create a WebGL context');
  assert.ok(rendering.width>=300&&rendering.height>=180,'3D scene must have a real visible drawing surface');
  assert.ok(rendering.drawnPixels>20,'WebGL must actually draw non-transparent scene pixels');
  console.log('PASS: live WebGL renderer',JSON.stringify(rendering));
  assert.equal(await page.locator('#loginForm').isVisible(),true,'Sign-in form should be visible');
  await page.locator('#showRegister').click();
  assert.equal(await page.locator('#registerForm').isVisible(),true,'Registration tab should work');
  await page.locator('#showLogin').click();
  assert.equal(await page.locator('#loginForm').isVisible(),true,'Sign-in tab should return');
  await page.locator('#sceneGoInvoices').click();
  assert.equal(await page.locator('#loginEmail').evaluate(el=>document.activeElement===el),true,'Unauthenticated hero action should direct users to sign in');
  await page.screenshot({path:'ledgerlens-live-preview.png',fullPage:false});
  assert.deepEqual(pageErrors,[],'No uncaught browser JavaScript exceptions');
  console.log('PASS: live browser login tabs and hero navigation');
  console.log('PASS: no uncaught browser errors');
 }finally{
  await browser.close();
 }
})().catch(error=>{console.error(error);process.exit(1)});
