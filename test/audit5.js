const {open,signIn,addCustomer,resetAll,ensureCustomersModal}=require('./lib2');
const {verify}=require('./verify');
const URL='https://xmetalsyria.github.io/admin/';
const out=[]; const push=(n,ok,x)=>out.push([n,ok,x||'']);
async function hideAll(page){ await page.evaluate(()=>{document.querySelectorAll('.below-cost-warning-global').forEach(n=>n.remove());['customersModal','customerDetailModal','xmPaymentModal','saleModal','historyModal','xmCustomerFormModal','debtsModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});}); await page.waitForTimeout(300);}
async function sale(page,cid,{price,type,cur}){
  await page.evaluate(()=>document.querySelector('[data-sell-item="p3"]').click());
  await page.waitForTimeout(1300);
  const mode=await page.evaluate(()=>document.getElementById('saleModal').dataset.saleCurrency);
  if(mode!==cur){ await page.click('#saleCurrencyToggle'); await page.waitForTimeout(500); }
  await page.evaluate(()=>{const el=document.getElementById('salePrice'); el.value=''; el.dispatchEvent(new Event('input',{bubbles:true}));});
  await page.type('#salePrice',price,{delay:12});
  await page.click(`#saleCustomerBlock [data-xm-pay-type="${type}"]`); await page.waitForTimeout(500);
  await page.selectOption('#saleCustomerSelect', cid); await page.waitForTimeout(400);
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(1300);
  const w=await page.$('.below-cost-confirm-save'); if(w) await w.click();
  await page.waitForTimeout(3800); await hideAll(page);
}
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await resetAll(page);
  await addCustomer(page,{name:'أبو علي',phone:'0937000222'});
  await hideAll(page);
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await sale(page,cid,{price:'3000',type:'debt',cur:'secondary'});
  await sale(page,cid,{price:'45',type:'cash',cur:'primary'});
  let v=await verify(page);
  push('تهيئة: دين 3,000 ل.س + كاش 45 $', v.ok && v.snapshot.customers[0].summary.secondary.balance===3000 && v.snapshot.customers[0].summary.primary.purchases===45, JSON.stringify(v.snapshot.customers[0].summary));
  // delete guard
  await ensureCustomersModal(page); await page.waitForTimeout(700);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1400);
  const del=await page.$('#customerDetailModal [data-xm-delete]');
  let toast='no-btn';
  if(del){ await del.click(); await page.waitForTimeout(900); toast=await page.evaluate(()=>{const t=document.getElementById('toast'); return t?t.textContent.trim():'';}); }
  await hideAll(page);
  v=await verify(page);
  push('منع حذف زبون عليه دين', v.ok && /لا يمكن حذف/.test(toast) && v.snapshot.customers.length===1, toast);
  // cancel the cash dollar sale from records
  await page.evaluate(()=>{const btns=[...document.querySelectorAll('button, [role="tab"], a')]; const b=btns.find(x=>/سجل|السجل/.test((x.textContent||'').trim()) && x.offsetParent!==null); if(b) b.click();});
  await page.waitForTimeout(1800);
  const clicked=await page.evaluate(()=>{
    const cards=[...document.querySelectorAll('article')].filter(a=>a.querySelector('[data-cancel-sale]'));
    const target=cards.find(a=>/كاش|نقدي/.test(a.textContent) && /45/.test(a.textContent));
    if(!target) return 'no-target; cards='+cards.length;
    const t=target.textContent.replace(/\s+/g,' ').trim().slice(0,80);
    target.querySelector('[data-cancel-sale]').click(); return t;
  });
  await page.waitForTimeout(3500);
  v=await verify(page); const s=v.snapshot.customers[0].summary;
  push('إلغاء بيع كاش 45 $ (يعود للدولار)', v.ok && s.primary.purchases===0 && s.primary.paid===0 && s.secondary.balance===3000, 'clicked='+clicked+' | '+JSON.stringify(s));
  console.log('RESULTS'); out.forEach(r=>console.log(' •',r[0],'|',r[1]===true?'PASS':(r[1]==='ERR'?'ERR':'FAIL'),'|',String(r[2]).slice(0,340)));
  console.log('ERRORS',errors.slice(0,3)); await b.close(); process.exit(0);
})();
