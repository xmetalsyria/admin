const {chromium}=require('playwright-core');
(async()=>{
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await (await b.newContext({viewport:{width:390,height:844},locale:'ar'})).newPage();
  const errors=[]; page.on('pageerror',e=>errors.push(e.message));
  await page.goto('https://xmetalsyria.github.io/admin/',{waitUntil:'load'});
  await page.waitForTimeout(4000);
  await page.evaluate(async()=>{
    const uid=localStorage.getItem('idaraLocalDeviceUid:profit-zone-e03c6');
    const col=window.XMetalGuestLocalStore.forUser(uid).collection('users').doc(uid).collection('items');
    await col.doc('d1').set({name:'صنف جهاز 1',salePrice:10,quantity:5,updatedAt:Date.now()});
    await col.doc('d2').set({name:'صنف جهاز 2',salePrice:11,quantity:6,updatedAt:Date.now()});
  });
  await page.waitForTimeout(1000);
  await page.click('#toolbarMenuButton'); await page.waitForTimeout(300);
  await page.click('#accountLogoutButton'); await page.waitForTimeout(400);
  await page.fill('#email',process.env.XM_TEST_EMAIL); await page.fill('#password',process.env.XM_TEST_PASS);
  await page.click('#loginForm button[type="submit"]');
  let dlg=false;
  for(let i=0;i<25;i++){ await page.waitForTimeout(700); dlg=await page.evaluate(()=>!document.getElementById('mergeDataModal').hidden); if(dlg) break; }
  const info=await page.evaluate(()=>({dlg:!document.getElementById('mergeDataModal').hidden,
    device:document.getElementById('mergeDeviceSummary').textContent,
    account:document.getElementById('mergeAccountSummary').textContent}));
  console.log('MERGE DIALOG', JSON.stringify(info));
  await page.screenshot({path:'shots/t15-merge.png'});
  console.log('ERRORS', errors.slice(0,5));
  await b.close(); process.exit(0);
})();
