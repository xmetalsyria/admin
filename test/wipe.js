const {open,signIn}=require('./lib2');
(async()=>{
  const {b,page}=await open({width:390,height:844});
  await signIn(page,'test@xmetal.com','123456');
  const res=await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    const out={};
    for(const c of ['customers','customerMovements','sales']){
      const snap=await db.collection('users').doc(uid).collection(c).get();
      let n=0;
      for(const d of snap.docs){ await db.collection('users').doc(uid).collection(c).doc(d.id).delete(); n++; }
      out[c]=n;
    }
    await db.collection('users').doc(uid).collection('stats').doc('customerTotals').set({totalDebt:0,totalPaid:0,debtorsCount:0,customersCount:0,updatedAt:Date.now()});
    return out;
  });
  console.log('WIPED', JSON.stringify(res));
  await b.close(); process.exit(0);
})();
