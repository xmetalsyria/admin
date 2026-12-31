const {chromium}=require('playwright-core');
(async()=>{
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await (await b.newContext({viewport:{width:1280,height:800},locale:'ar'})).newPage();
  const errors=[]; page.on('pageerror',e=>errors.push('pageerror: '+e.message));
  await page.goto('https://xmetalsyria.github.io/admin/',{waitUntil:'load'});
  await page.waitForTimeout(6000);
  await page.screenshot({path:'shots/desk-1-boot.png'});
  await page.click('#toolbarMenuButton'); await page.waitForTimeout(500);
  await page.screenshot({path:'shots/desk-2-menu.png'});
  await page.click('#accountLogoutButton'); await page.waitForTimeout(900);
  const m=await page.evaluate(()=>{
    const card=document.querySelector('#loginScreen .login-card');
    const r=card.getBoundingClientRect();
    return {card:{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)},
      overlayPos: getComputedStyle(document.getElementById('loginScreen')).position,
      backVisible: !document.getElementById('authScreenClose').hidden,
      vh: innerHeight, overflow: r.bottom > innerHeight};
  });
  console.log('DESKTOP SIGNIN', JSON.stringify(m));
  await page.screenshot({path:'shots/desk-3-signin.png'});
  console.log('ERRORS', errors.slice(0,5));
  await b.close(); process.exit(0);
})();
