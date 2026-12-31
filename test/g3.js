const {chromium}=require('playwright-core');
(async()=>{
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true});
  const page=await b.newPage({viewport:{width:390,height:844}});
  page.on('dialog',d=>d.accept());
  await page.goto('https://xmetalsyria.github.io/admin/',{waitUntil:'load'});
  await page.waitForTimeout(6000);
  await page.click('#addProductButton'); await page.waitForTimeout(1200);
  const btns=await page.evaluate(()=>{const m=document.getElementById('locationEditModal'); return m?[...m.querySelectorAll('button')].filter(x=>x.offsetParent!==null).map(x=>({id:x.id,cls:x.className.slice(0,30),t:(x.textContent||'').trim().slice(0,24)})):null;});
  console.log('BTNS', JSON.stringify(btns).slice(0,600));
  await b.close(); process.exit(0);
})();
