const {chromium}=require('playwright-core');
(async()=>{
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await (await b.newContext({viewport:{width:390,height:844},locale:'ar'})).newPage();
  const errors=[]; page.on('pageerror',e=>errors.push('pageerror: '+e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push('console: '+m.text().slice(0,150));});
  await page.goto('https://xmetalsyria.github.io/admin/',{waitUntil:'load'});
  await page.waitForTimeout(7000);
  const boot=await page.evaluate(()=>({
    url: location.href,
    loginHidden: document.getElementById('loginScreen').hidden,
    appVisible: !document.getElementById('appShell').hidden,
    menuLabel: (document.querySelector('#accountLogoutButton span')||{}).textContent,
    hasSync: !!window.XMetalLocalSync,
    emptyText: document.body.innerText.includes('لا توجد منتجات متاحة')
  }));
  console.log('BOOT', JSON.stringify(boot));
  await page.screenshot({path:'shots/live-1-boot.png'});
  await page.click('#toolbarMenuButton'); await page.waitForTimeout(500);
  await page.screenshot({path:'shots/live-2-menu.png'});
  await page.click('#accountLogoutButton'); await page.waitForTimeout(700);
  await page.screenshot({path:'shots/live-3-signin.png'});
  await page.fill('#email', process.env.XM_TEST_EMAIL);
  await page.fill('#password', process.env.XM_TEST_PASS);
  await page.click('#loginForm button[type="submit"]');
  for(let i=0;i<40;i++){ await page.waitForTimeout(700); const st=await page.evaluate(()=>window.XMetalLocalSync.status().state); if(st==='synced') break; }
  const after=await page.evaluate(async()=>{
    const uid=localStorage.getItem('idaraLocalDeviceUid:profit-zone-e03c6');
    const local=await window.XMetalGuestLocalStore.forUser(uid).collection('users').doc(uid).collection('items').get();
    const cloud=await window.getFirebaseDb().collection('users').doc(window.firebaseAuth.currentUser.uid).collection('items').get();
    return {signedIn: !!window.firebaseAuth.currentUser, localItems: local.size, cloudItems: cloud.size,
      menuLabel: (document.querySelector('#accountLogoutButton span')||{}).textContent,
      syncLine: (document.getElementById('syncStatusLine')||{}).textContent,
      status: window.XMetalLocalSync.status()};
  });
  console.log('SIGNED IN', JSON.stringify(after));
  await page.screenshot({path:'shots/live-4-synced.png'});
  console.log('ERRORS', errors.slice(0,8));
  await b.close(); process.exit(0);
})();
