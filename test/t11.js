const {chromium}=require('playwright-core');
const {serve}=require('./serve');
(async()=>{
  const s=await serve(8099);
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await (await b.newContext({viewport:{width:390,height:844},locale:'ar'})).newPage();
  const errors=[]; page.on('pageerror',e=>errors.push('pageerror: '+e.message));
  await page.goto('http://localhost:8099/index.html',{waitUntil:'load'});
  await page.waitForTimeout(4000);
  await page.evaluate(async()=>{
    const uid=localStorage.getItem('idaraLocalDeviceUid:profit-zone-e03c6');
    await window.XMetalGuestLocalStore.forUser(uid).collection('users').doc(uid).collection('items').doc('local-only-1').set({name:'صنف محلي فقط',salePrice:5,quantity:2,updatedAt:Date.now()});
  });
  await page.click('#toolbarMenuButton'); await page.waitForTimeout(300);
  await page.click('#accountLogoutButton'); await page.waitForTimeout(400);
  await page.fill('#email',process.env.XM_TEST_EMAIL); await page.fill('#password',process.env.XM_TEST_PASS);
  await page.click('#loginForm button[type="submit"]');
  let dlg=false;
  for(let i=0;i<30;i++){ await page.waitForTimeout(700); dlg=await page.evaluate(()=>!document.getElementById('mergeDataModal').hidden); if(dlg) break; }
  console.log('DIALOG', dlg);
  if(dlg){ await page.click('#mergeUseAccount'); }
  for(let i=0;i<30;i++){ await page.waitForTimeout(700); const st=await page.evaluate(()=>window.XMetalLocalSync.status().state); if(st==='synced') break; }
  const cleanup=await page.evaluate(async()=>{
    const uid=window.firebaseAuth.currentUser.uid;
    const col=window.getFirebaseDb().collection('users').doc(uid).collection('activityLog');
    const snap=await col.get();
    const ids=snap.docs.map(d=>d.id).filter(id=>id.indexOf('sync-probe-')===0);
    for(const id of ids) await col.doc(id).delete();
    const after=await col.get();
    const items=await window.getFirebaseDb().collection('users').doc(uid).collection('items').get();
    return {removedProbes: ids, itemsInCloud: items.size};
  });
  console.log('CLEANUP', JSON.stringify(cleanup));
  // sign out
  await page.click('#toolbarMenuButton'); await page.waitForTimeout(500);
  await page.click('#accountLogoutButton'); await page.waitForTimeout(7000);
  const out=await page.evaluate(()=>({
    firebaseUid: window.firebaseAuth.currentUser ? window.firebaseAuth.currentUser.uid : null,
    appVisible: !document.getElementById('appShell').hidden,
    loginHidden: document.getElementById('loginScreen').hidden,
    menuLabel: (document.querySelector('#accountLogoutButton span')||{}).textContent,
    cards: document.querySelectorAll('.product-card').length,
    firstCard: (document.querySelector('.product-card .product-name, .product-card h3')||{}).textContent
  }));
  console.log('SIGNED OUT', JSON.stringify(out));
  await page.screenshot({path:'shots/t11-local-after-logout.png'});
  console.log('ERRORS', errors.slice(0,6));
  await b.close(); s.close(); process.exit(0);
})();
