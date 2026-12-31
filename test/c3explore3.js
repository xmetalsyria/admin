const {open,signIn}=require('./lib2');
(async()=>{
  const {s,b,page}=await open();
  await signIn(page,'test@xmetal.com','123456');
  await page.click('#invoiceSaleButton'); await page.waitForTimeout(1200);
  await page.click('#invoiceProductDropdownToggle'); await page.waitForTimeout(800);
  const html=await page.evaluate(()=>{
    const box=document.getElementById('invoiceProductChoices');
    const row=box.firstElementChild;
    return {count:box.children.length, row: row? row.outerHTML.slice(0,900):'none'};
  });
  console.log(JSON.stringify(html,null,1));
  await b.close(); s.close(); process.exit(0);
})();
