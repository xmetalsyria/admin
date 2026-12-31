const {open,signIn,addCustomer,resetCustomers}=require('./lib2');
const {verify}=require('./verify');
async function closeAll(page){ await page.evaluate(()=>{['customersModal','customerDetailModal','xmPaymentModal','invoiceDetailsModal','invoiceSaleModal','historyModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});}); await page.waitForTimeout(400);}
async function invoice(page,{productId, customerId, type}){
  await page.click('#invoiceSaleButton'); await page.waitForTimeout(1200);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(600);
  await page.click(`#invoiceProductChoices [data-invoice-add-product="${productId}"]`); await page.waitForTimeout(500);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(400);
  if(type==='debt'){ await page.click('#invoiceCustomerBlock [data-xm-pay-type="debt"]'); await page.waitForTimeout(300); }
  if(customerId){ await page.selectOption('#invoiceCustomerSelect', customerId); await page.waitForTimeout(500); }
  await page.click('#continueInvoiceSetup'); await page.waitForTimeout(1400);
  await page.click('#saveInvoiceButton'); await page.waitForTimeout(4000);
}
async function invoices(page){
  return page.evaluate(async()=>{
    const uid=window.firebaseAuth.currentUser.uid;
    const snap=await window.getFirebaseDb().collection('users').doc(uid).collection('sales').get();
    return snap.docs.filter(d=>d.data().type==='invoice').map(d=>({id:d.id,total:d.data().totalAmount,status:d.data().status,cust:d.data().customerId,pay:d.data().paymentType}));
  });
}
(async()=>{
  const {s,b,page,errors}=await open();
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await resetCustomers(page);
  await addCustomer(page,{name:'أبو محمد',phone:'0937000111'});
  await closeAll(page);
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;

  await invoice(page,{productId:'p3',customerId:cid,type:'debt'});   // 45 debt
  await closeAll(page);
  console.log('1 DEBT SALE', JSON.stringify(await verify(page)));

  await invoice(page,{productId:'p1',customerId:cid,type:'cash'});   // 25 cash
  await closeAll(page);
  const v2=await verify(page);
  console.log('2 CASH SALE', JSON.stringify({ok:v2.ok,problems:v2.problems,summary:v2.snapshot.customers[0].summary,totals:v2.snapshot.totals}));

  const invs=await invoices(page);
  const debtInv=invs.find(i=>i.pay==='debt'&&i.status!=='cancelled');
  console.log('INVOICES', JSON.stringify(invs));

  // cancel the debt invoice from the records screen
  await page.click('#recordsButton'); await page.waitForTimeout(1500);
  await page.screenshot({path:'shots/c5-records.png'});
  const hasButton=await page.evaluate((id)=>!!document.querySelector(`[data-cancel-sale="${id}"]`), debtInv.id);
  console.log('CANCEL BUTTON', hasButton);
  if(hasButton){
    await page.click(`[data-cancel-sale="${debtInv.id}"]`);
    await page.waitForTimeout(5000);
  }
  const v3=await verify(page);
  console.log('3 AFTER CANCEL', JSON.stringify({ok:v3.ok,problems:v3.problems,summary:v3.snapshot.customers[0].summary,totals:v3.snapshot.totals,movements:v3.snapshot.movements.map(m=>m.kind)}));
  await page.screenshot({path:'shots/c5-after-cancel.png'});
  console.log('ERRORS', errors.slice(0,6));
  await b.close(); s.close(); process.exit(0);
})();
