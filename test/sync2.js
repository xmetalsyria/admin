const {chromium}=require('playwright-core');
const URL='https://xmetalsyria.github.io/admin/';
async function signIn(page){
  await page.click('#toolbarMenuButton'); await page.waitForTimeout(400);
  await page.click('#accountLogoutButton'); await page.waitForTimeout(500);
  await page.fill('#email','test@xmetal.com'); await page.fill('#password','123456');
  await page.click('#loginForm button[type="submit"]');
  for(let i=0;i<40;i++){ await page.waitForTimeout(700);
    const st=await page.evaluate(()=>window.XMetalLocalSync?window.XMetalLocalSync.status().state:'');
    if(st==='synced') break; }
  await page.waitForTimeout(1500);
}
(async()=>{
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const ctxA=await b.newContext({viewport:{width:390,height:844},locale:'ar',serviceWorkers:'block'});
  const ctxB=await b.newContext({viewport:{width:390,height:844},locale:'ar',serviceWorkers:'block'});
  const A=await ctxA.newPage(), B=await ctxB.newPage();
  const errs=[]; A.on('pageerror',e=>errs.push('A: '+e.message)); B.on('pageerror',e=>errs.push('B: '+e.message));
  await A.goto(URL,{waitUntil:'load'}); await B.goto(URL,{waitUntil:'load'});
  await A.waitForTimeout(5000); await B.waitForTimeout(3000);
  await signIn(A); await signIn(B);
  const cid=(await A.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  const beforeB=await B.evaluate(()=>JSON.stringify(window.XMetalCustomers.totals()));
  // A records a payment of 10
  await A.evaluate(()=>document.getElementById('toolbarMenuButton').click()); await A.waitForTimeout(400);
  await A.click('#xmMenuCustomers'); await A.waitForTimeout(1200);
  await A.click(`#xmCustomerCards [data-customer="${cid}"]`); await A.waitForTimeout(1200);
  await A.click('#customerDetailModal [data-xm-pay]'); await A.waitForTimeout(800);
  await A.fill('#xmPaymentAmount','10'); await A.click('#xmPaymentForm button[type="submit"]'); await A.waitForTimeout(3500);
  // B refresh view
  await B.waitForTimeout(1500);
  await B.click('#toolbarMenuButton'); await B.waitForTimeout(400);
  await B.click('#xmMenuCustomers'); await B.waitForTimeout(2500);
  const afterB=await B.evaluate(()=>({totals:window.XMetalCustomers.totals(), card:document.querySelector('#xmCustomerCards [data-customer]').textContent.replace(/\s+/g,' ').trim().slice(0,80)}));
  const afterA=await A.evaluate(()=>({totals:window.XMetalCustomers.totals()}));
  console.log('A TOTALS', JSON.stringify(afterA.totals));
  console.log('B BEFORE', beforeB);
  console.log('B AFTER', JSON.stringify(afterB));
  console.log('SYNC OK', afterA.totals.totalPaid===afterB.totals.totalPaid && afterB.totals.totalPaid===45+10);
  console.log('ERRORS', errs.slice(0,4));
  await b.close(); process.exit(0);
})();
