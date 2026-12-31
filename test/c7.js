const {open,signIn,addCustomer,resetAll,ensureCustomersModal}=require('./lib2');
const {verify}=require('./verify');
async function closeAll(page){ await page.evaluate(()=>{['customersModal','customerDetailModal','xmPaymentModal','invoiceDetailsModal','invoiceSaleModal','saleModal','historyModal','xmCustomerFormModal','debtsModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});}); await page.waitForTimeout(400);}
(async()=>{
  const {b,s,page,errors}=await open();
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await resetAll(page);
  await addCustomer(page,{name:'أبو محمد',phone:'0937000111',address:'بصرى الشام'});
  await closeAll(page);
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  // quick debt sale
  await page.evaluate(()=>document.querySelector('[data-sell-item="p3"]').click());
  await page.waitForTimeout(1200);
  await page.fill('#saleQuantity','1'); await page.waitForTimeout(400);
  await page.click('#saleCustomerBlock [data-xm-pay-type="debt"]'); await page.waitForTimeout(400);
  await page.selectOption('#saleCustomerSelect', cid); await page.waitForTimeout(600);
  await page.screenshot({path:'shots/c7-quick-debt.png'});
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(3500);
  const err1=await page.evaluate(()=>{const e=document.getElementById('saleError'); return e?e.textContent:'';});
  if(err1) console.log('SALE ERROR',err1);
  await closeAll(page);
  let v=await verify(page);
  console.log('1 QUICK DEBT', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.snapshot.totals), JSON.stringify(v.problems));
  // edit quick sale quantity to 2
  await page.click('#recordsButton'); await page.waitForTimeout(1600);
  const sid=await page.evaluate(()=>{const el=document.querySelector('[data-edit-sale]'); return el?el.getAttribute('data-edit-sale'):null;});
  console.log('2 SALE ID', sid);
  await page.click(`[data-edit-sale="${sid}"]`); await page.waitForTimeout(1800);
  const restored=await page.evaluate(()=>({qty:document.getElementById('saleQuantity').value,
     seg:[...document.querySelectorAll('#saleCustomerBlock [data-xm-pay-type]')].filter(b=>b.classList.contains('is-active')).map(b=>b.textContent.trim()),
     cust:document.getElementById('saleCustomerSelect').value}));
  console.log('3 EDIT RESTORED', JSON.stringify(restored));
  await page.fill('#saleQuantity','2'); await page.waitForTimeout(500);
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(3500);
  const err2=await page.evaluate(()=>{const e=document.getElementById('saleError'); return e?e.textContent:'';});
  if(err2) console.log('EDIT SALE ERROR',err2);
  await closeAll(page);
  v=await verify(page);
  console.log('4 AFTER EDIT', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.snapshot.totals), JSON.stringify(v.problems));
  // full payment from customer detail
  await ensureCustomersModal(page);
  await page.click('#xmCustomerCards [data-xm-open], #xmCustomerCards .xm-customer-card'); await page.waitForTimeout(1200);
  await page.click('[data-xm-pay]'); await page.waitForTimeout(900);
  const due=await page.evaluate(()=>document.getElementById('xmPaymentAmount').value);
  await page.fill('#xmPaymentAmount','90'); await page.waitForTimeout(300);
  await page.screenshot({path:'shots/c7-payment.png'});
  await page.click('#xmPaymentForm button[type="submit"]'); await page.waitForTimeout(3000);
  await closeAll(page);
  v=await verify(page);
  console.log('5 AFTER PAY', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.snapshot.totals), JSON.stringify(v.problems));
  console.log('ERRORS',errors.slice(0,6));
  await b.close(); s.close(); process.exit(0);
})();
