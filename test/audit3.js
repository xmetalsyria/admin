const {open,signIn,ensureCustomersModal}=require('./lib2');
const {verify}=require('./verify');
const URL='https://xmetalsyria.github.io/admin/';
const out=[]; const push=(n,ok,x)=>out.push([n,ok,x||'']);
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const custs=await page.evaluate(()=>window.XMetalCustomers.customers());
  const cid=custs[0].id;
  try{
    // create a fresh debt so the delete guard has something to protect
    await page.evaluate(()=>document.querySelector('[data-sell-item="p3"]').click());
    await page.waitForTimeout(1300);
    const mode=await page.evaluate(()=>document.getElementById('saleModal').dataset.saleCurrency);
    if(mode==='primary'){ await page.click('#saleCurrencyToggle'); await page.waitForTimeout(500); }
    await page.evaluate(()=>{const el=document.getElementById('salePrice'); el.value=''; el.dispatchEvent(new Event('input',{bubbles:true}));});
    await page.type('#salePrice','3000',{delay:12});
    await page.click('#saleCustomerBlock [data-xm-pay-type="debt"]'); await page.waitForTimeout(500);
    await page.selectOption('#saleCustomerSelect', cid); await page.waitForTimeout(400);
    await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(1300);
    const warn=await page.$('.below-cost-confirm-save'); if(warn) await warn.click();
    await page.waitForTimeout(4000);
    await page.evaluate(()=>document.querySelectorAll('.below-cost-warning-global').forEach(n=>n.remove()));
    await page.evaluate(()=>{const m=document.getElementById('saleModal'); if(m) m.hidden=true;});
    await ensureCustomersModal(page); await page.waitForTimeout(800);
    await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1400);
    const del=await page.$('#customerDetailModal [data-xm-delete]');
    let msg='no-delete-button';
    if(del){
      await del.click(); await page.waitForTimeout(700);
      const conf=await page.evaluate(()=>{const c=document.querySelector('[data-xm-confirm-delete], #xmConfirmOk, .xm-confirm-ok'); if(c){c.click(); return true;} return false;});
      await page.waitForTimeout(1600);
      msg=await page.evaluate(()=>{const e=document.getElementById('xmCustomerError'); const t=e?e.textContent.trim():''; const t2=document.querySelector('.xm-toast'); return (t||'')+' | '+(t2?t2.textContent.trim():'');});
      msg=msg+' | confirmed='+conf;
    }
    await page.evaluate(()=>{const m=document.getElementById('customerDetailModal'); if(m) m.hidden=true;});
    let v=await verify(page);
    push('منع حذف زبون عليه دين (3000 ل.س)', v.ok && /دين|مستحق|لا يمكن/.test(msg), msg+' | '+JSON.stringify(v.snapshot.customers[0].summary));
  }catch(e){ push('منع حذف زبون عليه دين','ERR',String(e).slice(0,160)); }
  try{
    // cancel the $45 cash sale from the records/history screen
    await page.evaluate(()=>{
      const btns=[...document.querySelectorAll('button, [role="tab"], a')];
      const b=btns.find(x=>/سجل|المبيعات|السجل/.test((x.textContent||'').trim()) && x.offsetParent!==null);
      if(b) b.click();
    });
    await page.waitForTimeout(1800);
    const state1=await page.evaluate(()=>{const m=document.getElementById('historyModal'); return {open: m && !m.hidden, cards: document.querySelectorAll('[data-cancel-sale]').length};});
    const clicked=await page.evaluate(()=>{
      const btn=[...document.querySelectorAll('[data-cancel-sale]')].find(b=>!b.disabled && b.offsetParent!==null);
      if(!btn) return null;
      const card=btn.closest('article');
      const t=card?card.textContent.replace(/\s+/g,' ').trim().slice(0,120):'';
      btn.click(); return t;
    });
    await page.waitForTimeout(1200);
    const conf=await page.evaluate(()=>{const c=document.querySelector('[data-xm-confirm], #xmConfirmOk, .xm-confirm-ok, .swal2-confirm'); if(c){c.click(); return true;} return false;});
    await page.waitForTimeout(3500);
    const v=await verify(page); const s=v.snapshot.customers[0].summary;
    push('إلغاء بيع كاش 45 $ من سجل المبيعات', v.ok && s.primary.purchases===0, JSON.stringify(state1)+' | clicked='+(clicked||'none')+' | conf='+conf+' | '+JSON.stringify(s));
  }catch(e){ push('إلغاء بيع كاش','ERR',String(e).slice(0,160)); }
  console.log('RESULTS');
  out.forEach(r=>console.log(' •',r[0],'|',r[1]===true?'PASS':(r[1]==='ERR'?'ERR':'FAIL'),'|',String(r[2]).slice(0,300)));
  console.log('ERRORS',errors.slice(0,4));
  await b.close(); process.exit(0);
})();
