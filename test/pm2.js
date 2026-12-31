const {open,signIn,ensureCustomersModal}=require('./lib2');
const {verify}=require('./verify');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456'); await page.waitForTimeout(2000);
  // add a wallet method in lira
  await page.evaluate(()=>document.getElementById('xmMenuPaymentMethods').click()); await page.waitForTimeout(2000);
  await page.fill('#xmMethodName','شام كاش');
  await page.selectOption('#xmMethodType','wallet');
  await page.selectOption('#xmMethodCurrency','secondary');
  await page.evaluate(()=>{const f=document.getElementById('xmMethodForm'); f.requestSubmit?f.requestSubmit():f.querySelector('button[type="submit"]').click();});
  await page.waitForTimeout(2200);
  const list=await page.evaluate(()=>[...document.querySelectorAll('#xmMethodList .xm-method-row')].map(r=>r.textContent.replace(/\s+/g,' ').trim()));
  console.log('LIST', JSON.stringify(list));
  await page.screenshot({path:'shots/pm-types.png'});
  await page.evaluate(()=>{document.getElementById('xmPaymentMethodsModal').hidden=true;});
  // cash sale in lira with that method
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await page.evaluate(()=>document.querySelector('[data-sell-item="p3"]').click()); await page.waitForTimeout(1600);
  const mode=await page.evaluate(()=>document.getElementById('saleModal').dataset.saleCurrency);
  if(mode==='primary'){ await page.click('#saleCurrencyToggle'); await page.waitForTimeout(500); }
  await page.evaluate(()=>{const el=document.getElementById('salePrice'); el.value=''; el.dispatchEvent(new Event('input',{bubbles:true}));});
  await page.type('#salePrice','700',{delay:12});
  await page.click('#saleCustomerBlock [data-xm-pay-type="cash"]'); await page.waitForTimeout(500);
  await page.selectOption('#saleCustomerSelect', cid); await page.waitForTimeout(500);
  const cashOpts=await page.evaluate(()=>[...document.querySelectorAll('#saleCashMethod option')].map(o=>o.textContent.trim()));
  const picked=await page.evaluate(()=>{const s=document.getElementById('saleCashMethod'); const o=[...s.options].find(o=>/شام كاش/.test(o.textContent)); if(!o) return 'no-option'; s.value=o.value; s.dispatchEvent(new Event('change',{bubbles:true})); return o.textContent.trim();});
  console.log('CASHOPTS', JSON.stringify(cashOpts), 'PICKED', picked);
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(1500);
  const w=await page.$('.below-cost-confirm-save'); if(w) await w.click();
  await page.waitForTimeout(4500);
  await page.evaluate(()=>{document.querySelectorAll('.below-cost-warning-global').forEach(n=>n.remove()); document.getElementById('saleModal').hidden=true;});
  const v=await verify(page);
  console.log('VERIFY', v.ok, JSON.stringify(v.snapshot.customers[0].summary));
  const mv=await page.evaluate(async(cid)=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    const s=await db.collection('users').doc(uid).collection('customerMovements').orderBy('seq','desc').limit(2).get();
    return s.docs.map(d=>({kind:d.data().kind, pt:d.data().paymentType, m:d.data().methodName, cur:d.data().currency, total:d.data().totalDelta}));
  },cid);
  console.log('MOVES', JSON.stringify(mv));
  console.log('ERRORS', errors.slice(0,3)); await b.close(); process.exit(0);
})();
