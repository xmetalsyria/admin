const {open,signIn,addCustomer,resetAll}=require('./lib2');
const {verify}=require('./verify');
async function closeAll(page){ await page.evaluate(()=>{['customersModal','customerDetailModal','xmPaymentModal','invoiceDetailsModal','invoiceSaleModal','historyModal','xmCustomerFormModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});}); await page.waitForTimeout(400);}
async function debtInvoice(page, productId, cid){
  await page.click('#invoiceSaleButton'); await page.waitForTimeout(1200);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(600);
  await page.click(`#invoiceProductChoices [data-invoice-add-product="${productId}"]`); await page.waitForTimeout(500);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(400);
  await page.click('#invoiceCustomerBlock [data-xm-pay-type="debt"]'); await page.waitForTimeout(300);
  await page.selectOption('#invoiceCustomerSelect', cid); await page.waitForTimeout(500);
  await page.click('#continueInvoiceSetup'); await page.waitForTimeout(1400);
  await page.click('#saveInvoiceButton'); await page.waitForTimeout(4000);
  const err=await page.evaluate(()=>{const e=document.getElementById('invoiceError'); return e?e.textContent:'';});
  if(err) console.log('INVOICE ERROR:', err);
}
(async()=>{
  const {s,b,page,errors}=await open();
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await resetAll(page);
  await addCustomer(page,{name:'أبو محمد',phone:'0937000111',address:'بصرى الشام'});
  await closeAll(page);
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await debtInvoice(page,'p3',cid);      // 45 debt
  await closeAll(page);
  const v1=await verify(page);
  console.log('1 SALE', v1.ok, JSON.stringify(v1.snapshot.customers[0].summary));

  // edit the invoice: the block must show the stored link
  await page.click('#recordsButton'); await page.waitForTimeout(1600);
  const id=await page.evaluate(()=>{const el=document.querySelector('[data-edit-invoice]'); return el?el.getAttribute('data-edit-invoice'):null;});
  await page.click(`[data-edit-invoice="${id}"]`); await page.waitForTimeout(2500);
  const restored=await page.evaluate(()=>({
    segActive: [...document.querySelectorAll('#invoiceCustomerBlock [data-xm-pay-type]')].filter(b=>b.classList.contains('is-active')).map(b=>b.textContent.trim()),
    selectValue: document.getElementById('invoiceCustomerSelect').value,
    hint: document.getElementById('invoiceCustomerHint').textContent
  }));
  console.log('2 EDIT RESTORED', JSON.stringify(restored));
  await page.screenshot({path:'shots/c6-edit-restored.png'});
  // add one more unit from the product dropdown, then continue and save
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(700);
  const other=await page.evaluate(()=>{const els=[...document.querySelectorAll('#invoiceProductChoices [data-invoice-add-product]')];
     const e=els.find(x=>x.getAttribute('data-invoice-add-product')!=='p3'); return e?e.getAttribute('data-invoice-add-product'):null;});
  console.log('3 ADD PRODUCT', other);
  await page.click(`#invoiceProductChoices [data-invoice-add-product="${other}"]`); await page.waitForTimeout(600);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(500);
  await page.screenshot({path:'shots/c6-edit-qty.png'});
  await page.click('#continueInvoiceSetup'); await page.waitForTimeout(1800);
  const saveReady=await page.evaluate(()=>({saveDisabled:document.getElementById('saveInvoiceButton').disabled,
     total:(document.getElementById('invoiceDetailsTotal')||{}).textContent||''}));
  console.log('4 SAVE READY', JSON.stringify(saveReady));
  await page.click('#saveInvoiceButton'); await page.waitForTimeout(4500);
  const v2=await verify(page);
  console.log('5 AFTER EDIT', v2.ok, JSON.stringify(v2.snapshot.customers[0].summary), JSON.stringify(v2.snapshot.totals), JSON.stringify(v2.problems));
  console.log('ERRORS', errors.slice(0,6));
  await b.close(); s.close(); process.exit(0);
})();
