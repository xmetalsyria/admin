const {open,signIn,ensureCustomersModal}=require('./lib2');
(async()=>{
  const {b,page,errors}=await open({width:390,height:844});
  await signIn(page,'test@xmetal.com','123456');
  const cid=await page.evaluate(()=>window.XMetalCustomers.customers()[0].id);
  await ensureCustomersModal(page); await page.waitForTimeout(800);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1600);
  const st=await page.evaluate(()=>({len:document.getElementById('xmCustomerDetail').innerHTML.length, pay:!!document.querySelector('#customerDetailModal [data-xm-pay]'), txt:document.getElementById('xmCustomerDetail').textContent.replace(/\s+/g,' ').slice(0,120)}));
  console.log('DETAIL', JSON.stringify(st));
  console.log('ERRORS', errors.slice(0,5));
  await b.close(); process.exit(0);
})();
