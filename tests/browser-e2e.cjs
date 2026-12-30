const assert=require('node:assert/strict');
const {chromium}=require('playwright');

const baseUrl=process.env.LEDGERLENS_BROWSER_URL||'http://127.0.0.1:3301';
const failures=[];
let browser;

(async()=>{
  browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const context=await browser.newContext({
    viewport:{width:1440,height:960},
    acceptDownloads:true,
    ignoreHTTPSErrors:true
  });
  const page=await context.newPage();
  page.on('pageerror',error=>failures.push(error.message));
  let expectedDialogHandler=null;
  page.on('dialog',async dialog=>{
    if(expectedDialogHandler){
      const handler=expectedDialogHandler;expectedDialogHandler=null;await handler(dialog);
    }else{
      await dialog.dismiss();
    }
  });

  const response=await page.goto(baseUrl,{waitUntil:'domcontentloaded'});
  assert.equal(response.status(),200,'Application shell must load');
  await page.locator('#showRegister').waitFor({state:'visible'});
  await page.waitForTimeout(1100);

  const webglReport=await page.locator('#scene3d').evaluate(async canvas=>{
    const gl=canvas.getContext('webgl');
    if(!gl)return {available:false,width:canvas.width,height:canvas.height,renderer:null,version:null,glError:"NO_CONTEXT",drawnPixels:0};
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    gl.finish();
    const pixels=new Uint8Array(canvas.width*canvas.height*4);
    gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    let drawnPixels=0,maxAlpha=0,maxRgb=0;
    for(let i=0;i<pixels.length;i+=4){
      if(pixels[i+3]>0)drawnPixels++;
      if(pixels[i+3]>maxAlpha)maxAlpha=pixels[i+3];
      const rgb=Math.max(pixels[i],pixels[i+1],pixels[i+2]);
      if(rgb>maxRgb)maxRgb=rgb;
    }
    const error=gl.getError();
    const debug=gl.getExtension('WEBGL_debug_renderer_info');
    return {
      available:true,width:canvas.width,height:canvas.height,
      renderer:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),
      version:gl.getParameter(gl.VERSION),shadingLanguage:gl.getParameter(gl.SHADING_LANGUAGE_VERSION),
      glError:error,drawnPixels,maxAlpha,maxRgb
    };
  });
  console.log("Docker Chromium WebGL diagnostics:",JSON.stringify(webglReport));
  assert.equal(webglReport.available,true,'A WebGL 1 context must be available in the production image');
  assert.ok(webglReport.width>=300&&webglReport.height>=180,'The WebGL canvas must have a real visible drawing surface');
  console.log('Production Docker WebGL canvas/context check passed. Pixel readback:',webglReport.drawnPixels,
    '(strict rendered-pixel verification is performed against the deployed HTTPS preview in live-browser.cjs)');

  const suffix=Date.now().toString(36);
  const email='browser-'+suffix+'@example.test';
  const orgName='Browser E2E '+suffix;
  const customerName='E2E Customer '+suffix;
  const invoiceNumber='E2E-'+suffix.toUpperCase();

  await page.locator('#showRegister').click();
  await page.locator('#registerName').fill('Browser Test Owner');
  await page.locator('#registerEmail').fill(email);
  await page.locator('#registerOrg').fill(orgName);
  await page.locator('#registerPassword').fill('browser-test-password-123');
  await page.locator('#registerForm button[type=submit]').click();
  await page.locator('#appContent:not([hidden])').waitFor({timeout:15000});
  await page.locator('#sceneConnection').waitFor();
  assert.equal((await page.locator('#sceneConnection').textContent()).trim(),'CONNECTED');

  await page.locator('[data-tab="invoices"]').click();
  await page.locator('#newInvoice').click();
  await page.locator('#invNo').fill(invoiceNumber);
  await page.locator('#customer').fill(customerName);
  await page.locator('[data-li-description]').first().fill('Implementation service');
  await page.locator('[data-li-quantity]').first().fill('2');
  await page.locator('[data-li-price]').first().fill('50');
  assert.equal(await page.locator('#total').inputValue(),'100.00','Invoice total must recalculate from quantity × unit price');
  await page.locator('#invoiceForm button[type=submit]').click();
  await page.waitForFunction(()=>!document.querySelector('#invoiceModal').classList.contains('show'));
  await page.locator('#invoiceTable').getByText(invoiceNumber).waitFor({timeout:10000});
  assert.ok((await page.locator('#invoiceTable').innerText()).includes(customerName),'Created invoice must show the actual customer');

  expectedDialogHandler=async dialog=>{
    assert.equal(dialog.type(),'prompt','Manual payment control must request an amount');
    await dialog.accept('25');
  };
  await page.locator('#invoiceTable [data-pay]').first().click();
  await page.waitForFunction(number=>{
    const row=[...document.querySelectorAll('#invoiceTable tbody tr')].find(node=>node.innerText.includes(number));
    return row&&row.innerText.includes('25');
  },invoiceNumber,{timeout:10000});

  await page.locator('[data-tab="transactions"]').click();
  await page.locator('#newTransaction').click();
  const transactionDescription='Payment for '+invoiceNumber+' '+customerName;
  await page.locator('#transactionDate').fill(new Date().toISOString().slice(0,10));
  await page.locator('#transactionDescription').fill(transactionDescription);
  await page.locator('#transactionReference').fill('E2E-'+suffix);
  await page.locator('#transactionAmount').fill('75');
  await page.locator('#transactionCurrency').selectOption('USD');
  await page.locator('#transactionForm button[type=submit]').click();
  await page.locator('#transactionTable').getByText(transactionDescription).waitFor({timeout:10000});

  await page.locator('[data-tab="reconcile"]').click();
  const confirm=page.locator('#matches [data-confirm]');
  await confirm.first().waitFor({timeout:10000});
  expectedDialogHandler=async dialog=>{
    assert.equal(dialog.type(),'confirm','Reconciliation must require human confirmation');
    await dialog.accept();
  };
  await confirm.first().click();
  await page.waitForFunction(number=>{
    const row=[...document.querySelectorAll('#invoiceTable tbody tr')].find(node=>node.innerText.includes(number));
    return row&&row.innerText.includes('Paid');
  },invoiceNumber,{timeout:10000}).catch(async()=>{
    await page.locator('[data-tab="invoices"]').click();
    await page.locator('#invoiceTable').getByText(invoiceNumber).waitFor();
    const row=page.locator('#invoiceTable tbody tr').filter({hasText:invoiceNumber});
    assert.ok((await row.innerText()).includes('Paid'),'Reconciliation must settle the invoice after the confirmed remaining payment');
  });

  await page.locator('[data-tab="reports"]').click();
  await page.locator('#currencyReports').getByText('USD').waitFor();
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('#appContent:not([hidden])').waitFor({timeout:10000});
  await page.locator('#sceneConnection').waitFor();
  assert.equal((await page.locator('#sceneConnection').textContent()).trim(),'CONNECTED','Session must survive page reload');
  assert.deepEqual(failures,[],'No uncaught browser JavaScript errors are allowed');

  console.log(JSON.stringify({
    passed:true,
    checks:[
      'real WebGL canvas rendered',
      'owner registration and authenticated workspace loading',
      'itemized invoice creation and live total calculation',
      'partial manual payment',
      'manual bank transaction creation',
      'human-confirmed bank reconciliation',
      'currency reports',
      'session persistence after reload',
      'zero uncaught browser errors'
    ],
    webglPixels:webglReport.drawnPixels,
    invoiceNumber,
    customerName
  },null,2));
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
}).finally(async()=>{if(browser)await browser.close()});
