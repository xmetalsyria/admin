const {open,signIn,addCustomer,resetAll}=require('./lib2');
(async()=>{
  const {b,page,errors}=await open({width:390,height:844});
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    await db.collection('users').doc(uid).collection('currencySettings').doc('settings').set({
      secondaryCurrencyEnabled:true, secondaryCurrencyName:'ل.س', secondaryCurrencySymbol:'ل.س',
      exchangeRate:1450, defaultPriceDisplayCurrency:'secondary', defaultPurchaseCurrency:'primary',
      defaultInputCurrency:'primary', defaultSaleCurrency:'secondary', secondSalePriceEnabled:false
    },{merge:true});
  });
  await page.reload({waitUntil:'load'}); await page.waitForTimeout(4000);
  for(let i=0;i<25;i++){
    const ready=await page.evaluate(()=>Boolean(window.firebaseAuth&&window.firebaseAuth.currentUser));
    if(ready) break;
    await page.waitForTimeout(600);
  }
  await resetAll(page);
  await addCustomer(page,{name:'أبو محمد',phone:'0937000111'});
  await page.evaluate(()=>{['customersModal','customerDetailModal','xmCustomerFormModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});});
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await page.evaluate(()=>document.querySelector('[data-sell-item="p3"]').click());
  await page.waitForTimeout(1300);
  const cur=await page.evaluate(()=>({mode:document.getElementById('saleModal').dataset.saleCurrency, price:document.getElementById('salePrice').value, label:document.getElementById('saleCurrencyLabel').textContent}));
  await page.fill('#salePrice','5000'); await page.waitForTimeout(500);
  await page.click('#saleCustomerBlock [data-xm-pay-type="debt"]'); await page.waitForTimeout(400);
  await page.selectOption('#saleCustomerSelect', cid); await page.waitForTimeout(500);
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(4000);
  const db=await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    const sales=(await db.collection('users').doc(uid).collection('sales').get()).docs.map(d=>{const v=d.data();return {unit:v.unitPrice,total:v.totalAmount,cur:v.saleCurrency,rate:v.exchangeRateAtSale,pt:v.paymentType};});
    const ms=(await db.collection('users').doc(uid).collection('customerMovements').get()).docs.map(d=>{const v=d.data();return {td:v.totalDelta,bd:v.balanceDelta,cur:v.paymentCurrency,amt:v.paymentAmount};});
    const cust=(await db.collection('users').doc(uid).collection('customers').get()).docs.map(d=>d.data().summary);
    return {sales,ms,cust};
  });
  console.log('INPUT MODE', JSON.stringify(cur));
  console.log('DB', JSON.stringify(db));
  const shown=await page.evaluate(()=>document.getElementById('xmCustomerHint')?document.getElementById('xmCustomerHint').textContent:'');
  console.log('HINT', shown);
  console.log('ERRORS', errors.slice(0,4));
  await b.close(); process.exit(0);
})();
