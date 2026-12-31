const {open,signIn,ensureCustomersModal}=require('./lib2');
const {verify}=require('./verify');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  await signIn(page,'test@xmetal.com','123456');
  const v=await verify(page);
  const cid=await page.evaluate(()=>window.XMetalCustomers.customers()[0].id);
  await ensureCustomersModal(page); await page.waitForTimeout(800);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1600);
  const cards=await page.evaluate(()=>[...document.querySelectorAll('#xmLedger .xm-ledger-card')].slice(0,3).map(c=>c.textContent.replace(/\s+/g,' ').trim().slice(0,120)));
  await page.screenshot({path:'shots/live5-ledger.png'});
  const stats=await page.evaluate(()=>document.getElementById('xmCustomerStats').textContent.replace(/\s+/g,' ').trim());
  console.log('VERIFY', v.ok, JSON.stringify(v.snapshot.totals), JSON.stringify(v.problems));
  console.log('CARDS', JSON.stringify(cards,null,1).slice(0,700));
  console.log('STATS', stats);
  console.log('ERRORS', errors.slice(0,3));
  await b.close(); process.exit(0);
})();
