const {open,signIn,ensureCustomersModal}=require('./lib2');
const {verify}=require('./verify');
const MODE=process.env.MODE||'both';
const THEME=process.env.THEME||'light';
(async()=>{
  const {b,s,page,errors}=await open({width:390,height:844}, process.env.LIVE||undefined);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await page.evaluate(async(mode)=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    await db.collection('users').doc(uid).collection('currencySettings').doc('settings').set({
      secondaryCurrencyEnabled:true, secondaryCurrencyName:'ل.س', secondaryCurrencySymbol:'ل.س',
      exchangeRate:13000, defaultPurchaseCurrency:'primary', defaultInputCurrency:'primary',
      defaultSaleCurrency:'primary', defaultPriceDisplayCurrency:mode,
      secondSalePriceEnabled:false, secondSalePriceName:'سعر خاص', secondSalePriceMode:'increase',
      secondSalePricePercent:null, updatedAt:Date.now()
    },{merge:true});
  }, MODE);
  await page.reload({waitUntil:'load'}); await page.waitForTimeout(5000);
  await signIn(page,'test@xmetal.com','123456');
  await page.evaluate(t=>{document.documentElement.dataset.theme=t;}, THEME);
  await page.waitForTimeout(600);
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page); await page.waitForTimeout(900);
  await page.screenshot({path:`shots/cur-${MODE}-${THEME}-customers.png`});
  const stats=await page.evaluate(()=>document.getElementById('xmCustomerStats').textContent.replace(/\s+/g,' ').trim());
  const card=await page.evaluate(()=>document.querySelector('#xmCustomerCards [data-customer]').textContent.replace(/\s+/g,' ').trim());
  console.log('STATS', stats);
  console.log('CARD', card);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1400);
  await page.screenshot({path:`shots/cur-${MODE}-${THEME}-detail.png`});
  const detail=await page.evaluate(()=>document.getElementById('xmCustomerDetail').textContent.replace(/\s+/g,' ').trim().slice(0,260));
  console.log('DETAIL', detail);
  await page.evaluate(()=>{document.getElementById('customerDetailModal').hidden=true;document.getElementById('customersModal').hidden=true;});
  const menuHidden=await page.evaluate(()=>document.getElementById('toolbarMenu').hidden);
  if(menuHidden){ await page.click('#toolbarMenuButton'); await page.waitForTimeout(400); }
  await page.click('#xmMenuDebts'); await page.waitForTimeout(1500);
  await page.screenshot({path:`shots/cur-${MODE}-${THEME}-debts.png`});
  const debts=await page.evaluate(()=>document.getElementById('debtsModal').textContent.replace(/\s+/g,' ').trim().slice(0,220));
  console.log('DEBTS', debts);
  await page.evaluate(()=>{document.getElementById('debtsModal').hidden=true;});
  const v=await verify(page);
  console.log('VERIFY', v.ok, JSON.stringify(v.problems));
  console.log('ERRORS', errors.slice(0,4));
  await b.close(); s.close(); process.exit(0);
})();
