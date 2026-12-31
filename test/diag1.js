const {open,signIn,ensureCustomersModal}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await page.waitForTimeout(2500);
  const info=await page.evaluate(()=>({custs:(window.XMetalCustomers?window.XMetalCustomers.customers().length:-1),
    names:window.XMetalCustomers?window.XMetalCustomers.customers().map(c=>c.name+':'+c.id):[]}));
  console.log('INFO', JSON.stringify(info));
  const cid=info.names.length?info.names[0].split(':')[1]:'';
  if(cid){
    await ensureCustomersModal(page); await page.waitForTimeout(800);
    await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(4000);
    const led=await page.evaluate(()=>({cards:document.querySelectorAll('#xmLedger .xm-ledger-card').length, txt:(document.getElementById('xmLedger')||{}).textContent.slice(0,150)}));
    console.log('LEDGER', JSON.stringify(led));
  }
  console.log('ERRORS', errors.slice(0,3)); await b.close(); process.exit(0);
})();
