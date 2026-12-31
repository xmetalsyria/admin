const {open,signIn,addCustomer,ensureCustomersModal}=require('./lib2');
const {verify}=require('./verify');
const URL='https://xmetalsyria.github.io/admin/';
async function closeAll(page){ await page.evaluate(()=>{document.querySelectorAll('.below-cost-warning-global').forEach(n=>n.remove());['customersModal','customerDetailModal','xmPaymentModal','invoiceDetailsModal','invoiceSaleModal','saleModal','historyModal','xmCustomerFormModal','debtsModal','xmPaymentMethodsModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});}); await page.waitForTimeout(350);}
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const custs=await page.evaluate(()=>window.XMetalCustomers.customers());
  const cid=custs[0].id;
  const out=[]; const push=(n,ok,extra)=>out.push([n,ok,extra||'']);
  // A) partial sale 25 ل.س, paid 10 ل.س
  await page.evaluate(()=>document.querySelector('[data-sell-item="p3"]').click());
  await page.waitForTimeout(1300);
  const mode=await page.evaluate(()=>document.getElementById('saleModal').dataset.saleCurrency);
  if(mode==='primary'){ await page.click('#saleCurrencyToggle'); await page.waitForTimeout(500); }
  await page.evaluate(()=>{const el=document.getElementById('salePrice'); el.value=''; el.dispatchEvent(new Event('input',{bubbles:true}));});
  await page.type('#salePrice','25',{delay:12});
  await page.click('#saleCustomerBlock [data-xm-pay-type="partial"]'); await page.waitForTimeout(600);
  await page.selectOption('#saleCustomerSelect', cid); await page.waitForTimeout(500);
  await page.fill('#salePartialAmount','10'); await page.waitForTimeout(300);
  const pcur=await page.$('#salePartialCurrency'); if(pcur) await page.selectOption('#salePartialCurrency','secondary');
  await page.waitForTimeout(300);
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(1300);
  const warn=await page.$('.below-cost-confirm-save'); if(warn) await warn.click();
  await page.waitForTimeout(4200);
  await closeAll(page);
  let v=await verify(page); let s=v.snapshot.customers[0].summary;
  push('بيع جزئي 25 ل.س دُفع 10 (متبقي 15)', v.ok && s.secondary.balance===2115 && s.secondary.purchases===5025, JSON.stringify(s));
  // B) delete guard on a customer with debt
  await ensureCustomersModal(page); await page.waitForTimeout(600);
  const guard=await page.evaluate(async(cid)=>{
    const card=document.querySelector(`#xmCustomerCards [data-customer="${cid}"]`);
    const del=card.querySelector('[data-xm-delete]');
    if(!del) return 'no-delete-btn';
    del.click(); await new Promise(r=>setTimeout(r,400));
    const conf=document.querySelector('[data-xm-confirm-delete], .xm-confirm-ok');
    if(conf) conf.click();
    await new Promise(r=>setTimeout(r,1200));
    const err=document.getElementById('xmCustomerError');
    const txt=err?err.textContent.trim():'';
    return txt || (document.querySelector('.xm-toast')?document.querySelector('.xm-toast').textContent.trim():'no-message');
  },cid);
  await closeAll(page);
  v=await verify(page);
  push('منع حذف زبون عليه دين', v.ok && /دين|لا يمكن|مستحق/.test(guard), guard);
  // C) cancel the cash $45 sale
  await ensureCustomersModal(page); await page.waitForTimeout(600);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1500);
  const cardTxt=await page.evaluate(()=>{
    const btn=[...document.querySelectorAll('#customerDetailModal [data-cancel-sale]')].find(b=>!b.disabled);
    if(!btn) return null;
    const card=btn.closest('.xm-ledger-card');
    const t=card?card.textContent.replace(/\s+/g,' ').trim():'';
    btn.click(); return t.slice(0,150);
  });
  await page.waitForTimeout(1200);
  const conf=await page.evaluate(()=>{const c=document.querySelector('[data-xm-confirm], .xm-confirm-ok, #xmConfirmOk'); if(c){c.click(); return true;} return false;});
  await page.waitForTimeout(3500); await closeAll(page);
  v=await verify(page); s=v.snapshot.customers[0].summary;
  push('إلغاء بيع كاش 45 $', v.ok && !!cardTxt && s.primary.purchases===0 && s.primary.balance===0, (cardTxt||'no-card')+' | '+JSON.stringify(s));
  // D) full settlement
  await ensureCustomersModal(page); await page.waitForTimeout(600);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1400);
  await page.click('#customerDetailModal [data-xm-pay]'); await page.waitForTimeout(1000);
  const prefill=await page.evaluate(()=>document.getElementById('xmPaymentAmount').value);
  const settleBtn=await page.$('[data-xm-settle]'); if(settleBtn) await settleBtn.click();
  await page.waitForTimeout(600);
  const amt=await page.evaluate(()=>document.getElementById('xmPaymentAmount').value);
  await page.click('#xmPaymentForm button[type="submit"]'); await page.waitForTimeout(4000);
  const perr=await page.evaluate(()=>document.getElementById('xmPaymentError').textContent.trim());
  await closeAll(page);
  v=await verify(page); s=v.snapshot.customers[0].summary;
  push('سداد كامل المتبقي (مسبق '+prefill+'، بعد الزر '+amt+')', v.ok && !perr && s.secondary.balance===0, (perr||'ok')+' | '+JSON.stringify(s));
  console.log('RESULTS');
  out.forEach(r=>console.log(' •',r[0],'|',r[1]?'PASS':'FAIL','|',String(r[2]).slice(0,230)));
  console.log('ERRORS',errors.slice(0,4));
  await b.close(); process.exit(0);
})();
