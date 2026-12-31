const {chromium}=require('playwright-core');
const {serve}=require('./serve');
(async()=>{
  const s=await serve(8099);
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await (await b.newContext({viewport:{width:390,height:844},locale:'ar'})).newPage();
  const errors=[]; page.on('pageerror',e=>errors.push('pageerror: '+e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push('console: '+m.text().slice(0,200));});
  await page.goto('http://localhost:8099/index.html',{waitUntil:'load'});
  await page.waitForTimeout(4500);
  // register the test account
  await page.click('#toolbarMenuButton'); await page.waitForTimeout(300);
  await page.click('#accountLogoutButton'); await page.waitForTimeout(400);
  await page.click('#showRegisterButton'); await page.waitForTimeout(300);
  await page.fill('#registerName','Test'); await page.fill('#registerPhone','0987654321');
  await page.fill('#registerEmail','test@xmetal.com'); await page.fill('#registerPassword','123456');
  await page.fill('#registerPasswordConfirm','123456');
  await page.check('#registerPrivacyConsent');
  await page.click('#registerForm button[type="submit"]');
  await page.waitForTimeout(9000);
  const st=await page.evaluate(()=>({uid:window.firebaseAuth.currentUser&&window.firebaseAuth.currentUser.uid,
     regErr:document.getElementById('registerError').textContent,
     loginHidden:document.getElementById('loginScreen').hidden,
     hasCustomers: !!window.XMetalCustomers}));
  console.log('ACCOUNT', JSON.stringify(st));
  // seed products
  await page.evaluate(async()=>{
    const uid=window.firebaseAuth.currentUser.uid;
    const col=window.getFirebaseDb().collection('users').doc(uid).collection('items');
    const now=Date.now();
    const items=[['p1','زيت محرك 20W50',25,40],['p2','فلتر هواء',8,15],['p3','بطارية 12V',45,6],['p4','شمعة إشعال',3.5,50]];
    for(const [id,name,price,qty] of items){
      await col.doc(id).set({name, salePrice:price, purchasePrice:price*0.6, quantity:qty, updatedAt:now, category:'قطع'});
    }
  });
  await page.waitForTimeout(2500);
  // open customers
  await page.click('#toolbarMenuButton'); await page.waitForTimeout(400);
  const menuHas = await page.evaluate(()=>({customers: !!document.getElementById('xmMenuCustomers'), debts: !!document.getElementById('xmMenuDebts')}));
  console.log('MENU', JSON.stringify(menuHas));
  await page.screenshot({path:'shots/c1-menu.png'});
  await page.click('#xmMenuCustomers'); await page.waitForTimeout(900);
  await page.screenshot({path:'shots/c1-empty.png'});
  console.log('ERRORS', errors.slice(0,8));
  await b.close(); s.close(); process.exit(0);
})();
