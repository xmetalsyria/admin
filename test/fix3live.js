const {open,signIn,ensureCustomersModal}=require('./lib2');
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},'https://xmetalsyria.github.io/admin/');
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  // make sure a debt exists
  let cid=await page.evaluate(()=>{const c=window.XMetalCustomers.customers()[0]; return c?c.id:null;});
  if(!cid){
    await ensureCustomersModal(page);
    await page.click('#xmAddCustomer'); await page.waitForTimeout(600);
    await page.fill('#xmCustomerName','أبو محمد'); await page.fill('#xmCustomerPhone','0937000111');
    await page.click('#xmCustomerForm button[type="submit"]'); await page.waitForTimeout(2000);
    await page.evaluate(()=>{['customersModal','xmCustomerFormModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});});
    cid=await page.evaluate(()=>window.XMetalCustomers.customers()[0].id);
  }
  await page.evaluate(()=>document.querySelector('[data-sell-item="p3"]').click());
  await page.waitForTimeout(1300);
  await page.click('#saleCustomerBlock [data-xm-pay-type="debt"]'); await page.waitForTimeout(400);
  await page.selectOption('#saleCustomerSelect', cid); await page.waitForTimeout(500);
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(3500);
  await page.evaluate(()=>{const m=document.getElementById('saleModal'); if(m) m.hidden=true;});
  await page.waitForTimeout(500);
  // open the debts window, then the settlement from a row
  const mh=await page.evaluate(()=>document.getElementById('toolbarMenu').hidden);
  if(mh){ await page.click('#toolbarMenuButton'); await page.waitForTimeout(400); }
  await page.click('#xmMenuDebts'); await page.waitForTimeout(1400);
  const payBtn=await page.$('#xmDebtList [data-xm-pay]');
  if(!payBtn){ console.log('NO DEBT ROW'); await b.close(); process.exit(0); }
  await payBtn.click(); await page.waitForTimeout(1200);
  const st=await page.evaluate(()=>{
    const pay=document.getElementById('xmPaymentModal');
    const debts=document.getElementById('debtsModal');
    const payZ=Number(getComputedStyle(pay).zIndex), debtsZ=Number(getComputedStyle(debts).zIndex);
    const r=pay.querySelector('.xm-modal').getBoundingClientRect();
    const topEl=document.elementFromPoint(Math.round(r.left+r.width/2), Math.round(r.top+40));
    return {payOpen:!pay.hidden, payZ, debtsZ, onTop:Boolean(topEl&&topEl.closest('#xmPaymentModal'))};
  });
  console.log('LAYER', JSON.stringify(st));
  await page.screenshot({path:'shots/live-fix-layer.png'});
  // ledger label for a partial sale
  console.log('ERRORS', errors.slice(0,3));
  await b.close(); process.exit(0);
})();
