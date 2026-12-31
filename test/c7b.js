const {open,signIn}=require('./lib2');
(async()=>{
  const {b,s,page,errors}=await open();
  page.on('dialog',d=>{console.log('DIALOG',d.message()); d.accept();});
  await signIn(page,'test@xmetal.com','123456');
  await page.click('#recordsButton'); await page.waitForTimeout(1600);
  const sid=await page.evaluate(()=>{const el=document.querySelector('[data-edit-sale]'); return el?el.getAttribute('data-edit-sale'):null;});
  await page.click(`[data-edit-sale="${sid}"]`); await page.waitForTimeout(1800);
  await page.fill('#saleQuantity','2'); await page.waitForTimeout(800);
  const before=await page.evaluate(()=>({qty:document.getElementById('saleQuantity').value, total:document.getElementById('calculatedTotal').textContent, dis:document.querySelector('#saleForm button[type="submit"]').disabled}));
  console.log('BEFORE SAVE', JSON.stringify(before));
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(4000);
  const after=await page.evaluate(()=>({err:document.getElementById('saleError').textContent, hidden:document.getElementById('saleModal').hidden}));
  console.log('AFTER SAVE', JSON.stringify(after));
  const docs=await page.evaluate(async(saleId)=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    const s=(await db.collection('users').doc(uid).collection('sales').doc(saleId).get()).data();
    const ms=(await db.collection('users').doc(uid).collection('customerMovements').get()).docs.map(d=>{const v=d.data();return {id:d.id,td:v.totalDelta,bd:v.balanceDelta};});
    const c=(await db.collection('users').doc(uid).collection('customers').get()).docs.map(d=>d.data().summary);
    return {sale:{qty:s.quantity,price:s.salePrice,total:s.totalAmount,status:s.status}, movements:ms, customers:c};
  }, sid);
  console.log('DB', JSON.stringify(docs));
  console.log('ERRORS', errors.slice(0,6));
  await b.close(); s.close(); process.exit(0);
})();
