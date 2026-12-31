const {chromium}=require('playwright-core');
(async()=>{
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true});
  const page=await b.newPage({viewport:{width:390,height:844}});
  const errors=[]; page.on('pageerror',e=>errors.push(String(e).slice(0,140)));
  page.on('console',m=>{const t=m.text(); if(/DBG_ENTRY/.test(t)) console.log(t.slice(0,240));});
  await page.goto('http://localhost:8175/index.html',{waitUntil:'load'}); await page.waitForTimeout(7000);
  await page.click('#addProductButton'); await page.waitForTimeout(1200);
  await page.fill('#adminProductName','بطارية 12V'); await page.fill('#adminPurchasePrice','100');
  await page.fill('#adminSalePrice','150'); await page.fill('#adminQuantity','20');
  await page.evaluate(()=>{const m=document.getElementById('locationEditModal'); const btn=[...m.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='حفظ'); if(btn) btn.click();});
  await page.waitForTimeout(2000);
  await page.evaluate(()=>document.querySelectorAll('.below-cost-warning-global').forEach(n=>n.remove()));
  await page.evaluate(()=>document.getElementById('toolbarMenuButton').click()); await page.waitForTimeout(400);
  await page.evaluate(()=>document.getElementById('inventoryCountButton').click()); await page.waitForTimeout(6000);
  const frame=page.frames().find(f=>/inventory-count/.test(f.url()));
  if(!frame){ console.log('NO_FRAME'); await b.close(); process.exit(0); }
  await frame.evaluate(()=>{const b=document.getElementById('inventoryStartButton'); if(b) b.click();});
  await page.waitForTimeout(6000);
  const txt=await frame.evaluate(()=>document.body.innerText.replace(/\s+/g,' ').slice(0,300));
  console.log('SESSION', txt.slice(0,300));
  console.log('DELETED_FLAG', /حُذف المنتج/.test(txt));
  await page.screenshot({path:'shots/apk-count-fixed.png'});
  console.log('ERRORS', errors.slice(0,3)); await b.close(); process.exit(0);
})();
