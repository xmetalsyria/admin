const {open,signIn,ensureCustomersModal}=require('./lib2');
(async()=>{
  const {b,page,errors}=await open({width:390,height:844});
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1200);
  await page.click('#customerDetailModal [data-xm-pay]'); await page.waitForTimeout(1000);
  const opts=await page.evaluate(()=>[...document.querySelectorAll('#xmPaymentMethod option')].map(o=>o.value+':'+o.textContent));
  console.log('OPTIONS', JSON.stringify(opts));
  const cur=await page.evaluate(()=>({wrap:document.getElementById('xmPaymentCurrencyWrap').hidden, opts:[...document.querySelectorAll('#xmPaymentCurrency option')].map(o=>o.value+':'+o.textContent), unit:document.getElementById('xmPaymentAmountUnit').textContent, amount:document.getElementById('xmPaymentAmount').value}));
  console.log('CURRENCY', JSON.stringify(cur));
  await page.selectOption('#xmPaymentCurrency','secondary'); await page.waitForTimeout(700);
  const cur2=await page.evaluate(()=>({unit:document.getElementById('xmPaymentAmountUnit').textContent, amount:document.getElementById('xmPaymentAmount').value, quick:document.getElementById('xmQuickAmounts').textContent.replace(/\s+/g,' ').trim()}));
  console.log('SECONDARY', JSON.stringify(cur2));
  await page.screenshot({path:'shots/pm-payment.png'});
  const target=(opts.find(o=>o.includes('سيريتل'))||'').split(':')[0];
  if(target) await page.selectOption('#xmPaymentMethod',target);
  await page.click('#xmPaymentForm button[type="submit"]'); await page.waitForTimeout(4000);
  const res=await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    const ms=(await db.collection('users').doc(uid).collection('customerMovements').get()).docs.map(d=>{const v=d.data();return {kind:v.kind,pd:v.paidDelta,cur:v.paymentCurrency,amt:v.paymentAmount,rate:v.paymentExchangeRate,m:v.methodName};});
    return {err:document.getElementById('xmPaymentError').textContent, ms};
  });
  console.log('RESULT', JSON.stringify(res));
  console.log('ERRORS', errors.slice(0,5));
  await b.close(); process.exit(0);
})();
