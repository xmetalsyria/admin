const {chromium}=require('playwright-core');
const {serve}=require('./serve');
(async()=>{
  const s=await serve(8099);
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await (await b.newContext({viewport:{width:390,height:844},locale:'ar'})).newPage();
  await page.goto('http://localhost:8099/index.html',{waitUntil:'load'});
  await page.waitForTimeout(4000);
  await page.click('#addProductButton'); await page.waitForTimeout(800);
  await page.fill('#adminProductName','زيت فرامل DOT4');
  await page.fill('#adminSalePrice','12');
  await page.fill('#adminQuantity','7');
  await page.waitForTimeout(500);
  const info=await page.evaluate(()=>{
    const btn=document.querySelector('#locationEditForm .location-edit-save');
    return {disabled: btn && btn.disabled, text: btn && btn.textContent, err: (document.querySelector('#locationEditError')||{}).textContent};
  });
  console.log('BTN', JSON.stringify(info));
  await page.evaluate(()=>{ const b=document.querySelector('#locationEditForm .location-edit-save'); b.disabled=false; b.click(); });
  await page.waitForTimeout(3000);
  const after=await page.evaluate(()=>({cards:document.querySelectorAll('.product-card').length, err:(document.querySelector('#locationEditError')||{}).textContent, body:document.body.innerText.slice(0,200)}));
  console.log('AFTER', JSON.stringify(after));
  await page.screenshot({path:'shots/t9-after-add.png'});
  await b.close(); s.close(); process.exit(0);
})();
