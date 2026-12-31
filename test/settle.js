const {open,signIn,ensureCustomersModal}=require('./lib2');
const {verify}=require('./verify');
(async()=>{
  const {b,page,errors}=await open({width:390,height:844});
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  const before=await page.evaluate(()=>window.XMetalCustomers.customers()[0].summary.balance);
  await ensureCustomersModal(page);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1200);
  await page.click('#customerDetailModal [data-xm-pay]'); await page.waitForTimeout(1000);
  // pay in dollars (the short-conversion case)
  await page.click('#xmPaymentCurrencyToggle'); await page.waitForTimeout(400);
  const amt=await page.evaluate(()=>document.getElementById('xmPaymentAmount').value);
  await page.click('[data-xm-settle]'); await page.waitForTimeout(500);
  const hint=await page.evaluate(()=>({hint:document.getElementById('xmSettleHint').textContent, hidden:document.getElementById('xmSettleHint').hidden, amount:document.getElementById('xmPaymentAmount').value}));
  await page.screenshot({path:'shots/settle-form.png'});
  await page.click('#xmPaymentForm button[type="submit"]'); await page.waitForTimeout(3500);
  const err=await page.evaluate(()=>document.getElementById('xmPaymentError').textContent);
  await page.evaluate(()=>{['customersModal','customerDetailModal','xmPaymentModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});});
  await page.waitForTimeout(400);
  const v=await verify(page);
  const ledger=await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    return (await db.collection('users').doc(uid).collection('customerMovements').get()).docs.map(d=>{const x=d.data();return {kind:x.kind,pd:x.paidDelta,diff:x.settlementDifference,closes:x.closesBalance};});
  });
  console.log('BALANCE BEFORE', before, 'AMOUNT SHOWN', amt);
  console.log('HINT', JSON.stringify(hint));
  console.log('ERR', err||'(none)');
  console.log('VERIFY', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.problems));
  console.log('LEDGER', JSON.stringify(ledger));
  console.log('ERRORS', errors.slice(0,4));
  await b.close(); process.exit(0);
})();
