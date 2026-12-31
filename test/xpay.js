const {open,signIn,ensureCustomersModal}=require('./lib2');
const {verify}=require('./verify');
(async()=>{
  const {b,page,errors}=await open({width:390,height:844});
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const cid=await page.evaluate(()=>window.XMetalCustomers.customers()[0].id);
  await ensureCustomersModal(page); await page.waitForTimeout(900);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1500);
  const open1=await page.evaluate(()=>!document.getElementById('customerDetailModal').hidden);
  console.log('DETAIL OPEN', open1);
  await page.click('#customerDetailModal [data-xm-pay]'); await page.waitForTimeout(1000);
  const label=await page.evaluate(()=>document.getElementById('xmPaymentCurrencyLabel').textContent);
  if(label!=='$'){ await page.click('#xmPaymentCurrencyToggle'); await page.waitForTimeout(400); }
  await page.fill('#xmPaymentAmount','0.20'); await page.waitForTimeout(400);
  await page.screenshot({path:'shots/xpay-form.png'});
  await page.click('#xmPaymentForm button[type="submit"]'); await page.waitForTimeout(4000);
  const err=await page.evaluate(()=>document.getElementById('xmPaymentError').textContent);
  if(err) console.log('PAY ERROR', err);
  await page.evaluate(()=>{['customersModal','customerDetailModal','xmPaymentModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});});
  await page.waitForTimeout(400);
  const v=await verify(page);
  const rows=await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    return (await db.collection('users').doc(uid).collection('customerMovements').get()).docs.map(d=>{const x=d.data();return {cur:x.currency,td:x.totalDelta,pd:x.paidDelta,bd:x.balanceDelta,ap:x.appliedCurrency,ad:x.appliedDelta,recv:x.receivedAmount,after:x.balancesAfter};});
  });
  console.log('VERIFY', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.snapshot.totals), JSON.stringify(v.problems));
  console.log('ROWS', JSON.stringify(rows));
  console.log('ERRORS', errors.slice(0,4));
  await b.close(); process.exit(0);
})();
