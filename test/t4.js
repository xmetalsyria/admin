const {chromium}=require('playwright-core');
const {serve}=require('./serve');
const EMAIL=process.env.XM_TEST_EMAIL, PASS=process.env.XM_TEST_PASS;
(async()=>{
  const s=await serve(8099);
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await (await b.newContext({viewport:{width:390,height:844},locale:'ar'})).newPage();
  await page.goto('http://localhost:8099/index.html',{waitUntil:'load'});
  await page.waitForTimeout(4000);
  const res = await page.evaluate(async({email,pass})=>{
    const out={};
    try{
      const cred = await window.firebaseAuth.signInWithEmailAndPassword(email,pass);
      out.uid = cred.user.uid;
      const db = window.getFirebaseDb();
      const tries = [
        ['get users/{uid}', ()=>db.collection('users').doc(out.uid).get()],
        ['get items', ()=>db.collection('users').doc(out.uid).collection('items').get()],
        ['set item', ()=>db.collection('users').doc(out.uid).collection('items').doc('probe1').set({name:'probe',updatedAt:Date.now()})],
        ['get settings', ()=>db.collection('users').doc(out.uid).collection('settings').doc('x').get()]
      ];
      for (const [label,fn] of tries){
        try{ await fn(); out[label]='ok'; }catch(e){ out[label]='ERR '+(e.code||'')+' '+e.message.slice(0,80); }
      }
      out.token = await cred.user.getIdTokenResult().then(r=>({provider:r.claims.firebase.sign_in_provider, emailVerified:r.claims.email_verified}));
    }catch(e){ out.loginError=e.code+' '+e.message; }
    return out;
  },{email:EMAIL,pass:PASS});
  console.log(JSON.stringify(res,null,1));
  await b.close(); s.close(); process.exit(0);
})();
