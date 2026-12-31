const {open,signIn}=require('./lib2');
(async()=>{
  const {s,b,page}=await open();
  await signIn(page,'test@xmetal.com','123456');
  await page.click('#recordsButton'); await page.waitForTimeout(1500);
  const id=await page.evaluate(()=>{const el=document.querySelector('[data-edit-invoice]'); return el? el.getAttribute('data-edit-invoice'):null;});
  await page.click(`[data-edit-invoice="${id}"]`); await page.waitForTimeout(2500);
  const st=await page.evaluate(()=>{
    const vis=[...document.querySelectorAll('.modal-backdrop')].filter(m=>!m.hidden).map(m=>m.id);
    const details=document.getElementById('invoiceDetailsModal');
    const inputs=details?[...details.querySelectorAll('input')].filter(e=>e.offsetParent!==null).map(e=>({id:e.id,cls:String(e.className).slice(0,30),val:e.value})):[];
    return {visible:vis, detailInputs:inputs.slice(0,12)};
  });
  console.log(JSON.stringify(st,null,1).slice(0,1800));
  await page.screenshot({path:'shots/c6-edit.png'});
  await b.close(); s.close(); process.exit(0);
})();
