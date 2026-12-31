const {open,signIn,addCustomer,resetAll}=require('./lib2');
const {verify}=require('./verify');
async function closeAll(page){ await page.evaluate(()=>{['customersModal','customerDetailModal','xmPaymentModal','invoiceDetailsModal','invoiceSaleModal','saleModal','historyModal','xmCustomerFormModal','debtsModal','xmPaymentMethodsModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});}); await page.waitForTimeout(400);}
(async()=>{
  const {b,page,errors}=await open({width:390,height:844});
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await resetAll(page);
  await addCustomer(page,{name:'أبو محمد',phone:'0937000111'});
  await closeAll(page);
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  // clean partial sale: 25 $ item, 10 $ paid now
  await page.evaluate(()=>document.querySelector('[data-sell-item="p1"]').click());
  await page.waitForTimeout(1300);
  await page.click('#saleCustomerBlock [data-xm-pay-type="partial"]'); await page.waitForTimeout(400);
  await page.selectOption('#saleCustomerSelect', cid); await page.waitForTimeout(500);
  await page.fill('#salePartialAmount','10'); await page.waitForTimeout(400);
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(4000);
  await closeAll(page);
  let v=await verify(page);
  console.log('A CREATED', v.ok, JSON.stringify(v.snapshot.customers[0].summary));
  // edit it: paid 10 -> 18
  await page.click('#recordsButton'); await page.waitForTimeout(1800);
  const sid=await page.evaluate(()=>{const e=document.querySelector('[data-edit-sale]'); return e?e.getAttribute('data-edit-sale'):null;});
  await page.click(`[data-edit-sale="${sid}"]`); await page.waitForTimeout(1900);
  const restored=await page.evaluate(()=>({type:[...document.querySelectorAll('#saleCustomerBlock [data-xm-pay-type]')].filter(b=>b.classList.contains('is-active')).map(b=>b.textContent.trim()), paid:document.getElementById('salePartialAmount').value, panel:!document.getElementById('salePartial').hidden}));
  console.log('B RESTORED', JSON.stringify(restored));
  await page.fill('#salePartialAmount','18'); await page.waitForTimeout(600);
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(4500);
  const err=await page.evaluate(()=>document.getElementById('saleError').textContent);
  if(err) console.log('EDIT ERROR', err);
  await closeAll(page);
  v=await verify(page);
  const rows=await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    return (await db.collection('users').doc(uid).collection('customerMovements').get()).docs.map(d=>{const x=d.data();return {seq:x.seq,kind:x.kind,pd:x.paidDelta,bd:x.balanceDelta,after:x.balanceAfter};});
  });
  console.log('C AFTER EDIT', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.problems));
  console.log('D ROWS', JSON.stringify(rows));
  console.log('ERRORS', errors.slice(0,4));
  await b.close(); process.exit(0);
})();
