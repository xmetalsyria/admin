const {open,signIn,addCustomer,state,resetCustomers,ensureCustomersModal}=require('./lib2');
(async()=>{
  const {s,b,page,errors}=await open();
  await signIn(page,'test@xmetal.com','123456');
  await resetCustomers(page);
  await addCustomer(page,{name:'أبو محمد',phone:'0937000111',address:'بصرى الشام'});
  await page.evaluate(()=>{const b=document.querySelector('#customersModal .close-button'); if(b) b.click();});
  await page.waitForTimeout(600);
  const customers=await page.evaluate(()=>window.XMetalCustomers.customers().map(c=>({id:c.id,name:c.name})));
  const cid=customers[0].id;
  // debt invoice: one battery (45)
  await page.click('#invoiceSaleButton'); await page.waitForTimeout(1200);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(600);
  await page.click('#invoiceProductChoices [data-invoice-add-product="p3"]'); await page.waitForTimeout(500);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(400);
  await page.click('#invoiceCustomerBlock [data-xm-pay-type="debt"]'); await page.waitForTimeout(400);
  await page.selectOption('#invoiceCustomerSelect', cid); await page.waitForTimeout(600);
  const hint=await page.textContent('#invoiceCustomerHint');
  await page.screenshot({path:'shots/c3-debt-block.png'});
  await page.click('#continueInvoiceSetup'); await page.waitForTimeout(1500);
  await page.screenshot({path:'shots/c3-details.png'});
  const detailsReady=await page.evaluate(()=>({open:!document.getElementById('invoiceDetailsModal').hidden, save: !!document.getElementById('saveInvoiceButton')}));
  console.log('DETAILS', JSON.stringify(detailsReady), 'HINT:', hint);
  await page.click('#saveInvoiceButton'); await page.waitForTimeout(4000);
  const after=await page.evaluate(async()=>{
    const uid=window.firebaseAuth.currentUser.uid; const db=window.getFirebaseDb();
    const movs=await db.collection('users').doc(uid).collection('customerMovements').get();
    const sales=await db.collection('users').doc(uid).collection('sales').get();
    const totals=(await db.collection('users').doc(uid).collection('stats').doc('customerTotals').get()).data();
    return {
      customers: window.XMetalCustomers.customers().map(c=>({name:c.name,summary:c.summary})),
      totals,
      movements: movs.docs.map(d=>({id:d.id,kind:d.data().kind,total:d.data().totalDelta,paid:d.data().paidDelta,bal:d.data().balanceDelta,after:d.data().balanceAfter,type:d.data().paymentType})),
      invoice: sales.docs.filter(d=>d.data().type==='invoice').map(d=>({id:d.id,total:d.data().totalAmount,cust:d.data().customerId,pay:d.data().paymentType,due:d.data().dueAmount}))
    };
  });
  console.log(JSON.stringify(after,null,1));
  console.log('ERRORS',errors.slice(0,6));
  await b.close(); s.close(); process.exit(0);
})();
