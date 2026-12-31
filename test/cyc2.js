const {open,signIn,ensureCustomersModal}=require('./lib2');
const {verify}=require('./verify');
const URL='https://xmetalsyria.github.io/admin/';
const out=[]; const push=(n,ok,x)=>out.push([n,ok,x||'']);
async function cycles(page){ return page.evaluate(()=>[...document.querySelectorAll('#xmLedger .xm-cycle')].map(s=>({n:s.dataset.xmCycle||'cash', head:(s.querySelector('.xm-cycle-head')||{}).textContent.replace(/\s+/g,' ').trim(), cards:s.querySelectorAll('.xm-ledger-card').length}))); }
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456'); await page.waitForTimeout(1500);
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  // close the open cycle by paying the full remainder
  await ensureCustomersModal(page); await page.waitForTimeout(700);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1300);
  await page.click('#customerDetailModal [data-xm-jump-settle]'); await page.waitForTimeout(1600);
  const settle=await page.$('[data-xm-settle]'); if(settle) await settle.click();
  await page.waitForTimeout(600);
  const amt=await page.evaluate(()=>document.getElementById('xmPaymentAmount').value);
  await page.click('#xmPaymentForm button[type="submit"]'); await page.waitForTimeout(4000);
  await page.evaluate(()=>{['xmPaymentModal','debtsModal','customersModal','customerDetailModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});});
  let v=await verify(page);
  push('سداد كامل (المبلغ '+amt+')', v.ok && v.snapshot.customers[0].summary.secondary.balance===0, JSON.stringify(v.snapshot.customers[0].summary));
  await ensureCustomersModal(page); await page.waitForTimeout(700);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1800);
  const afterSettle=await cycles(page);
  push('الدورة أُغلقت وأصبحت أرشيفًا', afterSettle.some(c=>/مغلقة/.test(c.head||'')), JSON.stringify(afterSettle).slice(0,300));
  await page.screenshot({path:'shots/cycles-archived.png'});
  // start a new debt => new open cycle
  await page.evaluate(()=>{document.getElementById('customerDetailModal').hidden=true; document.getElementById('customersModal').hidden=true;});
  await page.evaluate(()=>document.querySelector('[data-sell-item="p3"]').click()); await page.waitForTimeout(1400);
  const mode=await page.evaluate(()=>document.getElementById('saleModal').dataset.saleCurrency);
  if(mode==='primary'){ await page.click('#saleCurrencyToggle'); await page.waitForTimeout(500); }
  await page.evaluate(()=>{const el=document.getElementById('salePrice'); el.value=''; el.dispatchEvent(new Event('input',{bubbles:true}));});
  await page.type('#salePrice','1200',{delay:12});
  await page.click('#saleCustomerBlock [data-xm-pay-type="debt"]'); await page.waitForTimeout(500);
  await page.selectOption('#saleCustomerSelect', cid); await page.waitForTimeout(400);
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(1300);
  const w=await page.$('.below-cost-confirm-save'); if(w) await w.click();
  await page.waitForTimeout(4000);
  await page.evaluate(()=>{document.querySelectorAll('.below-cost-warning-global').forEach(n=>n.remove()); document.getElementById('saleModal').hidden=true;});
  await ensureCustomersModal(page); await page.waitForTimeout(800);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1800);
  const afterNew=await cycles(page);
  push('دورة جديدة فُتحت بعد السداد', afterNew.some(c=>/جارية/.test(c.head||'')) && afterNew.length>=2, JSON.stringify(afterNew).slice(0,400));
  await page.screenshot({path:'shots/cycles-two.png'});
  console.log('RESULTS'); out.forEach(r=>console.log(' •',r[0],'|',r[1]?'PASS':'FAIL','|',String(r[2]).slice(0,360)));
  console.log('ERRORS',errors.slice(0,3)); await b.close(); process.exit(0);
})();
