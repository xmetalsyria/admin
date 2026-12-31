const {chromium}=require('playwright-core');
const {serve}=require('./serve');
(async()=>{
  const s=await serve(8099);
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await (await b.newContext({viewport:{width:390,height:844},locale:'ar'})).newPage();
  const errors=[]; page.on('pageerror',e=>errors.push('pageerror: '+e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push('console: '+m.text().slice(0,160));});
  await page.goto('http://localhost:8099/index.html',{waitUntil:'load'});
  await page.waitForTimeout(4000);
  await page.evaluate(async()=>{
    const uid=localStorage.getItem('idaraLocalDeviceUid:profit-zone-e03c6');
    const col=window.XMetalGuestLocalStore.forUser(uid).collection('users').doc(uid).collection('items');
    const now=Date.now();
    await col.doc('loc-1').set({name:'زيت محرك 20W50',salePrice:25,quantity:12,updatedAt:now});
    await col.doc('loc-2').set({name:'فلتر هواء',salePrice:8,quantity:4,updatedAt:now});
    await col.doc('loc-3').set({name:'شمعة إشعال',salePrice:3.5,quantity:6,updatedAt:now});
  });
  await page.waitForTimeout(1200);
  // sign in with the existing test account
  await page.click('#toolbarMenuButton'); await page.waitForTimeout(300);
  await page.click('#accountLogoutButton'); await page.waitForTimeout(500);
  await page.fill('#email',process.env.XM_TEST_EMAIL);
  await page.fill('#password',process.env.XM_TEST_PASS);
  await page.click('#loginForm button[type="submit"]');
  // wait for the merge dialog
  let dialogShown=false;
  for(let i=0;i<40;i++){
    await page.waitForTimeout(700);
    dialogShown = await page.evaluate(()=>!document.getElementById('mergeDataModal').hidden);
    if(dialogShown) break;
  }
  const state=await page.evaluate(()=>({
    dialogShown: !document.getElementById('mergeDataModal').hidden,
    deviceSummary: document.getElementById('mergeDeviceSummary').textContent,
    accountSummary: document.getElementById('mergeAccountSummary').textContent,
    uid: window.firebaseAuth.currentUser && window.firebaseAuth.currentUser.uid,
    loginHidden: document.getElementById('loginScreen').hidden
  }));
  console.log('STATE', JSON.stringify(state,null,1));
  await page.screenshot({path:'shots/t7-merge-dialog.png'});

  if(dialogShown){
    await page.click('#mergeUseAccount');
    await page.waitForTimeout(9000);
    const after=await page.evaluate(async()=>{
      const uid=localStorage.getItem('idaraLocalDeviceUid:profit-zone-e03c6');
      const local=await window.XMetalGuestLocalStore.forUser(uid).collection('users').doc(uid).collection('items').get();
      const account=window.firebaseAuth.currentUser.uid;
      const cloud=await window.getFirebaseDb().collection('users').doc(account).collection('items').get();
      return {
        localItems: local.docs.length,
        cloudItems: cloud.docs.length,
        cards: document.querySelectorAll('.product-card').length,
        menuLabel: (document.querySelector('#accountLogoutButton span')||{}).textContent,
        syncLine: (document.getElementById('syncStatusLine')||{}).textContent,
        status: window.XMetalLocalSync.status()
      };
    });
    console.log('AFTER', JSON.stringify(after,null,1));
    await page.screenshot({path:'shots/t7-after-merge.png'});
    await page.click('#toolbarMenuButton'); await page.waitForTimeout(600);
    await page.screenshot({path:'shots/t7-menu-signedin.png'});
  }
  console.log('ERRORS', errors.slice(0,10));
  await b.close(); s.close(); process.exit(0);
})();
