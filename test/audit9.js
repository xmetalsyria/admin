const {open,signIn}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await page.evaluate(()=>{
    const btns=[...document.querySelectorAll('button, [role="tab"], a')];
    const b=btns.find(x=>/سجل|السجل/.test((x.textContent||'').trim()) && x.offsetParent!==null);
    if(b) b.click();
  });
  await page.waitForTimeout(1500);
  await page.evaluate(()=>{const t=document.getElementById('operationsLogTab'); if(t) t.click();});
  await page.waitForTimeout(2500);
  const log=await page.evaluate(()=>{const el=document.getElementById('operationsLogList'); return el?el.textContent.replace(/\s+/g,' ').trim().slice(0,420):'no-el';});
  await page.screenshot({path:'shots/audit-opslog.png'});
  console.log('LOG', log);
  console.log('ERRORS', errors.slice(0,2)); await b.close(); process.exit(0);
})();
