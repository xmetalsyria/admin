const {open,signIn,addCustomer,resetAll,ensureCustomersModal}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    await db.collection('users').doc(uid).collection('currencySettings').doc('settings').set({
      secondaryCurrencyEnabled:true, secondaryCurrencyName:'ل.س', secondaryCurrencySymbol:'ل.س',
      exchangeRate:14500, defaultPriceDisplayCurrency:'secondary', defaultPurchaseCurrency:'primary',
      defaultInputCurrency:'primary', defaultSaleCurrency:'secondary', secondSalePriceEnabled:false
    },{merge:true});
  });
  await page.reload({waitUntil:'load'}); await page.waitForTimeout(4000);
  for(let i=0;i<25;i++){ if(await page.evaluate(()=>Boolean(window.firebaseAuth&&window.firebaseAuth.currentUser))) break; await page.waitForTimeout(600); }
  await resetAll(page);
  await addCustomer(page,{name:'أبو محمد',phone:'0937000111'});
  await page.evaluate(()=>{['customersModal','customerDetailModal','xmCustomerFormModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});});
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await page.evaluate(()=>document.querySelector('[data-sell-item="p3"]').click());
  await page.waitForTimeout(1300);
  const mode=await page.evaluate(()=>document.getElementById('saleModal').dataset.saleCurrency);
  await page.evaluate(()=>{const el=document.getElementById('salePrice'); el.value=''; el.dispatchEvent(new Event('input',{bubbles:true}));});
  await page.type('#salePrice','5000',{delay:20});
  await page.waitForTimeout(500);
  const entered=await page.evaluate(()=>document.getElementById('salePrice').value);
  await page.click('#saleCustomerBlock [data-xm-pay-type="debt"]'); await page.waitForTimeout(400);
  await page.selectOption('#saleCustomerSelect', cid); await page.waitForTimeout(500);
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(1500);
  const warn=await page.$('.below-cost-confirm-save');
  if(warn){ console.log('BELOW COST WARNING SHOWN'); await warn.click(); }
  await page.waitForTimeout(4500);
  const err=await page.evaluate(()=>document.getElementById('saleError').textContent);
  const data=await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    const sales=(await db.collection('users').doc(uid).collection('sales').get()).docs.filter(d=>d.id.indexOf('_')!==0).map(d=>{const v=d.data();return {unit:v.unitPrice,total:v.totalAmount,cur:v.saleCurrency,rate:v.exchangeRateAtSale,pt:v.paymentType};});
    const ms=(await db.collection('users').doc(uid).collection('customerMovements').get()).docs.map(d=>{const v=d.data();return {td:v.totalDelta,orig:v.saleTotalOriginal,cur:v.saleCurrency};});
    return {sales,ms};
  });
  await ensureCustomersModal(page); await page.waitForTimeout(1200);
  const card=await page.evaluate(()=>{const c=document.querySelector('#xmCustomerCards [data-customer]'); return c?c.textContent.replace(/\s+/g,' ').trim():'';});
  await page.screenshot({path:'shots/live4-card.png'});
  const cid2=await page.evaluate(()=>{const e=document.querySelector('#xmCustomerCards [data-customer]'); return e?e.getAttribute('data-customer'):null;});
  await page.click(`#xmCustomerCards [data-customer="${cid2}"]`); await page.waitForTimeout(1200);
  await page.screenshot({path:'shots/live4-detail.png'});
  await page.click('#customerDetailModal [data-xm-pay]'); await page.waitForTimeout(1000);
  const payDefault=await page.evaluate(()=>({label:document.getElementById('xmPaymentCurrencyLabel').textContent,amount:document.getElementById('xmPaymentAmount').value}));
  await page.screenshot({path:'shots/live4-payment.png'});
  await page.click('#xmPaymentCurrencyToggle'); await page.waitForTimeout(500);
  const payToggle=await page.evaluate(()=>({label:document.getElementById('xmPaymentCurrencyLabel').textContent,amount:document.getElementById('xmPaymentAmount').value}));
  console.log('PAY DEFAULT', JSON.stringify(payDefault));
  console.log('PAY TOGGLE', JSON.stringify(payToggle));
  console.log('MODE', mode, 'ENTERED', entered);
  console.log('DATA', JSON.stringify(data));
  console.log('CARD', card);
  console.log('ERROR', err||'(none)');
  console.log('ERRORS', errors.slice(0,4));
  await b.close(); process.exit(0);
})();
