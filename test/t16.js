const {chromium}=require('playwright-core');
(async()=>{
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await (await b.newContext({viewport:{width:390,height:844},locale:'ar'})).newPage();
  const reqs=[];
  page.on('response',r=>{ if(r.url().includes('local-sync')||r.url().includes('mob-admin.js')) reqs.push(r.url()+' -> '+r.status()+' '+(r.headers()['content-length']||'')); });
  await page.goto('https://xmetalsyria.github.io/admin/',{waitUntil:'load'});
  await page.waitForTimeout(5000);
  const info=await page.evaluate(async()=>{
    const src=document.querySelector('script[src*="local-sync"]');
    const txt=await fetch(src.src).then(r=>r.text());
    return {scriptSrc: src.src, hasNewCode: txt.includes('isRecordDocument'),
      swController: !!navigator.serviceWorker.controller,
      caches: await caches.keys()};
  });
  console.log(JSON.stringify(info,null,1));
  console.log('REQS', reqs.slice(0,6));
  await b.close(); process.exit(0);
})();
