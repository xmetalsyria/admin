const {chromium}=require('playwright-core');
const EMAIL=process.env.XM_NEW_EMAIL, PASS='TestSync2026x';
(async()=>{
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await (await b.newContext({viewport:{width:1280,height:800},locale:'ar'})).newPage();
  const errors=[]; page.on('pageerror',e=>errors.push('pageerror: '+e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push('console: '+m.text().slice(0,150));});
  await page.goto('https://xmetalsyria.github.io/admin/',{waitUntil:'load'});
  await page.waitForTimeout(6000);
  // device data before creating the account
  await page.evaluate(async()=>{
    const uid=localStorage.getItem('idaraLocalDeviceUid:profit-zone-e03c6');
    const col=window.XMetalGuestLocalStore.forUser(uid).collection('users').doc(uid).collection('items');
    const now=Date.now();
    await col.doc('new-1').set({name:'زيت محرك 10W40',salePrice:22,quantity:9,updatedAt:now});
    await col.doc('new-2').set({name:'بطارية 12 فولت',salePrice:45,quantity:3,updatedAt:now});
  });
  await page.waitForTimeout(1200);
  await page.click('#toolbarMenuButton'); await page.waitForTimeout(400);
  await page.click('#accountLogoutButton'); await page.waitForTimeout(600);
  await page.click('#showRegisterButton'); await page.waitForTimeout(400);
  await page.fill('#registerName','اختبار');
  await page.fill('#registerPhone','0900000000');
  await page.fill('#registerEmail', EMAIL);
  await page.fill('#registerPassword', PASS);
  await page.fill('#registerPasswordConfirm', PASS);
  await page.check('#registerPrivacyConsent');
  await page.click('#registerForm button[type="submit"]');
  let state='';
  for(let i=0;i<40;i++){ await page.waitForTimeout(700); state=await page.evaluate(()=>window.XMetalLocalSync.status().state); if(state==='synced') break; }
  const out=await page.evaluate(async()=>{
    const user=window.firebaseAuth.currentUser;
    const r={uid:user&&user.uid, signedIn:!!user, menuLabel:(document.querySelector('#accountLogoutButton span')||{}).textContent,
      syncLine:(document.getElementById('syncStatusLine')||{}).textContent, status:window.XMetalLocalSync.status(),
      dialogShown: !document.getElementById('mergeDataModal').hidden};
    if(user){
      const cloud=await window.getFirebaseDb().collection('users').doc(user.uid).collection('items').get();
      r.cloudItems=cloud.docs.map(d=>d.data().name);
    }
    return r;
  });
  console.log('AFTER SIGNUP', JSON.stringify(out,null,1));
  await page.screenshot({path:'shots/live-5-new-account.png'});
  // clean up: remove data then the account
  const cleanup=await page.evaluate(async()=>{
    const user=window.firebaseAuth.currentUser;
    const db=window.getFirebaseDb();
    for(const c of ['items','categories','sales','activityLog','settings','stats','currencySettings','categorySettings']){
      const snap=await db.collection('users').doc(user.uid).collection(c).get();
      for(const d of snap.docs) await db.collection('users').doc(user.uid).collection(c).doc(d.id).delete();
    }
    await db.collection('users').doc(user.uid).delete().catch(()=>{});
    try{ await user.delete(); return 'account deleted'; }catch(e){ return 'delete failed: '+e.code; }
  });
  console.log('CLEANUP', cleanup);
  await page.waitForTimeout(2000);
  console.log('ERRORS', errors.slice(0,8));
  await b.close(); process.exit(0);
})();
