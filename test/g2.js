const {chromium}=require('playwright-core');
(async()=>{
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true});
  const page=await b.newPage({viewport:{width:390,height:844}});
  page.on('dialog',d=>d.accept());
  await page.goto('https://xmetalsyria.github.io/admin/',{waitUntil:'load'});
  await page.waitForTimeout(6000);
  const mode=await page.evaluate(()=>({local: window.xmetalContext && window.xmetalContext.isLocalOnly ? window.xmetalContext.isLocalOnly() : 'n/a',
    uid: window.xmetalContext && window.xmetalContext.uid ? window.xmetalContext.uid() : '',
    guestBanner: document.getElementById('guestTrialNotice') ? !document.getElementById('guestTrialNotice').hidden : 'missing'}));
  console.log('MODE', JSON.stringify(mode));
  // add a product through the UI
  await page.click('#addProductButton'); await page.waitForTimeout(1200);
  const ids=await page.evaluate(()=>[...document.querySelectorAll('input,select,textarea')].filter(e=>e.offsetParent!==null).map(e=>({id:e.id,type:e.type,ph:e.placeholder})));
  console.log('FIELDS', JSON.stringify(ids).slice(0,500));
  await page.screenshot({path:'shots/guest-addproduct.png'});
  await b.close(); process.exit(0);
})();
