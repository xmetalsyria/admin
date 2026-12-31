const {open,signIn}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  page.on('console',m=>{const t=m.text(); if(/error|Error|تعذر|فشل/i.test(t)) console.log('CONSOLE',t.slice(0,220));});
  page.on('pageerror',e=>console.log('PAGEERROR', String(e).slice(0,200)));
  await signIn(page,'test@xmetal.com','123456'); await page.waitForTimeout(2000);
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await page.evaluate(()=>document.querySelector('[data-sell-item="p3"]').click()); await page.waitForTimeout(1600);
  const mode=await page.evaluate(()=>document.getElementById('saleModal').dataset.saleCurrency);
  if(mode==='primary'){ await page.click('#saleCurrencyToggle'); await page.waitForTimeout(500); }
  await page.evaluate(()=>{const el=document.getElementById('salePrice'); el.value=''; el.dispatchEvent(new Event('input',{bubbles:true}));});
  await page.type('#salePrice','700',{delay:15});
  await page.click('#saleCustomerBlock [data-xm-pay-type="cash"]'); await page.waitForTimeout(600);
  await page.selectOption('#saleCustomerSelect', cid); await page.waitForTimeout(600);
  await page.evaluate(()=>{const s=document.getElementById('saleCashMethod'); const o=[...s.options].find(o=>/شام كاش/.test(o.textContent)); if(o){s.value=o.value; s.dispatchEvent(new Event('change',{bubbles:true}));}});
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(2500);
  for(let i=0;i<6;i++){
    const st=await page.evaluate(()=>({saleOpen:!document.getElementById('saleModal').hidden,
      warn: !!document.querySelector('.below-cost-confirm-save'),
      toast:(document.getElementById('toast')||{}).textContent,
      err:(document.querySelector('.sale-error, #saleError, .form-error')||{}).textContent}));
    console.log('S'+i, JSON.stringify(st));
    const w=await page.$('.below-cost-confirm-save'); if(w){ await w.click(); await page.waitForTimeout(1200); }
    else await page.waitForTimeout(1200);
  }
  const mv=await page.evaluate(async()=>{const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    const s=await db.collection('users').doc(uid).collection('customerMovements').orderBy('seq','desc').limit(2).get();
    return s.docs.map(d=>({kind:d.data().kind, pt:d.data().paymentType, m:d.data().methodName, total:d.data().totalDelta}));});
  console.log('MOVES', JSON.stringify(mv));
  console.log('ERRORS', errors.slice(0,3)); await b.close(); process.exit(0);
})();
