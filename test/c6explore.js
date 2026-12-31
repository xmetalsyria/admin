const {open,signIn}=require('./lib2');
(async()=>{
  const {s,b,page}=await open();
  await signIn(page,'test@xmetal.com','123456');
  await page.click('#recordsButton'); await page.waitForTimeout(1500);
  const id=await page.evaluate(()=>{const el=document.querySelector('[data-edit-invoice]'); return el? el.getAttribute('data-edit-invoice'):null;});
  console.log('EDIT ID', id);
  if(id){ await page.click(`[data-edit-invoice="${id}"]`); await page.waitForTimeout(2000); }
  const ctrls=await page.evaluate(()=>{
    const m=document.getElementById('invoiceDetailsModal');
    return {open:m&&!m.hidden, items:[...m.querySelectorAll('input,button')].filter(e=>e.offsetParent!==null).map(e=>({id:e.id,cls:String(e.className).slice(0,34),type:e.type,val:e.value,txt:(e.textContent||'').trim().slice(0,18)})).slice(0,26)};
  });
  console.log(JSON.stringify(ctrls,null,1).slice(0,2200));
  await page.screenshot({path:'shots/c6-edit.png'});
  await b.close(); s.close(); process.exit(0);
})();
