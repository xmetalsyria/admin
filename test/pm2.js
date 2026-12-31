const {open,signIn}=require('./lib2');
(async()=>{
  const {b,page,errors}=await open({width:390,height:844});
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const mh=await page.evaluate(()=>document.getElementById('toolbarMenu').hidden);
  if(mh){ await page.click('#toolbarMenuButton'); await page.waitForTimeout(400); }
  await page.click('#xmMenuPaymentMethods'); await page.waitForTimeout(1000);
  await page.fill('#xmMethodName','سيريتل كاش');
  await page.click('#xmMethodForm button[type="submit"]');
  await page.waitForTimeout(3000);
  const st=await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    const snap=await db.collection('users').doc(uid).collection('paymentMethods').get();
    return {rows:[...document.querySelectorAll('#xmMethodList .xm-method-row')].map(r=>r.textContent.replace(/\s+/g,' ').trim()),
      err:document.getElementById('xmMethodError').textContent,
      db:snap.docs.map(d=>({id:d.id,name:d.data().name,isDefault:!!d.data().isDefault}))};
  });
  console.log(JSON.stringify(st));
  console.log('ERRORS', errors.slice(0,5));
  await b.close(); process.exit(0);
})();
