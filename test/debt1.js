const {open,signIn}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456'); await page.waitForTimeout(1500);
  await page.evaluate(()=>document.getElementById('xmMenuDebts').click()); await page.waitForTimeout(1600);
  const rows=await page.evaluate(()=>({rows:document.querySelectorAll('#xmDebtList .xm-debt-row').length, btns:document.querySelectorAll('[data-xm-export-debt]').length}));
  await page.screenshot({path:'shots/debts-export.png'});
  await page.evaluate(()=>{const b=document.querySelector('[data-xm-export-debt]'); if(b) b.click();});
  await page.waitForTimeout(6500);
  const st=await page.evaluate(()=>({open:(()=>{const m=document.getElementById('xmStatementPreviewModal');return m&&!m.hidden;})(), title:(document.getElementById('xmStatementPreviewTitle')||{}).textContent}));
  console.log('ROWS', JSON.stringify(rows), 'ST', JSON.stringify(st));
  await page.setViewportSize({width:1280,height:1000}); await page.waitForTimeout(600);
  await page.screenshot({path:'shots/debts-export-stmt.png'});
  console.log('ERRORS', errors.slice(0,3)); await b.close(); process.exit(0);
})();
