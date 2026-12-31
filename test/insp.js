const {open,signIn}=require('./lib2');
(async()=>{
  const {b,page}=await open();
  await signIn(page,'test@xmetal.com','123456');
  await page.click('#recordsButton'); await page.waitForTimeout(1600);
  const id=await page.evaluate(()=>{const el=document.querySelector('[data-edit-invoice]'); return el?el.getAttribute('data-edit-invoice'):null;});
  console.log('id',id);
  await page.click(`[data-edit-invoice="${id}"]`); await page.waitForTimeout(2500);
  await page.click('#continueInvoiceSetup'); await page.waitForTimeout(1800);
  const info=await page.evaluate(()=>{
    const body=document.getElementById('invoiceItemsBody');
    return {
      rowHtml: body? body.innerHTML.replace(/\s+/g,' ').slice(0,900):'NO BODY',
      total: (document.getElementById('invoiceDetailsTotal')||{}).textContent,
      disabled: document.getElementById('saveInvoiceButton').disabled
    };
  });
  console.log(JSON.stringify(info,null,1));
  await b.close(); process.exit(0);
})();
