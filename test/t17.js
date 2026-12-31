const {chromium}=require('playwright-core');
const EMAIL=process.env.XM_NEW_EMAIL;
(async()=>{
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await (await b.newContext({viewport:{width:390,height:844},locale:'ar'})).newPage();
  await page.goto('http://localhost:8099/index.html',{waitUntil:'load'});
  await page.waitForTimeout(4000);
  await page.evaluate(async()=>{
    const uid=localStorage.getItem('idaraLocalDeviceUid:profit-zone-e03c6');
    const col=window.XMetalGuestLocalStore.forUser(uid).collection('users').doc(uid).collection('items');
    await col.doc('n1').set({name:'صنف 1',salePrice:10,quantity:5,updatedAt:Date.now()});
  });
  await page.waitForTimeout(800);
  await page.click('#toolbarMenuButton'); await page.waitForTimeout(300);
  await page.click('#accountLogoutButton'); await page.waitForTimeout(400);
  await page.click('#showRegisterButton'); await page.waitForTimeout(300);
  await page.fill('#registerName','اختبار'); await page.fill('#registerPhone','0900000001');
  await page.fill('#registerEmail',EMAIL); await page.fill('#registerPassword','TestSync2026x');
  await page.fill('#registerPasswordConfirm','TestSync2026x');
  await page.check('#registerPrivacyConsent');
  await page.click('#registerForm button[type="submit"]');
  await page.waitForTimeout(8000);
  const dump=await page.evaluate(async()=>{
    const u=window.firebaseAuth.currentUser; if(!u) return {err:'no user'};
    const db=window.getFirebaseDb(); const out={uid:u.uid, cols:{}};
    for(const c of ['items','sales','categories','activityLog','settings','stats','purchaseInvoices','purchaseOrders']){
      const s=await db.collection('users').doc(u.uid).collection(c).get();
      out.cols[c]=s.docs.map(d=>({id:d.id, keys:Object.keys(d.data()).slice(0,8), type:d.data().type||null, saleId:!!d.data().saleId}));
    }
    out.dialog=!document.getElementById('mergeDataModal').hidden;
    out.inspect=await window.XMetalLocalSync.inspect().catch(e=>({err:e.message}));
    return out;
  });
  console.log(JSON.stringify(dump,null,1).slice(0,2500));
  // cleanup
  const c=await page.evaluate(async()=>{
    const u=window.firebaseAuth.currentUser, db=window.getFirebaseDb();
    for(const c of ['items','sales','categories','activityLog','settings','stats','purchaseInvoices','purchaseOrders','currencySettings','categorySettings']){
      const s=await db.collection('users').doc(u.uid).collection(c).get();
      for(const d of s.docs) await db.collection('users').doc(u.uid).collection(c).doc(d.id).delete();
    }
    try{ await u.delete(); return 'deleted'; }catch(e){ return 'del fail '+e.code; }
  });
  console.log('CLEANUP',c);
  await b.close(); process.exit(0);
})();
