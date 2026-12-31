const {open,signIn,addCustomer,resetAll}=require('./lib2');
const {verify}=require('./verify');
async function closeAll(page){ await page.evaluate(()=>{['customersModal','customerDetailModal','xmPaymentModal','invoiceDetailsModal','invoiceSaleModal','saleModal','historyModal','xmCustomerFormModal','debtsModal','xmPaymentMethodsModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});}); await page.waitForTimeout(400);}
(async()=>{
  const {b,s,page,errors}=await open({width:390,height:844});
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await resetAll(page);
  await addCustomer(page,{name:'أبو محمد',phone:'0937000111',address:'بصرى الشام'});
  await closeAll(page);
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  // invoice with partial payment
  await page.click('#invoiceSaleButton'); await page.waitForTimeout(1200);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(600);
  await page.click('#invoiceProductChoices [data-invoice-add-product="p3"]'); await page.waitForTimeout(500);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(400);
  await page.click('#invoiceCustomerBlock [data-xm-pay-type="partial"]'); await page.waitForTimeout(400);
  await page.selectOption('#invoiceCustomerSelect', cid); await page.waitForTimeout(600);
  const panel=await page.evaluate(()=>!document.getElementById('invoicePartial').hidden);
  await page.fill('#invoicePartialAmount','20'); await page.waitForTimeout(400);
  await page.screenshot({path:'shots/pt-invoice-partial.png'});
  await page.click('#continueInvoiceSetup'); await page.waitForTimeout(1500);
  await page.click('#saveInvoiceButton'); await page.waitForTimeout(4500);
  const err=await page.evaluate(()=>{const e=document.getElementById('invoiceError')||document.getElementById('invoiceDetailsError'); return e?e.textContent:'(no error element)';});
  if(err) console.log('INVOICE ERROR', err);
  await closeAll(page);
  let v=await verify(page);
  console.log('1 INVOICE PARTIAL panel='+panel, v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.problems));
  // quick sale partial
  await page.evaluate(()=>document.querySelector('[data-sell-item="p1"]').click());
  await page.waitForTimeout(1200);
  await page.click('#saleCustomerBlock [data-xm-pay-type="partial"]'); await page.waitForTimeout(400);
  await page.selectOption('#saleCustomerSelect', cid); await page.waitForTimeout(600);
  await page.fill('#salePartialAmount','10'); await page.waitForTimeout(400);
  await page.screenshot({path:'shots/pt-sale-partial.png'});
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(4000);
  const err2=await page.evaluate(()=>document.getElementById('saleError').textContent);
  if(err2) console.log('SALE ERROR', err2);
  await closeAll(page);
  v=await verify(page);
  console.log('2 SALE PARTIAL', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.snapshot.totals), JSON.stringify(v.problems));
  // badges in records
  await page.click('#recordsButton'); await page.waitForTimeout(1800);
  const badges=await page.evaluate(()=>[...document.querySelectorAll('.sale-pay-badge')].map(b=>b.textContent.trim()));
  const metas=await page.evaluate(()=>[...document.querySelectorAll('.sale-meta')].slice(0,3).map(m=>m.textContent.replace(/\s+/g,' ').trim().slice(0,90)));
  console.log('3 BADGES', JSON.stringify(badges));
  console.log('4 META', JSON.stringify(metas));
  await page.screenshot({path:'shots/pt-records.png'});
  console.log('ERRORS', errors.slice(0,5));
  await b.close(); s.close(); process.exit(0);
})();
