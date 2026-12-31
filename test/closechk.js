const {open,signIn}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await page.click('#recordsButton'); await page.waitForTimeout(1800);
  const sid=await page.evaluate(()=>{const e=document.querySelector('[data-edit-sale]'); return e?e.getAttribute('data-edit-sale'):null;});
  await page.click(`[data-edit-sale="${sid}"]`); await page.waitForTimeout(1800);
  await page.fill('#saleQuantity','3'); await page.waitForTimeout(600);
  await page.click('#saleForm button[type="submit"]');
  let closedAfter=null;
  for(let i=0;i<24;i++){
    await page.waitForTimeout(500);
    const hidden=await page.evaluate(()=>document.getElementById('saleModal').hidden);
    if(hidden){ closedAfter=(i+1)*0.5; break; }
  }
  console.log('MODAL CLOSED AFTER (s):', closedAfter);
  await b.close(); process.exit(0);
})();
