const {open,signIn,resetCustomers}=require('./lib2');
(async()=>{
  const {s,b,page,errors}=await open();
  await signIn(page,'test@xmetal.com','123456');
  await page.click('#invoiceSaleButton'); await page.waitForTimeout(1500);
  const info=await page.evaluate(()=>{
    const m=document.getElementById('invoiceSaleModal');
    const vis=[...m.querySelectorAll('button,select,input')].filter(e=>e.offsetParent!==null).map(e=>({id:e.id,tag:e.tagName,cls:e.className,text:(e.textContent||'').trim().slice(0,30),ph:e.placeholder||''}));
    return {open:!m.hidden, controls:vis.slice(0,40), block: !!document.getElementById('invoiceCustomerBlock')};
  });
  console.log(JSON.stringify(info,null,1).slice(0,3000));
  await page.screenshot({path:'shots/c3-invoice-open.png'});
  console.log('ERRORS',errors.slice(0,5));
  await b.close(); s.close(); process.exit(0);
})();
