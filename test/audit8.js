const {open,signIn,ensureCustomersModal}=require('./lib2');
const {verify}=require('./verify');
const URL='https://xmetalsyria.github.io/admin/';
const out=[]; const push=(n,ok,x)=>out.push([n,ok,x||'']);
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  // settle 500 ل.س using the custom method
  await ensureCustomersModal(page); await page.waitForTimeout(700);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1400);
  await page.click('#customerDetailModal [data-xm-pay]'); await page.waitForTimeout(1000);
  const amt0=await page.evaluate(()=>document.getElementById('xmPaymentAmount').value);
  await page.fill('#xmPaymentAmount','500'); await page.waitForTimeout(300);
  const methodOpts=await page.evaluate(()=>[...document.querySelectorAll('#xmPaymentMethod option')].map(o=>({v:o.value,t:o.textContent.trim()})));
  const custom=methodOpts.find(o=>/سيريتل/.test(o.t));
  if(custom) await page.selectOption('#xmPaymentMethod', custom.v);
  await page.click('#xmPaymentForm button[type="submit"]'); await page.waitForTimeout(3800);
  const perr=await page.evaluate(()=>document.getElementById('xmPaymentError').textContent.trim());
  await page.evaluate(()=>{['xmPaymentModal','customerDetailModal','customersModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});});
  let v=await verify(page); const s=v.snapshot.customers[0].summary;
  push('سداد 500 ل.س بطريقة «سيريتل كاش» (خانة افتُتحت على '+amt0+')', v.ok && !perr && s.secondary.balance===2500, (perr||'ok')+' | '+JSON.stringify(s));
  // operations log
  const log=await page.evaluate(()=>{
    const el=document.getElementById('logList')||document.getElementById('operationsLog')||document.querySelector('#logModal');
    return el?el.textContent.replace(/\s+/g,' ').trim().slice(0,220):'no-log-el';
  });
  push('سجل العمليات يحوي السداد', /سداد/.test(log), log);
  // method delete guard
  await page.evaluate(()=>document.getElementById('xmMenuPaymentMethods').click()); await page.waitForTimeout(1400);
  const del=await page.evaluate(()=>{
    const rows=[...document.querySelectorAll('[data-xm-method-delete]')];
    const target=rows.find(b=>/سيريتل/.test((b.closest('li,div,article')||b.parentElement).textContent));
    if(!target) return 'no-target';
    if(target.disabled) return 'disabled';
    target.click(); return 'clicked';
  });
  await page.waitForTimeout(1600);
  const msg=await page.evaluate(()=>{const t=document.getElementById('toast'); const e=document.getElementById('xmMethodError'); return ((e&&e.textContent.trim())||'')+' | '+((t&&t.textContent.trim())||'');});
  push('منع حذف طريقة دفع مستخدمة', /لا يمكن|مستخدم/.test(msg), del+' | '+msg);
  console.log('RESULTS'); out.forEach(r=>console.log(' •',r[0],'|',r[1]?'PASS':'FAIL','|',String(r[2]).slice(0,280)));
  console.log('ERRORS',errors.slice(0,3)); await b.close(); process.exit(0);
})();
