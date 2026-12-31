const {open,signIn,ensureCustomersModal}=require('./lib2');
(async()=>{
  const {b,page,errors}=await open({width:390,height:844});
  await signIn(page,'test@xmetal.com','123456');
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page); await page.waitForTimeout(800);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1500);
  const st=await page.evaluate(()=>({open:!document.getElementById('customerDetailModal').hidden, html:document.getElementById('xmCustomerDetail').innerHTML.slice(0,200)}));
  console.log('DETAIL', JSON.stringify(st).slice(0,400));
  console.log('ERRORS', errors.slice(0,6));
  await b.close(); process.exit(0);
})();
