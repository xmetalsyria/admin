const {chromium}=require('playwright-core');
const {serve}=require('./serve');
(async()=>{
  const s=await serve(8099);
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await (await b.newContext({viewport:{width:390,height:844},locale:'ar'})).newPage();
  await page.goto('http://localhost:8099/index.html',{waitUntil:'load'});
  await page.waitForTimeout(4000);
  const res = await page.evaluate(async()=>{
    const out={};
    const cred = await window.firebaseAuth.signInWithEmailAndPassword('process.env.XM_TEST_EMAIL',process.env.XM_TEST_PASS);
    const uid=cred.user.uid; out.uid=uid;
    const db=window.getFirebaseDb();
    for (const [label,fn] of [
      ['system_settings/cloudinary', ()=>db.collection('system_settings').doc('cloudinary').get()],
      ['users/{uid}/settings/cloudinary', ()=>db.collection('users').doc(uid).collection('settings').doc('cloudinary').get()],
      ['users/{adminUid} (other user)', ()=>db.collection('users').doc('BTuawNTXPaZrbSgFt9CswCgLgV92').get()],
      ['random root doc', ()=>db.collection('anything').doc('x').get()]
    ]){ try{ await fn(); out[label]='ok'; }catch(e){ out[label]='ERR '+(e.code||e.message).slice(0,50); } }
    return out;
  });
  console.log(JSON.stringify(res,null,1));
  await b.close(); s.close(); process.exit(0);
})();
