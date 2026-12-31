const {open,signIn}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456'); await page.waitForTimeout(1500);
  await page.evaluate(()=>document.getElementById('xmMenuDebts').click()); await page.waitForTimeout(1500);
  await page.evaluate(()=>{const b=document.querySelector('[data-xm-debt-cycles]'); if(b) b.click();});
  await page.waitForTimeout(3000);
  const rows=await page.evaluate(()=>[...document.querySelectorAll('.xm-cycle-row')].map(r=>r.textContent.replace(/\s+/g,' ').trim()));
  console.log('ROWS', JSON.stringify(rows));
  await page.screenshot({path:'shots/debts-cycles.png'});
  await page.evaluate(()=>{const b=document.querySelector('[data-xm-cycle-export]'); if(b) b.click();});
  await page.waitForTimeout(7000);
  const st=await page.evaluate(()=>({open:(()=>{const m=document.getElementById('xmStatementPreviewModal');return m&&!m.hidden;})(), title:(document.getElementById('xmStatementPreviewTitle')||{}).textContent}));
  console.log('ST', JSON.stringify(st));
  console.log('ERRORS', errors.slice(0,3)); await b.close(); process.exit(0);
})();
