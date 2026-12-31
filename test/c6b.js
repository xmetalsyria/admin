const {open,signIn}=require('./lib2');
const {verify}=require('./verify');
(async()=>{
  const {b,s,page,errors}=await open();
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await page.click('#recordsButton'); await page.waitForTimeout(1600);
  const id=await page.evaluate(()=>{const el=document.querySelector('[data-edit-invoice]'); return el?el.getAttribute('data-edit-invoice'):null;});
  await page.click(`[data-edit-invoice="${id}"]`); await page.waitForTimeout(2500);
  const other=await page.evaluate(()=>{const els=[...document.querySelectorAll('#invoiceProductChoices [data-invoice-add-product]')]; return els.length;});
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(600);
  await page.click('#invoiceProductChoices [data-invoice-add-product="p1"]'); await page.waitForTimeout(600);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(400);
  await page.click('#continueInvoiceSetup'); await page.waitForTimeout(1800);
  let st=await page.evaluate(()=>({dis:document.getElementById('saveInvoiceButton').disabled, where:document.getElementById('saveInvoiceButton').parentElement.className, detailsHidden:document.getElementById('invoiceDetailsModal').hidden}));
  console.log('A AFTER CONTINUE', JSON.stringify(st));
  await page.fill('#invoiceNote','تعديل تجريبي'); await page.waitForTimeout(900);
  st=await page.evaluate(()=>({dis:document.getElementById('saveInvoiceButton').disabled}));
  console.log('B AFTER NOTE', JSON.stringify(st));
  await page.screenshot({path:'shots/c6-edit-details.png'});
  if(st.dis){ console.log('STILL DISABLED - skipping save'); }
  else {
    await page.click('#saveInvoiceButton'); await page.waitForTimeout(5000);
    const err=await page.evaluate(()=>{const e=document.getElementById('invoiceError'); return e?e.textContent:'';});
    if(err) console.log('INVOICE ERROR:',err);
    const v=await verify(page);
    console.log('C AFTER EDIT', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.snapshot.totals), JSON.stringify(v.problems));
  }
  console.log('ERRORS',errors.slice(0,5));
  await b.close(); s.close(); process.exit(0);
})();
