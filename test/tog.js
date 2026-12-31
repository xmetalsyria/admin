const {open,signIn,ensureCustomersModal}=require('./lib2');
(async()=>{
  const {b,page,errors}=await open({width:390,height:844});
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1200);
  await page.click('#customerDetailModal [data-xm-pay]'); await page.waitForTimeout(1000);
  const s1=await page.evaluate(()=>({hidden:document.getElementById('xmPaymentCurrencyToggle').hidden,label:document.getElementById('xmPaymentCurrencyLabel').textContent,amount:document.getElementById('xmPaymentAmount').value,quick:document.getElementById('xmQuickAmounts').textContent.replace(/\s+/g,' ').trim()}));
  await page.click('#xmPaymentCurrencyToggle'); await page.waitForTimeout(600);
  const s2=await page.evaluate(()=>({label:document.getElementById('xmPaymentCurrencyLabel').textContent,amount:document.getElementById('xmPaymentAmount').value,quick:document.getElementById('xmQuickAmounts').textContent.replace(/\s+/g,' ').trim()}));
  await page.screenshot({path:'shots/tog-payment.png'});
  await page.fill('#xmPaymentAmount','29000'); await page.waitForTimeout(300);
  await page.click('#xmPaymentForm button[type="submit"]'); await page.waitForTimeout(3500);
  const res=await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    const ms=(await db.collection('users').doc(uid).collection('customerMovements').get()).docs.map(d=>{const v=d.data();return {kind:v.kind,pd:v.paidDelta,cur:v.paymentCurrency,amt:v.paymentAmount,m:v.methodName};});
    return {err:document.getElementById('xmPaymentError').textContent, last:ms[ms.length-1]};
  });
  console.log('DEFAULT', JSON.stringify(s1));
  console.log('AFTER TOGGLE', JSON.stringify(s2));
  console.log('SAVED', JSON.stringify(res));
  console.log('ERRORS', errors.slice(0,3));
  await b.close(); process.exit(0);
})();
