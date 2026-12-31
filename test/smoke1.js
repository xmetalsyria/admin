const {open,signIn,ensureCustomersModal}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456'); await page.waitForTimeout(1500);
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page); await page.waitForTimeout(800);
  const stats=await page.evaluate(()=>document.getElementById('xmCustomerStats').textContent.replace(/\s+/g,' ').trim());
  await page.screenshot({path:'shots/cust-no-totals.png'});
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1200);
  await page.click('#customerDetailModal [data-xm-jump-settle]'); await page.waitForTimeout(1600);
  const st=await page.evaluate(()=>({debts:!document.getElementById('debtsModal').hidden, pay:!document.getElementById('xmPaymentModal').hidden,
    amount:(document.getElementById('xmPaymentAmount')||{}).value, cust:(document.getElementById('xmPaymentCustomer')||{}).textContent}));
  console.log('STATS', stats); console.log('JUMP', JSON.stringify(st));
  await page.screenshot({path:'shots/jump-settle.png'});
  console.log('ERRORS', errors.slice(0,3)); await b.close(); process.exit(0);
})();
