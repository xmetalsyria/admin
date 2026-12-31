const {open,signIn,addCustomer,resetAll}=require('./lib2');
async function closeAll(page){ await page.evaluate(()=>{['customersModal','customerDetailModal','xmPaymentModal','invoiceDetailsModal','invoiceSaleModal','historyModal','xmCustomerFormModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});}); await page.waitForTimeout(400);}
async function dump(page,label){
  const d=await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    const ms=(await db.collection('users').doc(uid).collection('customerMovements').get()).docs.map(d=>{const v=d.data();return {id:d.id,kind:v.kind,bd:v.balanceDelta,pd:v.paidDelta,td:v.totalDelta,seq:v.seq};});
    const st=(await db.collection('users').doc(uid).collection('stats').doc('customerTotals').get()).data();
    return {movements:ms,totals:st};
  });
  console.log(label, JSON.stringify(d));
}
(async()=>{
  const {b,s,page,errors}=await open();
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await resetAll(page); await dump(page,'AFTER RESET');
  await addCustomer(page,{name:'أبو محمد',phone:'0937000111',address:'بصرى الشام'});
  await closeAll(page); await dump(page,'AFTER CUSTOMER');
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  // debt invoice 45
  await page.click('#invoiceSaleButton'); await page.waitForTimeout(1200);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(600);
  await page.click('#invoiceProductChoices [data-invoice-add-product="p3"]'); await page.waitForTimeout(500);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(400);
  await page.click('#invoiceCustomerBlock [data-xm-pay-type="debt"]'); await page.waitForTimeout(300);
  await page.selectOption('#invoiceCustomerSelect', cid); await page.waitForTimeout(500);
  await page.click('#continueInvoiceSetup'); await page.waitForTimeout(1400);
  await page.click('#saveInvoiceButton'); await page.waitForTimeout(4000);
  await closeAll(page); await dump(page,'AFTER INVOICE');
  // edit: add p1
  await page.click('#recordsButton'); await page.waitForTimeout(1600);
  const id=await page.evaluate(()=>{const el=document.querySelector('[data-edit-invoice]'); return el?el.getAttribute('data-edit-invoice'):null;});
  await page.click(`[data-edit-invoice="${id}"]`); await page.waitForTimeout(2500);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(600);
  await page.click('#invoiceProductChoices [data-invoice-add-product="p1"]'); await page.waitForTimeout(600);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(400);
  await page.click('#continueInvoiceSetup'); await page.waitForTimeout(1800);
  const dis=await page.evaluate(()=>document.getElementById('saveInvoiceButton').disabled);
  console.log('SAVE ENABLED AFTER CONTINUE (no field touched):', !dis);
  await page.click('#saveInvoiceButton'); await page.waitForTimeout(5000);
  await closeAll(page); await dump(page,'AFTER EDIT');
  console.log('ERRORS',errors.slice(0,5));
  await b.close(); s.close(); process.exit(0);
})();
