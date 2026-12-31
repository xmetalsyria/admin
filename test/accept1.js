const {open,signIn,addCustomer,resetAll,ensureCustomersModal}=require('./lib2');
const {verify}=require('./verify');

async function closeAll(page){ await page.evaluate(()=>{['customersModal','customerDetailModal','xmPaymentModal','invoiceDetailsModal','invoiceSaleModal','saleModal','historyModal','xmCustomerFormModal','debtsModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});}); await page.waitForTimeout(400);}
async function pay(page,cid,amount){
  await closeAll(page); await ensureCustomersModal(page);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1200);
  await page.click('#customerDetailModal [data-xm-pay]'); await page.waitForTimeout(800);
  // the form opens in the secondary currency; pay in dollars for this scenario
  const label=await page.evaluate(()=>document.getElementById('xmPaymentCurrencyLabel').textContent);
  if(label!=='$'){ await page.click('#xmPaymentCurrencyToggle'); await page.waitForTimeout(400); }
  await page.fill('#xmPaymentAmount',String(amount)); await page.waitForTimeout(300);
  await page.click('#xmPaymentForm button[type="submit"]'); await page.waitForTimeout(3000);
}
(async()=>{
  const {b,s,page,errors}=await open({width:390,height:844}, process.env.LIVE||undefined);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await resetAll(page);
  await addCustomer(page,{name:'أبو محمد',phone:'0937000111',address:'بصرى الشام'});
  await closeAll(page);
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  // debt invoice 45
  await page.click('#invoiceSaleButton'); await page.waitForTimeout(1200);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(600);
  await page.click('#invoiceProductChoices [data-invoice-add-product="p3"]'); await page.waitForTimeout(500);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(400);
  await page.click('#invoiceCustomerBlock [data-xm-pay-type="debt"]'); await page.waitForTimeout(300);
  await page.selectOption('#invoiceCustomerSelect', cid); await page.waitForTimeout(500);
  await page.click('#continueInvoiceSetup'); await page.waitForTimeout(1500);
  await page.click('#saveInvoiceButton'); await page.waitForTimeout(4000);
  await closeAll(page);
  let v=await verify(page);
  console.log('A1 DEBT 45', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.problems));
  await pay(page,cid,20);
  v=await verify(page);
  console.log('A2 PAY 20', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.problems));
  await pay(page,cid,25);
  v=await verify(page);
  console.log('A3 PAY 25', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.snapshot.totals), JSON.stringify(v.problems));
  await page.screenshot({path:'shots/acc-ledger.png'});
  console.log('ERRORS', errors.slice(0,5));
  await b.close(); if(s) s.close(); process.exit(0);
})();
