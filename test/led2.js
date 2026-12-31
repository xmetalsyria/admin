const {open,signIn,ensureCustomersModal}=require('./lib2');
const {verify}=require('./verify');
(async()=>{
  const {b,page,errors}=await open({width:390,height:844});
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const cid=await page.evaluate(()=>window.XMetalCustomers.customers()[0].id);
  // partial sale 25 $, paid 10 $
  await page.evaluate(()=>document.querySelector('[data-sell-item="p1"]').click());
  await page.waitForTimeout(1300);
  await page.click('#saleCustomerBlock [data-xm-pay-type="partial"]'); await page.waitForTimeout(400);
  await page.selectOption('#saleCustomerSelect', cid); await page.waitForTimeout(500);
  await page.fill('#salePartialAmount','10'); await page.waitForTimeout(400);
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(4000);
  await page.evaluate(()=>{const m=document.getElementById('saleModal'); if(m) m.hidden=true;});
  await ensureCustomersModal(page); await page.waitForTimeout(700);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1600);
  const cards=await page.evaluate(()=>[...document.querySelectorAll('#xmLedger .xm-ledger-card')].map(c=>c.textContent.replace(/\s+/g,' ').trim().slice(0,160)));
  console.log('CARDS', JSON.stringify(cards,null,1).slice(0,1200));
  await page.screenshot({path:'shots/ledger-cards2.png'});
  const v=await verify(page);
  console.log('VERIFY', v.ok, JSON.stringify(v.problems));
  console.log('ERRORS', errors.slice(0,3));
  await b.close(); process.exit(0);
})();
