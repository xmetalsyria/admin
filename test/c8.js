const {open,signIn,ensureCustomersModal}=require('./lib2');
const {verify}=require('./verify');
async function closeAll(page){ await page.evaluate(()=>{['customersModal','customerDetailModal','xmPaymentModal','invoiceDetailsModal','invoiceSaleModal','saleModal','historyModal','xmCustomerFormModal','debtsModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});}); await page.waitForTimeout(400);}
(async()=>{
  const {b,s,page,errors}=await open();
  page.on('dialog',d=>{console.log('DIALOG',d.message()); d.accept();});
  await signIn(page,'test@xmetal.com','123456');
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page);
  // full payment
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1200);
  await page.click('#customerDetailModal [data-xm-pay]'); await page.waitForTimeout(900);
  await page.fill('#xmPaymentAmount','45'); await page.waitForTimeout(400);
  await page.screenshot({path:'shots/c8-payment.png'});
  await page.click('#xmPaymentForm button[type="submit"]'); await page.waitForTimeout(3000);
  await closeAll(page);
  let v=await verify(page);
  console.log('1 AFTER PAY', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.snapshot.totals), JSON.stringify(v.problems));
  // statement copy
  await page.evaluate(()=>{ window.__copied=null; const orig=document.execCommand.bind(document);
    document.execCommand=function(cmd){ if(cmd==='copy'){ const t=document.activeElement; window.__copied=t&&t.value?t.value:null; } return orig(cmd); }; });
  await ensureCustomersModal(page);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1200);
  await page.screenshot({path:'shots/c8-detail.png'});
  await page.click('#customerDetailModal [data-xm-share]'); await page.waitForTimeout(1200);
  const copied=await page.evaluate(()=>window.__copied);
  console.log('2 STATEMENT TEXT >>>\n'+(copied||'(none)'));
  // search
  await closeAll(page); await ensureCustomersModal(page);
  await page.fill('#xmCustomerSearch','أبو'); await page.waitForTimeout(800);
  const hits=await page.evaluate(()=>document.querySelectorAll('#xmCustomerCards [data-customer]').length);
  await page.screenshot({path:'shots/c8-search.png'});
  await page.fill('#xmCustomerSearch','غير موجود'); await page.waitForTimeout(800);
  const none=await page.evaluate(()=>({cards:document.querySelectorAll('#xmCustomerCards [data-customer]').length, text:document.getElementById('xmCustomerCards').textContent.trim().slice(0,60)}));
  console.log('3 SEARCH hits='+hits, JSON.stringify(none));
  await page.fill('#xmCustomerSearch',''); await page.waitForTimeout(600);
  // debts screen
  await page.evaluate(()=>{document.getElementById('customersModal').hidden=true;});
  const menuHidden=await page.evaluate(()=>document.getElementById('toolbarMenu').hidden);
  if(menuHidden){ await page.click('#toolbarMenuButton'); await page.waitForTimeout(400); }
  await page.click('#xmMenuDebts'); await page.waitForTimeout(1500);
  await page.screenshot({path:'shots/c8-debts.png'});
  const debts=await page.evaluate(()=>({hero:document.getElementById('xmDebtHero').textContent.trim().slice(0,80), rows:document.querySelectorAll('#xmDebtList [data-customer]').length}));
  console.log('4 DEBTS', JSON.stringify(debts));
  await page.evaluate(()=>{document.getElementById('debtsModal').hidden=true;});
  // delete block: create debt then try delete
  await page.evaluate(()=>document.querySelector('[data-sell-item="p3"]').click());
  await page.waitForTimeout(1200);
  await page.click('#saleCustomerBlock [data-xm-pay-type="debt"]'); await page.waitForTimeout(400);
  await page.selectOption('#saleCustomerSelect', cid); await page.waitForTimeout(500);
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(3500);
  await closeAll(page);
  await ensureCustomersModal(page);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1200);
  await page.click('#customerDetailModal [data-xm-delete]'); await page.waitForTimeout(1500);
  const delState=await page.evaluate(()=>({modalOpen:!document.getElementById('customerDetailModal').hidden, notify:[...document.querySelectorAll('[class*=toast],[id*=toast],[class*=notify]')].map(n=>n.textContent.trim()).filter(Boolean).slice(0,2)}));
  console.log('5 DELETE WITH DEBT', JSON.stringify(delState));
  await page.screenshot({path:'shots/c8-delete-block.png'});
  v=await verify(page);
  console.log('6 FINAL', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.snapshot.totals), JSON.stringify(v.problems));
  console.log('ERRORS', errors.slice(0,6));
  await b.close(); s.close(); process.exit(0);
})();
