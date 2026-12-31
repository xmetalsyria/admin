const {chromium}=require('playwright-core');
(async()=>{
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true});
  const page=await b.newPage({viewport:{width:390,height:844}});
  await page.goto('https://xmetalsyria.github.io/admin/',{waitUntil:'load'});
  await page.waitForTimeout(7000);
  const info=await page.evaluate(()=>{
    const btns=[...document.querySelectorAll('button, a')].filter(x=>x.offsetParent!==null).map(x=>({id:x.id, t:(x.textContent||'').trim().slice(0,40)}));
    return {btns: btns.slice(0,14), guestHidden:document.getElementById('guestSignInButton')?document.getElementById('guestSignInButton').hidden:'missing'};
  });
  console.log('UI', JSON.stringify(info).slice(0,700));
  await page.screenshot({path:'shots/guest-login.png'});
  await b.close(); process.exit(0);
})();
