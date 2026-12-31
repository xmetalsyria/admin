const {open,signIn,ensureCustomersModal}=require('./lib2');
const {verify}=require('./verify');
(async()=>{
  const {b,s,page,errors}=await open({width:390,height:844});
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  // ensure secondary currency on with rate
  await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    await db.collection('users').doc(uid).collection('currencySettings').doc('settings').set({
      secondaryCurrencyEnabled:true, secondaryCurrencyName:'ل.س', secondaryCurrencySymbol:'ل.س',
      exchangeRate:13000, defaultPriceDisplayCurrency:'primary', defaultPurchaseCurrency:'primary',
      defaultInputCurrency:'primary', defaultSaleCurrency:'primary', secondSalePriceEnabled:false
    },{merge:true});
  });
  await page.reload({waitUntil:'load'}); await page.waitForTimeout(5000);
  await signIn(page,'test@xmetal.com','123456');
  const mh=await page.evaluate(()=>document.getElementById('toolbarMenu').hidden);
  if(mh){ await page.click('#toolbarMenuButton'); await page.waitForTimeout(400); }
  await page.click('#xmMenuPaymentMethods'); await page.waitForTimeout(1200);
  const seeded=await page.evaluate(()=>[...document.querySelectorAll('#xmMethodList .xm-method-row')].map(r=>r.textContent.replace(/\s+/g,' ').trim()));
  console.log('SEEDED', JSON.stringify(seeded));
  await page.fill('#xmMethodName','سيريتل كاش');
  await page.click('#xmMethodForm button[type="submit"]'); await page.waitForTimeout(1500);
  const afterAdd=await page.evaluate(()=>[...document.querySelectorAll('#xmMethodList .xm-method-row')].map(r=>r.textContent.replace(/\s+/g,' ').trim()));
  console.log('AFTER ADD', JSON.stringify(afterAdd));
  // try deleting default (no button) and delete the new one, then re-add
  const delBtns=await page.evaluate(()=>document.querySelectorAll('[data-xm-method-delete]').length);
  console.log('DELETE BUTTONS', delBtns);
  await page.screenshot({path:'shots/pm-list.png'});
  // payment in secondary currency
  await page.evaluate(()=>{document.getElementById('xmPaymentMethodsModal').hidden=true;});
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1200);
  const before=await page.evaluate(()=>window.XMetalCustomers.customers()[0].summary.balance);
  await page.click('#customerDetailModal [data-xm-pay]'); await page.waitForTimeout(1000);
  const opts=await page.evaluate(()=>[...document.querySelectorAll('#xmPaymentMethod option')].map(o=>o.value+':'+o.textContent));
  const target=(opts.find(o=>o.includes('سيريتل'))||'').split(':')[0];
  if(target) await page.selectOption('#xmPaymentMethod',target);
  await page.waitForTimeout(300);
  await page.selectOption('#xmPaymentCurrency','secondary'); await page.waitForTimeout(700);
  const amt=await page.evaluate(()=>document.getElementById('xmPaymentAmount').value);
  await page.screenshot({path:'shots/pm-payment.png'});
  await page.click('#xmPaymentForm button[type="submit"]'); await page.waitForTimeout(3500);
  const err=await page.evaluate(()=>document.getElementById('xmPaymentError').textContent);
  if(err) console.log('PAY ERROR', err);
  await page.evaluate(()=>{['customersModal','customerDetailModal','xmPaymentModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});});
  await page.waitForTimeout(400);
  const v=await verify(page);
  console.log('OPTIONS', JSON.stringify(opts));
  console.log('AMOUNT PREFILL', amt, 'BALANCE BEFORE', before);
  console.log('VERIFY', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.problems));
  console.log('ERRORS', errors.slice(0,4));
  await b.close(); s.close(); process.exit(0);
})();
