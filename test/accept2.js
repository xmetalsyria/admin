const {open,signIn,ensureCustomersModal}=require('./lib2');
const {verify}=require('./verify');
const URL='https://xmetalsyria.github.io/admin/';
async function closeAll(page){ await page.evaluate(()=>{['customersModal','customerDetailModal','xmPaymentModal','invoiceDetailsModal','invoiceSaleModal','saleModal','historyModal','xmCustomerFormModal','debtsModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});}); await page.waitForTimeout(400);}
(async()=>{
  const {b,s,page,errors}=await open({width:390,height:844}, process.env.LIVE||undefined);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  // cash invoice 25 linked
  await page.click('#invoiceSaleButton'); await page.waitForTimeout(1200);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(600);
  await page.click('#invoiceProductChoices [data-invoice-add-product="p1"]'); await page.waitForTimeout(500);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(400);
  await page.selectOption('#invoiceCustomerSelect', cid); await page.waitForTimeout(500);
  await page.click('#continueInvoiceSetup'); await page.waitForTimeout(1500);
  await page.click('#saveInvoiceButton'); await page.waitForTimeout(4000);
  await closeAll(page);
  let v=await verify(page);
  console.log('B1 CASH 25', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.problems));
  // cancel that invoice
  await page.click('#recordsButton'); await page.waitForTimeout(1800);
  const saleId=await page.evaluate(()=>{const b=document.querySelector('[data-cancel-sale]'); return b?b.getAttribute('data-cancel-sale'):null;});
  console.log('B2 CANCEL TARGET', saleId);
  await page.click(`[data-cancel-sale="${saleId}"]`); await page.waitForTimeout(4000);
  await closeAll(page);
  v=await verify(page);
  console.log('B3 AFTER CANCEL', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.problems));
  // quick debt sale 45
  await page.evaluate(()=>document.querySelector('[data-sell-item="p3"]').click());
  await page.waitForTimeout(1200);
  await page.click('#saleCustomerBlock [data-xm-pay-type="debt"]'); await page.waitForTimeout(400);
  await page.selectOption('#saleCustomerSelect', cid); await page.waitForTimeout(500);
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(3500);
  await closeAll(page);
  v=await verify(page);
  console.log('B4 QUICK DEBT', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.problems));
  // edit quick sale to 2
  await page.click('#recordsButton'); await page.waitForTimeout(1800);
  const sid=await page.evaluate(()=>{const el=document.querySelector('[data-edit-sale]'); return el?el.getAttribute('data-edit-sale'):null;});
  await page.click(`[data-edit-sale="${sid}"]`); await page.waitForTimeout(1800);
  await page.fill('#saleQuantity','2'); await page.waitForTimeout(600);
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(3500);
  await closeAll(page);
  v=await verify(page);
  console.log('B5 EDIT QTY2', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.snapshot.totals), JSON.stringify(v.problems));
  // delete block
  await ensureCustomersModal(page);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1200);
  await page.click('#customerDetailModal [data-xm-delete]'); await page.waitForTimeout(1500);
  const blocked=await page.evaluate(()=>({stillOpen:!document.getElementById('customerDetailModal').hidden, cards:document.querySelectorAll('#xmCustomerCards [data-customer]').length}));
  console.log('B6 DELETE BLOCK', JSON.stringify(blocked));
  console.log('ERRORS', errors.slice(0,5));
  await b.close(); if(s) s.close(); process.exit(0);
})();
