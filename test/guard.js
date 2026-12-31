const {open,signIn}=require('./lib2');
(async()=>{
  const {b,page,errors}=await open({width:390,height:844});
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const mh=await page.evaluate(()=>document.getElementById('toolbarMenu').hidden);
  if(mh){ await page.click('#toolbarMenuButton'); await page.waitForTimeout(400); }
  await page.click('#xmMenuPaymentMethods'); await page.waitForTimeout(1200);
  const rows=await page.evaluate(()=>[...document.querySelectorAll('#xmMethodList .xm-method-row')].map(r=>r.textContent.replace(/\s+/g,' ').trim()));
  const target=await page.evaluate(()=>{const b=document.querySelector('[data-xm-method-delete]'); return b?b.getAttribute('data-xm-method-delete'):null;});
  if(target) await page.click(`[data-xm-method-delete="${target}"]`);
  await page.waitForTimeout(1800);
  const after=await page.evaluate(()=>({err:document.getElementById('xmMethodError').textContent,
    rows:[...document.querySelectorAll('#xmMethodList .xm-method-row')].map(r=>r.textContent.replace(/\s+/g,' ').trim())}));
  console.log('ROWS BEFORE', JSON.stringify(rows));
  console.log('AFTER DELETE ATTEMPT', JSON.stringify(after));
  await page.screenshot({path:'shots/guard-methods.png'});
  console.log('ERRORS', errors.slice(0,3));
  await b.close(); process.exit(0);
})();
