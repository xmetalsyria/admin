const {open,signIn,ensureCustomersModal}=require('./lib2');
(async()=>{
  const {b,page}=await open({width:1280,height:800});
  await signIn(page,'test@xmetal.com','123456');
  const src=await page.evaluate(()=>[...document.querySelectorAll('script[src]')].map(s=>s.getAttribute('src')).filter(s=>s.includes('customers')));
  console.log('SRC', JSON.stringify(src));
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1500);
  const txt=await page.evaluate(()=>document.getElementById('xmCustomerDetail').textContent.replace(/\s+/g,' ').slice(0,400));
  console.log('DETAIL TEXT', txt);
  const hasClock=await page.evaluate(async()=>{const r=await fetch('js/customers.js',{cache:'no-store'}); const t=await r.text(); return t.includes('formatClock');});
  console.log('SERVED HAS formatClock:', hasClock);
  await b.close(); process.exit(0);
})();
