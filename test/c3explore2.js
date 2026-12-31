const {open,signIn}=require('./lib2');
(async()=>{
  const {s,b,page,errors}=await open();
  await signIn(page,'test@xmetal.com','123456');
  await page.click('#invoiceSaleButton'); await page.waitForTimeout(1200);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(800);
  const choices=await page.evaluate(()=>[...document.querySelectorAll('#invoiceProductChoices [data-item-id], #invoiceProductChoices button')].filter(e=>e.offsetParent).map(e=>({tag:e.tagName,id:e.id,cls:e.className.slice(0,40),item:e.dataset.itemId||'',text:(e.textContent||'').trim().slice(0,40)})).slice(0,8));
  console.log('CHOICES', JSON.stringify(choices,null,1));
  if(choices.length){ await page.evaluate(()=>{const el=document.querySelector('#invoiceProductChoices [data-item-id]')||document.querySelector('#invoiceProductChoices button'); el.click();}); }
  await page.waitForTimeout(1200);
  const after=await page.evaluate(()=>({lines:document.querySelectorAll('#invoiceSaleLines [data-line-id], #invoiceSaleLines .invoice-sale-line').length,
    total:(document.getElementById('invoiceSaleTotalPrice')||{}).textContent,
    continueVisible: !!document.getElementById('continueInvoiceSetup') && document.getElementById('continueInvoiceSetup').offsetParent!==null}));
  console.log('AFTER PICK', JSON.stringify(after));
  await page.screenshot({path:'shots/c3-step1.png'});
  await page.click('#continueInvoiceSetup'); await page.waitForTimeout(1500);
  const details=await page.evaluate(()=>{
    const m=document.getElementById('invoiceDetailsModal');
    const ctrls=[...m.querySelectorAll('button,input,select')].filter(e=>e.offsetParent!==null).map(e=>({id:e.id,tag:e.tagName,cls:String(e.className).slice(0,30),text:(e.textContent||'').trim().slice(0,26),val:e.value}));
    return {open:m&&!m.hidden, ctrls:ctrls.slice(0,30)};
  });
  console.log('DETAILS', JSON.stringify(details,null,1).slice(0,2500));
  await page.screenshot({path:'shots/c3-step2.png'});
  console.log('ERRORS',errors.slice(0,5));
  await b.close(); s.close(); process.exit(0);
})();
