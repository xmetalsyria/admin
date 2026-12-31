const {open,signIn,addCustomer,ensureCustomersModal}=require('./lib2');
const {verify}=require('./verify');
const URL='https://xmetalsyria.github.io/admin/';
async function closeAll(page){ await page.evaluate(()=>{['customersModal','customerDetailModal','xmPaymentModal','invoiceDetailsModal','invoiceSaleModal','saleModal','historyModal','xmCustomerFormModal','debtsModal','xmPaymentMethodsModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});}); await page.waitForTimeout(350);}
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  const results=[];
  // partial sale in lira: total 25, paid 10
  await page.evaluate(()=>document.querySelector('[data-sell-item="p3"]').click());
  await page.waitForTimeout(1300);
  const mode=await page.evaluate(()=>document.getElementById('saleModal').dataset.saleCurrency);
  if(mode==='primary'){ await page.click('#saleCurrencyToggle'); await page.waitForTimeout(500); }
  await page.evaluate(()=>{const el=document.getElementById('salePrice'); el.value=''; el.dispatchEvent(new Event('input',{bubbles:true}));});
  await page.type('#salePrice','25',{delay:12});
  await page.click('#saleCustomerBlock [data-xm-pay-type="partial"]'); await page.waitForTimeout(500);
  await page.selectOption('#saleCustomerSelect', cid); await page.waitForTimeout(500);
  const pf=await page.$('#salePaidAmount'); if(pf){ await page.fill('#salePaidAmount','10'); await page.waitForTimeout(300); }
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(4500);
  await closeAll(page);
  let v=await verify(page);
  results.push(['بيع جزئي 25 ل.س دُفع 10', v.ok, '', JSON.stringify(v.snapshot.customers[0].summary)]);
  // cancel the cash dollar sale from ledger
  await ensureCustomersModal(page); await page.waitForTimeout(800);
  const opened=await page.evaluate(async(cid)=>{ document.querySelector(`#xmCustomerCards [data-customer="${cid}"]`).click(); return true; },cid);
  await page.waitForTimeout(1500);
  const cancelInfo=await page.evaluate(()=>{
    const btn=[...document.querySelectorAll('#customerDetailModal .xm-cancel-sale')].find(b=>!b.disabled);
    if(!btn) return {found:false};
    const card=btn.closest('.xm-ledger-card');
    const t=card?card.textContent.replace(/\s+/g,' ').trim():'';
    btn.click(); return {found:true, card:t.slice(0,140)};
  });
  await page.waitForTimeout(1200);
  const conf=await page.$('.xm-confirm-cancel, .xm-confirm-ok, [data-xm-confirm]'); if(conf) await conf.click();
  await page.waitForTimeout(3500);
  await closeAll(page);
  v=await verify(page);
  results.push(['إلغاء فاتورة', v.ok && cancelInfo.found, JSON.stringify(cancelInfo), JSON.stringify(v.snapshot.customers[0].summary)]);
  // full settlement via button
  await ensureCustomersModal(page); await page.waitForTimeout(800);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1500);
  await page.click('#customerDetailModal [data-xm-pay]'); await page.waitForTimeout(900);
  const full=await page.$('#xmPayFull'); if(full){ await full.click(); await page.waitForTimeout(700); }
  const amt=await page.evaluate(()=>document.getElementById('xmPaymentAmount').value);
  await page.click('#xmPaymentForm button[type="submit"]'); await page.waitForTimeout(4000);
  const perr=await page.evaluate(()=>document.getElementById('xmPaymentError').textContent);
  await closeAll(page);
  v=await verify(page);
  results.push(['سداد كامل المتبقي (مبلغ '+amt+')', v.ok && !perr, perr||'ok', JSON.stringify(v.snapshot.customers[0].summary)]);
  console.log('RESULTS');
  results.forEach(r=>console.log(' •', r[0], '|', r[1]?'PASS':'FAIL', '|', String(r[2]).slice(0,160), '|', r[3]));
  console.log('ERRORS', errors.slice(0,4));
  await b.close(); process.exit(0);
})();
