const {chromium}=require('playwright-core');
(async()=>{
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await (await b.newContext({viewport:{width:390,height:844},locale:'ar'})).newPage();
  const errors=[]; page.on('pageerror',e=>errors.push('pageerror: '+e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push('console: '+m.text().slice(0,140));});
  await page.goto('https://xmetalsyria.github.io/admin/',{waitUntil:'load'});
  await page.waitForTimeout(5000);
  await page.click('#toolbarMenuButton'); await page.waitForTimeout(300);
  await page.click('#accountLogoutButton'); await page.waitForTimeout(400);
  await page.fill('#email',process.env.XM_TEST_EMAIL); await page.fill('#password',process.env.XM_TEST_PASS);
  await page.click('#loginForm button[type="submit"]');
  for(let i=0;i<30;i++){ await page.waitForTimeout(700); const s=await page.evaluate(()=>window.XMetalLocalSync.status().state); if(s==='synced') break; }
  await page.click('#recordsButton'); await page.waitForTimeout(1500);
  await page.screenshot({path:'shots/idx-1-sales.png'});
  const salesText=(await page.evaluate(()=>document.querySelector('#historyModal').innerText)).slice(0,180);
  await page.click('[data-records-tab="operations"]'); await page.waitForTimeout(2500);
  await page.screenshot({path:'shots/idx-2-operations.png'});
  const opsText=(await page.evaluate(()=>document.querySelector('#historyModal').innerText)).slice(0,200);
  await page.click('[data-records-tab="invoices"]'); await page.waitForTimeout(2500);
  await page.screenshot({path:'shots/idx-3-invoices.png'});
  const invText=(await page.evaluate(()=>document.querySelector('#historyModal').innerText)).slice(0,200);
  console.log('SALES:', salesText.replace(/\n/g,' | '));
  console.log('OPS:', opsText.replace(/\n/g,' | '));
  console.log('INVOICES:', invText.replace(/\n/g,' | '));
  console.log('ERRORS', errors.slice(0,6));
  await b.close(); process.exit(0);
})();
