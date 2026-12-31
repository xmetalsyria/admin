const {open,signIn}=require('./lib2');
const {verify}=require('./verify');
(async()=>{
  const {b,page,errors}=await open({width:390,height:844});
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const before=await page.evaluate(()=>window.XMetalCustomers.customers()[0].summary);
  await page.click('#recordsButton'); await page.waitForTimeout(1800);
  const sid=await page.evaluate(()=>{const e=document.querySelector('[data-edit-sale]'); return e?e.getAttribute('data-edit-sale'):null;});
  await page.click(`[data-edit-sale="${sid}"]`); await page.waitForTimeout(1800);
  const restored=await page.evaluate(()=>({type:[...document.querySelectorAll('#saleCustomerBlock [data-xm-pay-type]')].filter(b=>b.classList.contains('is-active')).map(b=>b.textContent.trim()),
    paid:document.getElementById('salePartialAmount')?document.getElementById('salePartialAmount').value:null,
    method:document.getElementById('salePartialMethod')?document.getElementById('salePartialMethod').value:null,
    panelHidden:document.getElementById('salePartial').hidden}));
  console.log('RESTORED', JSON.stringify(restored));
  await page.fill('#salePartialAmount','15'); await page.waitForTimeout(500);
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(4000);
  const err=await page.evaluate(()=>document.getElementById('saleError').textContent);
  if(err) console.log('EDIT ERROR', err);
  await page.evaluate(()=>{['saleModal','historyModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});});
  await page.waitForTimeout(500);
  const v=await verify(page);
  console.log('BEFORE', JSON.stringify({paid:before.totalPaid,balance:before.balance}));
  console.log('AFTER EDIT', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.problems));
  console.log('ERRORS', errors.slice(0,4));
  await b.close(); process.exit(0);
})();
