const {chromium}=require('playwright-core');
(async()=>{
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await (await b.newContext({viewport:{width:390,height:844},locale:'ar'})).newPage();
  const errors=[]; page.on('pageerror',e=>errors.push('pageerror: '+e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push('console: '+m.text().slice(0,140));});
  await page.goto('https://xmetalsyria.github.io/admin/',{waitUntil:'load'});
  await page.waitForTimeout(6000);
  const has=await page.evaluate(()=>({customers: !!window.XMetalCustomers, src:[...document.querySelectorAll('script[src]')].map(s=>s.getAttribute('src')).filter(s=>s.includes('customers'))}));
  console.log('MODULE', JSON.stringify(has));
  // sign in as test account
  await page.click('#toolbarMenuButton'); await page.waitForTimeout(400);
  await page.click('#accountLogoutButton'); await page.waitForTimeout(500);
  await page.fill('#email','test@xmetal.com'); await page.fill('#password','123456');
  await page.click('#loginForm button[type="submit"]');
  for(let i=0;i<40;i++){ await page.waitForTimeout(700);
    const st=await page.evaluate(()=>window.XMetalLocalSync?window.XMetalLocalSync.status().state:'');
    if(st==='synced') break; }
  await page.waitForTimeout(1500);
  const menuHidden=await page.evaluate(()=>document.getElementById('toolbarMenu').hidden);
  if(menuHidden){ await page.click('#toolbarMenuButton'); await page.waitForTimeout(400); }
  const menu=await page.evaluate(()=>!!document.getElementById('xmMenuCustomers'));
  await page.click('#xmMenuCustomers'); await page.waitForTimeout(1800);
  const st=await page.evaluate(()=>({cards:document.querySelectorAll('#xmCustomerCards [data-customer]').length, stats:document.getElementById('xmCustomerStats').textContent.replace(/\s+/g,' ').trim().slice(0,60)}));
  await page.screenshot({path:'shots/live-customers.png'});
  console.log('LIVE', JSON.stringify({menu,cards:st.cards,stats:st.stats}));
  console.log('ERRORS', errors.slice(0,5));
  await b.close(); process.exit(0);
})();
