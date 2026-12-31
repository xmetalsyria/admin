const {open,signIn,ensureCustomersModal}=require('./lib2');
(async()=>{
  const {b,page,errors}=await open({width:390,height:844});
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const mh=await page.evaluate(()=>document.getElementById('toolbarMenu').hidden);
  if(mh){ await page.click('#toolbarMenuButton'); await page.waitForTimeout(400); }
  await page.click('#xmMenuPaymentMethods'); await page.waitForTimeout(1000);
  await page.fill('#xmMethodName','محفظة تجريبية');
  await page.click('#xmMethodForm button[type="submit"]'); await page.waitForTimeout(1800);
  await page.evaluate(()=>{document.getElementById('xmPaymentMethodsModal').hidden=true;});
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1200);
  await page.click('#customerDetailModal [data-xm-pay]'); await page.waitForTimeout(900);
  const mid=await page.evaluate(()=>{const o=[...document.querySelectorAll('#xmPaymentMethod option')].find(o=>o.textContent.includes('محفظة')); return o?o.value:null;});
  if(mid) await page.selectOption('#xmPaymentMethod',mid);
  await page.fill('#xmPaymentAmount','5');
  await page.click('#xmPaymentForm button[type="submit"]'); await page.waitForTimeout(3000);
  await page.evaluate(()=>{['customersModal','customerDetailModal','xmPaymentModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});});
  await page.waitForTimeout(400);
  const mh2=await page.evaluate(()=>document.getElementById('toolbarMenu').hidden);
  if(mh2){ await page.click('#toolbarMenuButton'); await page.waitForTimeout(400); }
  await page.click('#xmMenuPaymentMethods'); await page.waitForTimeout(1000);
  await page.click(`[data-xm-method-delete="${mid}"]`); await page.waitForTimeout(1800);
  const st=await page.evaluate(()=>({err:document.getElementById('xmMethodError').textContent,
    rows:[...document.querySelectorAll('#xmMethodList .xm-method-row')].map(r=>r.textContent.replace(/\s+/g,' ').trim())}));
  console.log('USED METHOD DELETE', JSON.stringify(st));
  const ledger=await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    const ms=(await db.collection('users').doc(uid).collection('customerMovements').get()).docs.map(d=>{const v=d.data();return {kind:v.kind,pd:v.paidDelta,m:v.methodName};});
    return ms;
  });
  console.log('MOVEMENTS', JSON.stringify(ledger));
  console.log('ERRORS', errors.slice(0,3));
  await b.close(); process.exit(0);
})();
