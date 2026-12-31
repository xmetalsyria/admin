const {chromium}=require('playwright-core');
(async()=>{
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await (await b.newContext({viewport:{width:390,height:844},locale:'ar'})).newPage();
  await page.goto('https://xmetalsyria.github.io/admin/',{waitUntil:'load'});
  await page.waitForTimeout(4000);
  const r=await page.evaluate(async()=>{
    const cred=await window.firebaseAuth.signInWithEmailAndPassword('admin@xmetal.com','im225125');
    const db=window.getFirebaseDb(); const uid=cred.user.uid;
    const all=await db.collection('users').doc(uid).collection('sales').get();
    const docs=all.docs.map(d=>({id:d.id, type:d.data().type||null, hasTimestamp:d.data().timestamp, status:d.data().status||null, saleNumber:d.data().saleNumber||null, recordType:d.data().recordType||null, keys:Object.keys(d.data()).slice(0,10)}));
    return {count:all.size, docs:docs.slice(0,8)};
  });
  console.log(JSON.stringify(r,null,1).slice(0,1600));
  await b.close(); process.exit(0);
})();
