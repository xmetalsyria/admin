const {open,signIn,ensureCustomersModal}=require('./lib2');
const {verify}=require('./verify');
const URL='https://xmetalsyria.github.io/admin/';
const out=[]; const push=(n,ok,x)=>out.push([n,ok,x||'']);
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  try{
    await ensureCustomersModal(page); await page.waitForTimeout(800);
    await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1400);
    const del=await page.$('#customerDetailModal [data-xm-delete]');
    let toast='no-btn';
    if(del){ await del.click(); await page.waitForTimeout(900);
      toast=await page.evaluate(()=>{const t=document.getElementById('toast'); return t?t.textContent.trim():'';});
    }
    await page.evaluate(()=>{const m=document.getElementById('customerDetailModal'); if(m) m.hidden=true;});
    const v=await verify(page);
    push('منع حذف زبون عليه دين', v.ok && /لا يمكن حذف/.test(toast), toast+' | '+JSON.stringify(v.snapshot.customers[0].summary));
  }catch(e){ push('منع حذف','ERR',String(e).slice(0,140)); }
  try{
    await page.evaluate(()=>{const btns=[...document.querySelectorAll('button, [role=\"tab\"], a')]; const b=btns.find(x=>/سجل|السجل/.test((x.textContent||'').trim()) && x.offsetParent!==null); if(b) b.click();});
    await page.waitForTimeout(1800);
    const clicked=await page.evaluate(()=>{
      const cards=[...document.querySelectorAll('article')].filter(a=>a.querySelector('[data-cancel-sale]'));
      const target=cards.find(a=>/\$/.test(a.textContent) && !/ل\.س\s*مرقم/.test('')) || cards.find(a=>/نقدي/.test(a.textContent));
      if(!target) return 'no-cash-card';
      const t=target.textContent.replace(/\s+/g,' ').trim().slice(0,90);
      target.querySelector('[data-cancel-sale]').click(); return t;
    });
    await page.waitForTimeout(3500);
    const v=await verify(page); const s=v.snapshot.customers[0].summary;
    push('إلغاء بيع كاش 45 $', v.ok && s.primary.purchases===0 && s.primary.paid===0, 'clicked='+clicked+' | '+JSON.stringify(s));
  }catch(e){ push('إلغاء بيع كاش','ERR',String(e).slice(0,140)); }
  console.log('RESULTS'); out.forEach(r=>console.log(' •',r[0],'|',r[1]===true?'PASS':(r[1]==='ERR'?'ERR':'FAIL'),'|',String(r[2]).slice(0,300)));
  console.log('ERRORS',errors.slice(0,3)); await b.close(); process.exit(0);
})();
