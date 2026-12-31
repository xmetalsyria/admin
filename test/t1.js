const {chromium}=require('playwright-core');
const {serve}=require('./serve');
(async()=>{
  const s=await serve(8099);
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const ctx=await b.newContext({viewport:{width:390,height:844},locale:'ar',permissions:[]});
  const page=await ctx.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push('pageerror: '+e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push('console: '+m.text().slice(0,200));});
  await page.goto('http://localhost:8099/index.html',{waitUntil:'load'});
  await page.waitForTimeout(6000);
  const state=await page.evaluate(()=>({
    loginHidden: document.getElementById('loginScreen').hidden,
    appHidden: document.getElementById('appShell').hidden,
    splashReady: document.getElementById('splashScreen').className,
    uid: window.firebaseAuth && window.firebaseAuth.currentUser ? 'firebase-user' : 'none',
    hasSync: !!window.XMetalLocalSync,
    menuLabel: (document.querySelector('#accountLogoutButton span')||{}).textContent,
    products: (document.querySelectorAll('#productList .product-card, .product-card').length),
    bodyText: document.body.innerText.slice(0,300)
  }));
  console.log(JSON.stringify(state,null,1));
  console.log('ERRORS:', errors.slice(0,10));
  await page.screenshot({path:'/workspace/xm/test/shots/t1-boot.png',fullPage:false});
  await b.close(); s.close();
})();
