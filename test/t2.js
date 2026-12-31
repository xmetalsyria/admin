const {chromium}=require('playwright-core');
const {serve}=require('./serve');
(async()=>{
  const s=await serve(8099);
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const ctx=await b.newContext({viewport:{width:390,height:844},locale:'ar'});
  const page=await ctx.newPage();
  const errors=[]; page.on('pageerror',e=>errors.push('pageerror: '+e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push('console: '+m.text().slice(0,160));});
  await page.goto('http://localhost:8099/index.html',{waitUntil:'load'});
  await page.waitForTimeout(5000);

  // seed a little local data through the device store
  const seeded = await page.evaluate(async()=>{
    const uid = window.localStorage.getItem('idaraLocalDeviceUid:profit-zone-e03c6');
    const store = window.XMetalGuestLocalStore.forUser(uid);
    const col = store.collection('users').doc(uid).collection('items');
    const now = Date.now();
    await col.doc('loc-1').set({name:'زيت محرك 20W50', salePrice: 25, quantity: 12, updatedAt: now, category:'زيوت'});
    await col.doc('loc-2').set({name:'فلتر هواء', salePrice: 8, quantity: 4, updatedAt: now, category:'فلاتر'});
    await col.doc('loc-3').set({name:'شمعة إشعال', salePrice: 3.5, quantity: 0, updatedAt: now, category:'كهرباء'});
    return {uid, ok:true};
  });
  await page.waitForTimeout(2500);
  const count = await page.evaluate(()=>document.querySelectorAll('.product-card').length);
  console.log('seeded', JSON.stringify(seeded), 'cards', count);
  await page.screenshot({path:'shots/t2-products.png'});

  // open the toolbar menu
  await page.click('#toolbarMenuButton');
  await page.waitForTimeout(600);
  const menuLabel = await page.textContent('#accountLogoutButton span');
  console.log('menu label:', menuLabel);
  await page.screenshot({path:'shots/t2-menu.png'});

  // tap sign in
  await page.click('#accountLogoutButton');
  await page.waitForTimeout(800);
  const overlay = await page.evaluate(()=>({
    loginVisible: !document.getElementById('loginScreen').hidden,
    backVisible: !document.getElementById('authScreenClose').hidden,
    appVisible: !document.getElementById('appShell').hidden,
    guestHidden: document.getElementById('guestSignInButton').hidden,
    title: (document.querySelector('#loginTitle')||{}).textContent
  }));
  console.log('overlay', JSON.stringify(overlay));
  await page.screenshot({path:'shots/t2-signin.png'});

  // back to the app
  await page.click('#authScreenClose');
  await page.waitForTimeout(500);
  const back = await page.evaluate(()=>({loginHidden: document.getElementById('loginScreen').hidden, appVisible: !document.getElementById('appShell').hidden}));
  console.log('after back', JSON.stringify(back));
  await page.screenshot({path:'shots/t2-back.png'});
  console.log('ERRORS', errors.slice(0,8));
  await b.close(); s.close();
})();
