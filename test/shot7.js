const {open,signIn,ensureCustomersModal}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page); await page.waitForTimeout(800);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1600);
  const cls=await page.evaluate(()=>[...document.querySelectorAll('.xm-ledger-amount')].map(e=>({c:e.className, t:e.textContent.trim().slice(0,14)})));
  await page.screenshot({path:'shots/audit-detail-dark2.png'});
  console.log('CLASSES', JSON.stringify(cls).slice(0,400));
  console.log('ERRORS', errors.slice(0,2)); await b.close(); process.exit(0);
})();
