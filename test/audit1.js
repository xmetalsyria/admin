const {open,signIn,addCustomer,resetAll,ensureCustomersModal}=require('./lib2');
const {verify}=require('./verify');
const URL='https://xmetalsyria.github.io/admin/';
async function closeAll(page){ await page.evaluate(()=>{['customersModal','customerDetailModal','xmPaymentModal','invoiceDetailsModal','invoiceSaleModal','saleModal','historyModal','xmCustomerFormModal','debtsModal','xmPaymentMethodsModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});}); await page.waitForTimeout(350);}
async function cardText(page){ return page.evaluate(()=>{const c=document.querySelector('#xmCustomerCards [data-customer]'); return c?c.textContent.replace(/\s+/g,' ').trim():'';});}
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await resetAll(page);
  await addCustomer(page,{name:'أبو محمد',phone:'0937000111'});
  await closeAll(page);
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  const results=[];
  // 1) debt sale in lira 5000
  await page.evaluate(()=>document.querySelector('[data-sell-item="p3"]').click());
  await page.waitForTimeout(1300);
  await page.evaluate(()=>{const el=document.getElementById('salePrice'); el.value=''; el.dispatchEvent(new Event('input',{bubbles:true}));});
  await page.type('#salePrice','5000',{delay:12});
  await page.click('#saleCustomerBlock [data-xm-pay-type="debt"]'); await page.waitForTimeout(400);
  await page.selectOption('#saleCustomerSelect', cid); await page.waitForTimeout(500);
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(1200);
  const warn=await page.$('.below-cost-confirm-save'); if(warn) await warn.click();
  await page.waitForTimeout(4000); await closeAll(page);
  let v=await verify(page); await ensureCustomersModal(page); await page.waitForTimeout(700);
  results.push(['بيع دين 5000 ل.س', v.ok, await cardText(page), JSON.stringify(v.snapshot.customers[0].summary)]);
  // 2) cross-currency payment 0.20 $
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1400);
  await page.click('#customerDetailModal [data-xm-pay]'); await page.waitForTimeout(900);
  const label=await page.evaluate(()=>document.getElementById('xmPaymentCurrencyLabel').textContent);
  if(label!=='$'){ await page.click('#xmPaymentCurrencyToggle'); await page.waitForTimeout(400); }
  await page.fill('#xmPaymentAmount','0.20'); await page.waitForTimeout(300);
  await page.click('#xmPaymentForm button[type="submit"]'); await page.waitForTimeout(3500);
  const perr=await page.evaluate(()=>document.getElementById('xmPaymentError').textContent);
  await closeAll(page);
  v=await verify(page);
  results.push(['سداد 0.20 $ عبر العملتين', v.ok && !perr, perr||'ok', JSON.stringify(v.snapshot.customers[0].summary)]);
  // 3) cash sale in dollars 45
  await page.evaluate(()=>document.querySelector('[data-sell-item="p3"]').click());
  await page.waitForTimeout(1300);
  const mode=await page.evaluate(()=>document.getElementById('saleModal').dataset.saleCurrency);
  if(mode==='secondary'){ await page.click('#saleCurrencyToggle'); await page.waitForTimeout(500); }
  await page.evaluate(()=>{const el=document.getElementById('salePrice'); el.value=''; el.dispatchEvent(new Event('input',{bubbles:true}));});
  await page.type('#salePrice','45',{delay:12});
  await page.click('#saleCustomerBlock [data-xm-pay-type="cash"]'); await page.waitForTimeout(400);
  await page.selectOption('#saleCustomerSelect', cid); await page.waitForTimeout(500);
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(4000);
  await closeAll(page);
  v=await verify(page);
  results.push(['بيع كاش 45 $', v.ok, '', JSON.stringify(v.snapshot.customers[0].summary)]);
  console.log('RESULTS');
  results.forEach(r=>console.log(' •', r[0], '|', r[1]?'PASS':'FAIL', '|', String(r[2]).slice(0,120), '|', r[3]));
  console.log('ERRORS', errors.slice(0,4));
  await b.close(); process.exit(0);
})();
