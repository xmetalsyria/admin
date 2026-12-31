const {open,signIn,ensureCustomersModal}=require('./lib2');
(async()=>{
  const {b,page}=await open({width:390,height:844});
  await signIn(page,'test@xmetal.com','123456');
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page); await page.waitForTimeout(900);
  const mine=await page.evaluate(()=>{const m=document.querySelector('#customersModal .xm-modal'); const r=m.getBoundingClientRect(); return {top:Math.round(r.top),bottom:Math.round(r.bottom),w:Math.round(r.width),radius:getComputedStyle(m).borderRadius};});
  await page.screenshot({path:'shots/full-customers.png'});
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1200);
  const det=await page.evaluate(()=>{const m=document.querySelector('#customerDetailModal .xm-modal'); const r=m.getBoundingClientRect(); return {top:Math.round(r.top),bottom:Math.round(r.bottom)};});
  await page.screenshot({path:'shots/full-detail.png'});
  await page.evaluate(()=>{['customersModal','customerDetailModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});});
  const mh=await page.evaluate(()=>document.getElementById('toolbarMenu').hidden);
  if(mh){ await page.click('#toolbarMenuButton'); await page.waitForTimeout(400); }
  await page.click('#xmMenuDebts'); await page.waitForTimeout(1200);
  const debts=await page.evaluate(()=>{const m=document.querySelector('#debtsModal .xm-modal'); const r=m.getBoundingClientRect(); return {top:Math.round(r.top),bottom:Math.round(r.bottom)};});
  await page.screenshot({path:'shots/full-debts.png'});
  console.log('CUSTOMERS', JSON.stringify(mine));
  console.log('DETAIL', JSON.stringify(det));
  console.log('DEBTS', JSON.stringify(debts));
  await b.close(); process.exit(0);
})();
