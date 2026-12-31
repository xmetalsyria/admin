const {open,signIn,addCustomer,resetCustomers}=require('./lib2');
const {verify}=require('./verify');
async function closeAll(page){ await page.evaluate(()=>{['customersModal','customerDetailModal','xmPaymentModal','invoiceDetailsModal','invoiceSaleModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});}); await page.waitForTimeout(300);}
async function debtInvoice(page, cid, productId){
  await page.click('#invoiceSaleButton'); await page.waitForTimeout(1200);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(600);
  await page.click(`#invoiceProductChoices [data-invoice-add-product="${productId}"]`); await page.waitForTimeout(500);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(400);
  await page.click('#invoiceCustomerBlock [data-xm-pay-type="debt"]'); await page.waitForTimeout(300);
  await page.selectOption('#invoiceCustomerSelect', cid); await page.waitForTimeout(500);
  await page.click('#continueInvoiceSetup'); await page.waitForTimeout(1400);
  await page.click('#saveInvoiceButton'); await page.waitForTimeout(4000);
}
async function pay(page, amount, note){
  await page.evaluate(()=>{const b=document.querySelector('#customerDetailModal [data-xm-pay]'); if(b) b.click();});
  await page.waitForTimeout(800);
  await page.fill('#xmPaymentAmount', String(amount));
  if(note) await page.fill('#xmPaymentNote', note);
  await page.click('#xmPaymentForm button[type="submit"]');
  await page.waitForTimeout(2500);
}
(async()=>{
  const {s,b,page,errors}=await open();
  await signIn(page,'test@xmetal.com','123456');
  await resetCustomers(page);
  await addCustomer(page,{name:'أبو محمد',phone:'0937000111'});
  await page.evaluate(()=>{const b=document.querySelector('#customersModal .close-button'); if(b) b.click();});
  await page.waitForTimeout(500);
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;

  await debtInvoice(page, cid, 'p3');       // 45 debt
  console.log('AFTER DEBT SALE', JSON.stringify((await verify(page))));

  // partial payment 20 from the customer screen
  await page.evaluate(()=>{const b=document.querySelector('#customersModal .close-button'); if(b) b.click();});
  await page.click('#toolbarMenuButton'); await page.waitForTimeout(300);
  await page.click('#xmMenuCustomers'); await page.waitForTimeout(700);
  await page.click('[data-customer]'); await page.waitForTimeout(1500);
  await pay(page, 20, 'دفعة أولى');
  console.log('AFTER PARTIAL', JSON.stringify((await verify(page))));
  await page.screenshot({path:'shots/c4-ledger.png'});

  // full settlement of the remaining 25
  await pay(page, 25, 'تسديد كامل');
  console.log('AFTER FULL', JSON.stringify((await verify(page))));
  await page.screenshot({path:'shots/c4-paid.png'});
  console.log('ERRORS', errors.slice(0,6));
  await b.close(); s.close(); process.exit(0);
})();
