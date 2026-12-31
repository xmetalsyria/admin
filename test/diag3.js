const {open,signIn,ensureCustomersModal}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  page.on('console',m=>{ const t=m.text(); if(/error|خطأ|permission|تعذر/i.test(t)) console.log('CONSOLE', t.slice(0,200)); });
  await signIn(page,'test@xmetal.com','123456'); await page.waitForTimeout(1500);
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page); await page.waitForTimeout(800);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1500);
  await page.waitForFunction(()=>document.querySelectorAll('#xmLedger .xm-ledger-card').length>0,{timeout:20000}).catch(()=>{});
  await page.click('#customerDetailModal [data-xm-export]');
  for(let i=0;i<8;i++){ await page.waitForTimeout(1200);
    const t=await page.evaluate(()=>({toast:(document.getElementById('toast')||{}).textContent, open:(()=>{const m=document.getElementById('xmStatementPreviewModal'); return m&&!m.hidden;})()}));
    if(t.toast||t.open) console.log('T'+i, JSON.stringify(t));
  }
  console.log('ERRORS', errors.slice(0,5)); await b.close(); process.exit(0);
})();
