const {open,signIn,ensureCustomersModal}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456'); await page.waitForTimeout(1500);
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page); await page.waitForTimeout(700);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1800);
  const ex=await page.evaluate(()=>{const b=document.querySelector('[data-xm-cycle-export="1"]'); if(!b) return 'no-btn'; b.click(); return 'clicked';});
  await page.waitForTimeout(6500);
  const st=await page.evaluate(()=>({open:(()=>{const m=document.getElementById('xmStatementPreviewModal');return m&&!m.hidden;})(), title:(document.getElementById('xmStatementPreviewTitle')||{}).textContent, pages:(document.getElementById('xmStatementPreviewContent')||{children:[]}).children.length}));
  console.log('EXPORT', ex, JSON.stringify(st));
  await page.setViewportSize({width:1280,height:1000}); await page.waitForTimeout(700);
  await page.screenshot({path:'shots/cycle-export.png'});
  console.log('ERRORS', errors.slice(0,3)); await b.close(); process.exit(0);
})();
