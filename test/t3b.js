const {chromium}=require('playwright-core');
const {serve}=require('./serve');
const EMAIL = process.env.XM_TEST_EMAIL;
(async()=>{
  const s=await serve(8099);
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await (await b.newContext({viewport:{width:390,height:844},locale:'ar'})).newPage();
  page.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text().slice(0,200));});
  await page.goto('http://localhost:8099/index.html',{waitUntil:'load'});
  await page.waitForTimeout(4000);
  await page.click('#toolbarMenuButton'); await page.waitForTimeout(300);
  await page.click('#accountLogoutButton'); await page.waitForTimeout(400);
  await page.click('#showRegisterButton'); await page.waitForTimeout(300);
  await page.fill('#registerName','إبراهيم');
  await page.fill('#registerPhone','0999999999');
  await page.fill('#registerEmail', EMAIL);
  await page.fill('#registerPassword',process.env.XM_TEST_PASS);
  await page.fill('#registerPasswordConfirm',process.env.XM_TEST_PASS);
  await page.check('#registerPrivacyConsent');
  await page.click('#registerForm button[type="submit"]');
  await page.waitForTimeout(9000);
  const out = await page.evaluate(()=>({
    regErr: document.getElementById('registerError').textContent,
    loginErr: document.getElementById('loginError').textContent,
    submitDisabled: document.querySelector('#registerForm button[type="submit"]').disabled,
    user: window.firebaseAuth && window.firebaseAuth.currentUser ? window.firebaseAuth.currentUser.uid : null,
    loginHidden: document.getElementById('loginScreen').hidden
  }));
  console.log(JSON.stringify(out));
  await b.close(); s.close(); process.exit(0);
})();
