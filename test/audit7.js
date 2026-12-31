const {open,signIn}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const out=[]; const push=(n,ok,x)=>out.push([n,ok,x||'']);
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await page.evaluate(()=>document.getElementById('xmMenuPaymentMethods').click()); await page.waitForTimeout(1400);
  await page.fill('#xmMethodName','سيريتل كاش'); await page.waitForTimeout(200);
  await page.evaluate(()=>{const f=document.getElementById('xmMethodForm'); f.requestSubmit?f.requestSubmit():f.querySelector('button[type="submit"]').click();});
  await page.waitForTimeout(1800);
  const rows=await page.evaluate(()=>[...document.querySelectorAll('#xmMethodList [data-xm-method-delete], #xmPaymentMethodsModal [data-xm-method-delete]')].map(b=>({id:b.getAttribute('data-xm-method-delete'), name:(b.closest('li,div,article')||b.parentElement).textContent.replace(/\s+/g,' ').trim().slice(0,30), disabled:b.disabled})));
  push('إضافة طريقة دفع', rows.length>=2, JSON.stringify(rows).slice(0,260));
  await page.screenshot({path:'shots/audit-methods-dark2.png'});
  // delete guard on the default method (used / default)
  const delDefault=await page.evaluate(()=>{
    const btns=[...document.querySelectorAll('[data-xm-method-delete]')];
    const b=btns[0]; if(!b) return 'no-btn';
    if(b.disabled) return 'disabled:'+b.getAttribute('title');
    b.click(); return 'clicked';
  });
  await page.waitForTimeout(1500);
  const msg=await page.evaluate(()=>{const t=document.getElementById('toast'); const e=document.getElementById('xmMethodError'); return ((e&&e.textContent.trim())||'')+' | '+((t&&t.textContent.trim())||'');});
  push('حذف طريقة الدفع الافتراضية', /لا يمكن|افتراضية|مستخدم/.test(msg+delDefault), delDefault+' | '+msg);
  console.log('RESULTS'); out.forEach(r=>console.log(' •',r[0],'|',r[1]?'PASS':'FAIL','|',String(r[2]).slice(0,300)));
  console.log('ERRORS',errors.slice(0,3)); await b.close(); process.exit(0);
})();
