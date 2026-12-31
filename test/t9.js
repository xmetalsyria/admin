const {chromium}=require('playwright-core');
const {serve}=require('./serve');
(async()=>{
  const s=await serve(8099);
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await (await b.newContext({viewport:{width:390,height:844},locale:'ar'})).newPage();
  const errors=[]; page.on('pageerror',e=>errors.push('pageerror: '+e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push('console: '+m.text().slice(0,160));});
  await page.goto('http://localhost:8099/index.html',{waitUntil:'load'});
  await page.waitForTimeout(4500);
  // add a product through the real UI
  await page.click('#addProductButton');
  await page.waitForTimeout(900);
  await page.fill('#adminProductName','زيت فرامل DOT4');
  await page.fill('#adminSalePrice','12');
  await page.fill('#adminQuantity','7');

  await page.screenshot({path:'shots/t9-add-form.png'});
  const submitSel = '#locationEditForm .location-edit-save:not(.location-edit-save-another)';
  await page.click(submitSel);
  await page.waitForTimeout(2500);
  const afterAdd = await page.evaluate(()=>({
    cards: document.querySelectorAll('.product-card').length,
    total: (document.querySelector('#totalProductsCount')||{}).textContent || document.body.innerText.match(/\d+/g).slice(0,4)
  }));
  console.log('AFTER ADD', JSON.stringify(afterAdd));
  await page.screenshot({path:'shots/t9-after-add.png'});
  // records tab
  await page.click('#recordsButton');
  await page.waitForTimeout(1200);
  await page.screenshot({path:'shots/t9-records.png'});
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  // settings modal: backup tab must be hidden in local mode
  await page.click('#toolbarMenuButton'); await page.waitForTimeout(300);
  await page.click('#settingsButton'); await page.waitForTimeout(800);
  const settings = await page.evaluate(()=>({
    backupTabHidden: document.getElementById('settingsBackupTab').hidden,
    trialBannerHidden: document.getElementById('guestTrialNotice').hidden
  }));
  console.log('SETTINGS', JSON.stringify(settings));
  await page.screenshot({path:'shots/t9-settings.png'});
  console.log('ERRORS', errors.slice(0,8));
  await b.close(); s.close(); process.exit(0);
})();
