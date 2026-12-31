const {chromium}=require('playwright-core');
const {serve}=require('./serve');
const PROBE='sync-probe-'+Date.now();
(async()=>{
  const s=await serve(8099);
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await (await b.newContext({viewport:{width:390,height:844},locale:'ar'})).newPage();
  const errors=[]; page.on('pageerror',e=>errors.push('pageerror: '+e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push('console: '+m.text().slice(0,160));});
  await page.goto('http://localhost:8099/index.html',{waitUntil:'load'});
  await page.waitForTimeout(4000);
  await page.click('#toolbarMenuButton'); await page.waitForTimeout(300);
  await page.click('#accountLogoutButton'); await page.waitForTimeout(400);
  await page.fill('#email',process.env.XM_TEST_EMAIL);
  await page.fill('#password',process.env.XM_TEST_PASS);
  await page.click('#loginForm button[type="submit"]');
  // wait for sync to settle
  for(let i=0;i<45;i++){
    await page.waitForTimeout(700);
    const st=await page.evaluate(()=>window.XMetalLocalSync.status().state);
    if(st==='synced') break;
  }
  const settled=await page.evaluate(async()=>({
    status: window.XMetalLocalSync.status(),
    localItems: (await window.XMetalGuestLocalStore.forUser(localStorage.getItem('idaraLocalDeviceUid:profit-zone-e03c6')).collection('users').doc(localStorage.getItem('idaraLocalDeviceUid:profit-zone-e03c6')).collection('items').get()).docs.length,
    uid: window.firebaseAuth.currentUser.uid
  }));
  console.log('SETTLED', JSON.stringify(settled));

  // 1) push a brand new local doc
  await page.evaluate(async(probe)=>{
    const uid=localStorage.getItem('idaraLocalDeviceUid:profit-zone-e03c6');
    const now=Date.now();
    await window.XMetalGuestLocalStore.forUser(uid).collection('users').doc(uid).collection('activityLog').doc(probe)
      .set({type:'syncProbe', action:'created', timestamp: now, updatedAt: now, note:'probe'});
  },PROBE);
  await page.waitForTimeout(5000);
  const pushed=await page.evaluate(async(probe)=>{
    const uid=window.firebaseAuth.currentUser.uid;
    const doc=await window.getFirebaseDb().collection('users').doc(uid).collection('activityLog').doc(probe).get();
    return {exists: doc.exists, data: doc.exists? doc.data():null};
  },PROBE);
  console.log('PUSH', JSON.stringify(pushed));

  // 2) change it in the cloud and see the device copy follow
  await page.evaluate(async(probe)=>{
    const uid=window.firebaseAuth.currentUser.uid;
    await window.getFirebaseDb().collection('users').doc(uid).collection('activityLog').doc(probe).set({type:'syncProbe', action:'edited', timestamp: Date.now(), updatedAt: Date.now(), note:'from cloud'});
  },PROBE);
  await page.waitForTimeout(6000);
  const pulled=await page.evaluate(async(probe)=>{
    const uid=localStorage.getItem('idaraLocalDeviceUid:profit-zone-e03c6');
    const doc=await window.XMetalGuestLocalStore.forUser(uid).collection('users').doc(uid).collection('activityLog').doc(probe).get();
    return {exists: doc.exists, data: doc.exists? doc.data():null};
  },PROBE);
  console.log('PULL', JSON.stringify(pulled));

  // 3) delete it locally and confirm the cloud copy goes
  await page.evaluate(async(probe)=>{
    const uid=localStorage.getItem('idaraLocalDeviceUid:profit-zone-e03c6');
    await window.XMetalGuestLocalStore.forUser(uid).collection('users').doc(uid).collection('activityLog').doc(probe).delete();
  },PROBE);
  await page.waitForTimeout(6000);
  const deleted=await page.evaluate(async(probe)=>{
    const uid=window.firebaseAuth.currentUser.uid;
    const doc=await window.getFirebaseDb().collection('users').doc(uid).collection('activityLog').doc(probe).get();
    return {exists: doc.exists, status: window.XMetalLocalSync.status()};
  },PROBE);
  console.log('DELETE', JSON.stringify(deleted));
  console.log('ERRORS', errors.slice(0,8));
  await b.close(); s.close(); process.exit(0);
})();
