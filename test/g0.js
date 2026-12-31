const {chromium}=require('playwright-core');
(async()=>{
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true});
  const page=await b.newPage({viewport:{width:390,height:844}});
  const errors=[]; page.on('pageerror',e=>errors.push(String(e).slice(0,120)));
  await page.goto('https://xmetalsyria.github.io/admin/',{waitUntil:'load'});
  await page.waitForTimeout(4000);
  const vis=await page.evaluate(()=>({guest:!document.getElementById('guestSignInButton').hidden, divider:!document.getElementById('guestTrialDivider').hidden,
    login:!document.getElementById('loginScreen')?false:!document.getElementById('loginScreen').hidden}));
  console.log('ENTRY', JSON.stringify(vis));
  if(vis.guest){ await page.click('#guestSignInButton'); await page.waitForTimeout(6000); }
  const after=await page.evaluate(()=>({banner:!document.getElementById('guestTrialNotice').hidden,
    appVisible: !!document.querySelector('#toolbarMenu') && !document.querySelector('#toolbarMenu').hidden,
    items: document.querySelectorAll('[data-sell-item]').length}));
  console.log('AFTER', JSON.stringify(after));
  await page.screenshot({path:'shots/guest-home.png'});
  console.log('ERRORS', errors.slice(0,4)); await b.close(); process.exit(0);
})();
