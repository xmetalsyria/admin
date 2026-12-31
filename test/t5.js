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
    try{
      const cred = await window.firebaseAuth.signInWithEmailAndPassword(process.env.XM_TEST_EMAIL,process.env.XM_TEST_PASS);
      out.uid = cred.user.uid;
      out.emailVerified = cred.user.emailVerified;
      const tok = await cred.user.getIdTokenResult();
      out.claims = {provider: tok.claims.firebase.sign_in_provider, verified: tok.claims.email_verified, admin: tok.claims.admin||null};
      const db = window.getFirebaseDb();
      const uid = cred.user.uid;
      for (const [label,fn] of [
        ['get users/{uid}', ()=>db.collection('users').doc(uid).get()],
        ['get items (limit1)', ()=>db.collection('users').doc(uid).collection('items').limit(1).get()],
        ['get sales (limit1)', ()=>db.collection('users').doc(uid).collection('sales').limit(1).get()],
      ]){
        try{ const r=await fn(); out[label]='ok size='+(r.size!==undefined?r.size:(r.exists?'doc':'none')); }catch(e){ out[label]='ERR '+(e.code||'')+' '+e.message.slice(0,60); }
      }
    }catch(e){ out.loginError=e.code+' '+e.message; }
    return out;
  });
  console.log(JSON.stringify(res,null,1));
  await b.close(); s.close(); process.exit(0);
})();
