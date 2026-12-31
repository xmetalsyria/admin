const {chromium}=require('playwright-core');
const URL='https://xmetalsyria.github.io/admin/';
const out=[]; const push=(n,ok,x)=>out.push([n,ok,x||'']);
async function addProduct(page,name,buy,sell,qty){
  await page.click('#addProductButton'); await page.waitForTimeout(1100);
  await page.fill('#adminProductName',name);
  await page.fill('#adminPurchasePrice',String(buy));
  await page.fill('#adminSalePrice',String(sell));
  await page.fill('#adminQuantity',String(qty));
  await page.evaluate(()=>{const m=document.getElementById('locationEditModal'); const b=[...m.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='حفظ'); if(b) b.click();});
  await page.waitForTimeout(2000);
  await page.evaluate(()=>{const w=document.querySelector('.below-cost-confirm-save'); if(w) w.click();});
  await page.waitForTimeout(1200);
  await page.evaluate(()=>document.querySelectorAll('.below-cost-warning-global').forEach(n=>n.remove()));
}
(async()=>{
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true});
  const page=await b.newPage({viewport:{width:390,height:844}});
  page.on('dialog',d=>d.accept());
  const errors=[]; page.on('pageerror',e=>errors.push(String(e).slice(0,140)));
  await page.goto(URL,{waitUntil:'load'}); await page.waitForTimeout(6000);
  await addProduct(page,'بطارية 12V',100,150,20);
  await addProduct(page,'شاحن سريع',50,80,10);
  const items=await page.evaluate(()=>[...document.querySelectorAll('[data-sell-item]')].map(x=>x.getAttribute('data-sell-item')));
  push('إضافة منتجين في الوضع المحلي', items.length>=2, 'items='+items.length);
  await page.screenshot({path:'shots/g-home.png'});
  // customer
  await page.evaluate(()=>document.getElementById('toolbarMenuButton').click()); await page.waitForTimeout(500);
  await page.evaluate(()=>document.getElementById('xmMenuCustomers').click()); await page.waitForTimeout(1200);
  await page.click('#xmAddCustomer'); await page.waitForTimeout(800);
  await page.fill('#xmCustomerName','أحمد العلي');
  await page.fill('#xmCustomerPhone','0992077342');
  const addr=await page.$('#xmCustomerAddress'); if(addr) await page.fill('#xmCustomerAddress','بصرى الشام');
  await page.evaluate(()=>{const f=document.getElementById('xmCustomerForm'); f.requestSubmit?f.requestSubmit():f.querySelector('button[type="submit"]').click();});
  await page.waitForTimeout(1600);
  const custs=await page.evaluate(()=>window.XMetalCustomers.customers().map(c=>c.name));
  push('إضافة زبون', custs.includes('أحمد العلي'), JSON.stringify(custs));
  await page.screenshot({path:'shots/g-customers-empty.png'});
  console.log('RESULTS'); out.forEach(r=>console.log(' •',r[0],'|',r[1]?'PASS':'FAIL','|',String(r[2]).slice(0,200)));
  console.log('ERRORS', errors.slice(0,4));
  await b.close(); process.exit(0);
})();
