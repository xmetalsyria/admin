const {open,signIn,ensureCustomersModal}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456'); await page.waitForTimeout(1500);
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page); await page.waitForTimeout(800);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1800);
  await page.waitForFunction(()=>document.querySelectorAll('#xmLedger .xm-ledger-card').length>0,{timeout:20000}).catch(()=>{});
  const info=await page.evaluate(()=>({
    cycles:[...document.querySelectorAll('#xmLedger .xm-cycle')].map(s=>({n:s.dataset.xmCycle||'cash', head:s.querySelector('.xm-cycle-head')?s.querySelector('.xm-cycle-head').textContent.replace(/\s+/g,' ').trim():'', cards:s.querySelectorAll('.xm-ledger-card').length, hidden:(s.querySelector('.xm-cycle-body')||{}).hidden}))
  }));
  console.log('CYCLES', JSON.stringify(info));
  await page.screenshot({path:'shots/cycles-phone.png'});
  // expand an archived cycle if present
  const toggled=await page.evaluate(()=>{const t=[...document.querySelectorAll('[data-xm-cycle-toggle]')].find(b=>b.textContent.trim()==='عرض'); if(!t) return false; t.click(); return true;});
  await page.waitForTimeout(600);
  console.log('TOGGLED', toggled);
  await page.screenshot({path:'shots/cycles-expanded.png'});
  console.log('ERRORS', errors.slice(0,3)); await b.close(); process.exit(0);
})();
