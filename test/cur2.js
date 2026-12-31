const {open,signIn,addCustomer,resetAll,ensureCustomersModal}=require('./lib2');
const {verify}=require('./verify');
async function closeAll(page){ await page.evaluate(()=>{['customersModal','customerDetailModal','xmPaymentModal','invoiceDetailsModal','invoiceSaleModal','saleModal','historyModal','xmCustomerFormModal','debtsModal','xmPaymentMethodsModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});}); await page.waitForTimeout(400);}
(async()=>{
  const {b,page,errors}=await open({width:390,height:844});
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    await db.collection('users').doc(uid).collection('currencySettings').doc('settings').set({
      secondaryCurrencyEnabled:true, secondaryCurrencyName:'ل.س', secondaryCurrencySymbol:'ل.س',
      exchangeRate:14500, defaultPriceDisplayCurrency:'both', defaultPurchaseCurrency:'primary',
      defaultInputCurrency:'primary', defaultSaleCurrency:'secondary', secondSalePriceEnabled:false
    },{merge:true});
  });
  await page.reload({waitUntil:'load'}); await page.waitForTimeout(4000);
  for(let i=0;i<25;i++){ if(await page.evaluate(()=>Boolean(window.firebaseAuth&&window.firebaseAuth.currentUser))) break; await page.waitForTimeout(600); }
  await resetAll(page);
  await addCustomer(page,{name:'أبو محمد',phone:'0937000111'});
  await closeAll(page);
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  // 1) debt sale in ل.س: 5000
  await page.evaluate(()=>document.querySelector('[data-sell-item="p3"]').click());
  await page.waitForTimeout(1300);
  const mode=await page.evaluate(()=>document.getElementById('saleModal').dataset.saleCurrency);
  await page.evaluate(()=>{const el=document.getElementById('salePrice'); el.value=''; el.dispatchEvent(new Event('input',{bubbles:true}));});
  await page.type('#salePrice','5000',{delay:15});
  await page.click('#saleCustomerBlock [data-xm-pay-type="debt"]'); await page.waitForTimeout(400);
  await page.selectOption('#saleCustomerSelect', cid); await page.waitForTimeout(500);
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(1200);
  const warn=await page.$('.below-cost-confirm-save'); if(warn) await warn.click();
  await page.waitForTimeout(4000);
  await closeAll(page);
  let v=await verify(page);
  console.log('1 SALE lira', mode, v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.problems));
  // 2) cross-currency payment in $ against the lira debt
  await ensureCustomersModal(page);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1200);
  await page.click('#customerDetailModal [data-xm-pay]'); await page.waitForTimeout(900);
  const label=await page.evaluate(()=>document.getElementById('xmPaymentCurrencyLabel').textContent);
  if(label!=='$'){ await page.click('#xmPaymentCurrencyToggle'); await page.waitForTimeout(400); }
  await page.fill('#xmPaymentAmount','0.20'); await page.waitForTimeout(400);
  await page.click('#xmPaymentForm button[type="submit"]'); await page.waitForTimeout(3500);
  const err=await page.evaluate(()=>document.getElementById('xmPaymentError').textContent);
  if(err) console.log('PAY ERROR', err);
  await closeAll(page);
  v=await verify(page);
  console.log('2 PAY $0.20', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.snapshot.totals), JSON.stringify(v.problems));
  const rows=await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    return (await db.collection('users').doc(uid).collection('customerMovements').get()).docs.map(d=>{const x=d.data();return {cur:x.currency,td:x.totalDelta,pd:x.paidDelta,bd:x.balanceDelta,ap:x.appliedCurrency,ad:x.appliedDelta,recv:x.receivedAmount,after:x.balancesAfter};});
  });
  console.log('3 ROWS', JSON.stringify(rows));
  console.log('ERRORS', errors.slice(0,4));
  await b.close(); process.exit(0);
})();
