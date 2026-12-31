const {chromium}=require('playwright-core');
const {serve}=require('./serve');
const EMAIL = process.env.XM_TEST_EMAIL;
const PASS = process.env.XM_TEST_PASS;
(async()=>{
  const s=await serve(8099);
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const ctx=await b.newContext({viewport:{width:390,height:844},locale:'ar'});
  const page=await ctx.newPage();
  const errors=[]; page.on('pageerror',e=>errors.push('pageerror: '+e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push('console: '+m.text().slice(0,200));});
  await page.goto('http://localhost:8099/index.html',{waitUntil:'load'});
  await page.waitForTimeout(5000);

  await page.evaluate(async()=>{
    const uid = localStorage.getItem('idaraLocalDeviceUid:profit-zone-e03c6');
    const store = window.XMetalGuestLocalStore.forUser(uid);
    const col = store.collection('users').doc(uid).collection('items');
    const now = Date.now();
    await col.doc('loc-1').set({name:'زيت محرك 20W50', salePrice:25, quantity:12, updatedAt:now, category:'زيوت'});
    await col.doc('loc-2').set({name:'فلتر هواء', salePrice:8, quantity:4, updatedAt:now, category:'فلاتر'});
    await col.doc('loc-3').set({name:'شمعة إشعال', salePrice:3.5, quantity:6, updatedAt:now, category:'كهرباء'});
  });
  await page.waitForTimeout(1500);

  await page.click('#toolbarMenuButton');
  await page.waitForTimeout(400);
  await page.click('#accountLogoutButton');
  await page.waitForTimeout(600);
  await page.click('#showRegisterButton');
  await page.waitForTimeout(400);
  await page.fill('#registerName','إبراهيم');
  await page.fill('#registerPhone','0999999999');
  await page.fill('#registerEmail', EMAIL);
  await page.fill('#registerPassword', PASS);
  await page.fill('#registerPasswordConfirm', PASS);
  await page.check('#registerPrivacyConsent');
  await page.screenshot({path:'shots/t3-register.png'});
  await page.click('#registerForm button[type="submit"]');
  await page.waitForTimeout(12000);

  const info = await page.evaluate(async()=>{
    const user = window.firebaseAuth && window.firebaseAuth.currentUser;
    const out = {uid: user && user.uid, email: user && user.email, anonymous: user && user.isAnonymous,
      loginHidden: document.getElementById('loginScreen').hidden,
      appVisible: !document.getElementById('appShell').hidden,
      menuLabel: (document.querySelector('#accountLogoutButton span')||{}).textContent,
      syncLine: (document.getElementById('syncStatusLine')||{}).textContent,
      syncLineHidden: (document.getElementById('syncStatusLine')||{}).hidden,
      cards: document.querySelectorAll('.product-card').length,
      syncStatus: window.XMetalLocalSync && window.XMetalLocalSync.status()};
    try {
      const db = window.getFirebaseDb();
      const snap = await db.collection('users').doc(user.uid).collection('items').get();
      out.cloudItems = snap.docs.map(d=>d.id+'='+(d.data().name||''));
      const dev = await window.XMetalGuestLocalStore.forUser(localStorage.getItem('idaraLocalDeviceUid:profit-zone-e03c6')).collection('users').doc(localStorage.getItem('idaraLocalDeviceUid:profit-zone-e03c6')).collection('items').get();
      out.localItems = dev.docs.length;
    } catch(e) { out.readError = e.message; }
    return out;
  });
  console.log(JSON.stringify(info,null,1));
  await page.screenshot({path:'shots/t3-after-signup.png'});
  await page.click('#toolbarMenuButton');
  await page.waitForTimeout(500);
  await page.screenshot({path:'shots/t3-menu-signedin.png'});
  console.log('ERRORS', errors.slice(0,10));
  await b.close(); s.close();
})();
