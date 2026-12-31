const {open,signIn}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await page.waitForTimeout(2000);
  const r=await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    const out={};
    try{ const s=await db.collection('users').doc(uid).collection('customers').get(); out.customers=s.docs.map(d=>d.id); }catch(e){ out.customersErr=e.message; }
    try{ const m=await db.collection('users').doc(uid).collection('movements').get(); out.movements=m.docs.length; out.movementIds=m.docs.slice(0,4).map(d=>({id:d.id, cid:d.data().customerId, kind:d.data().kind, cur:d.data().currency})); }catch(e){ out.movementsErr=e.message; }
    return out;
  });
  console.log('FS', JSON.stringify(r).slice(0,600));
  console.log('ERRORS', errors.slice(0,3)); await b.close(); process.exit(0);
})();
