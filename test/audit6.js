const {open,signIn,ensureCustomersModal}=require('./lib2');
const {verify}=require('./verify');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const out=[];
  const {b,page,errors}=await open({width:390,height:844},URL,{permissions:['clipboard-read','clipboard-write']});
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  // statement copy
  await ensureCustomersModal(page); await page.waitForTimeout(700);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1400);
  const stmt=await page.evaluate(async(cid)=>{
    const btn=document.querySelector('#customerDetailModal [data-xm-share], #customerDetailModal [data-xm-statement]');
    if(!btn) return {found:false};
    btn.click(); await new Promise(r=>setTimeout(r,1500));
    let text=''; try{ text=await navigator.clipboard.readText(); }catch(e){ text='clip-error:'+e.message; }
    return {found:true, text};
  },cid);
  out.push(['نسخ كشف الحساب', stmt.found && /كشف حساب/.test(stmt.text), (stmt.text||'').replace(/\n/g,' / ').slice(0,240)]);
  // screenshot: detail modal dark
  await page.screenshot({path:'shots/audit-detail-dark.png'});
  await page.evaluate(()=>{document.getElementById('customerDetailModal').hidden=true;});
  await ensureCustomersModal(page); await page.waitForTimeout(600);
  await page.screenshot({path:'shots/audit-customers-dark.png'});
  // payment methods: add then delete guard
  await page.evaluate(()=>{const m=document.getElementById('customersModal'); if(m) m.hidden=true;});
  const pm=await page.evaluate(async()=>{
    const btn=[...document.querySelectorAll('button')].find(b=>/طرق الدفع|التحصيل/.test((b.textContent||'')) && b.offsetParent!==null);
    if(!btn) return {found:false};
    btn.click(); await new Promise(r=>setTimeout(r,900));
    const name=document.getElementById('xmMethodName');
    if(!name) return {found:false, stage:'no-input'};
    name.value='طريقة اختبار'; name.dispatchEvent(new Event('input',{bubbles:true}));
    const form=document.getElementById('xmMethodForm');
    if(form) form.requestSubmit ? form.requestSubmit() : form.querySelector('button[type="submit"]').click();
    await new Promise(r=>setTimeout(r,1500));
    const rows=[...document.querySelectorAll('[data-xm-method-id], .xm-method-row')];
    return {found:true, rows:rows.length};
  });
  out.push(['إضافة طريقة دفع', pm.found && (pm.rows||0)>0, JSON.stringify(pm)]);
  await page.screenshot({path:'shots/audit-methods-dark.png'});
  console.log('RESULTS'); out.forEach(r=>console.log(' •',r[0],'|',r[1]?'PASS':'FAIL','|',String(r[2]).slice(0,300)));
  console.log('ERRORS',errors.slice(0,3)); await b.close(); process.exit(0);
})();
