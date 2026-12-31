const {open,signIn,ensureCustomersModal}=require('./lib2');
(async()=>{
  const {b,page,errors}=await open({width:390,height:844});
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const cid=await page.evaluate(()=>window.XMetalCustomers.customers()[0].id);
  await ensureCustomersModal(page); await page.waitForTimeout(700);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1600);
  const cards=await page.evaluate(()=>[...document.querySelectorAll('#xmLedger .xm-ledger-card')].map(c=>c.textContent.replace(/\s+/g,' ').trim().slice(0,140)));
  console.log('CARDS', JSON.stringify(cards,null,1).slice(0,900));
  await page.screenshot({path:'shots/ledger-cards.png'});
  console.log('ERRORS', errors.slice(0,3));
  await b.close(); process.exit(0);
})();
