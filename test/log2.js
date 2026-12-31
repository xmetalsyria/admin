const {open,signIn,ensureCustomersModal}=require('./lib2');
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},'https://xmetalsyria.github.io/admin/');
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1200);
  await page.click('#customerDetailModal [data-xm-pay]'); await page.waitForTimeout(900);
  const label=await page.evaluate(()=>document.getElementById('xmPaymentCurrencyLabel').textContent);
  if(label==='ل.س'){ await page.click('#xmPaymentCurrencyToggle'); await page.waitForTimeout(400); }
  await page.fill('#xmPaymentAmount','12'); await page.waitForTimeout(300);
  await page.click('#xmPaymentForm button[type="submit"]'); await page.waitForTimeout(3500);
  const entry=await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    const snap=await db.collection('users').doc(uid).collection('activityLog').orderBy('timestamp','desc').limit(3).get();
    return snap.docs.map(d=>{const v=d.data();return {entity:v.entity,details:v.details,method:(v.after||{}).methodName||null};});
  });
  console.log('LOG', JSON.stringify(entry));
  // open the operations log tab in records to see it rendered
  await page.evaluate(()=>{['customersModal','customerDetailModal','xmPaymentModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});});
  await page.click('#recordsButton'); await page.waitForTimeout(1600);
  await page.click('#operationsLogTab'); await page.waitForTimeout(1500);
  const shown=await page.evaluate(()=>document.getElementById('operationsLogPanel').textContent.replace(/\s+/g,' ').trim().slice(0,300));
  console.log('PANEL', shown);
  await page.screenshot({path:'shots/log-payment.png'});
  console.log('ERRORS', errors.slice(0,3));
  await b.close(); process.exit(0);
})();
