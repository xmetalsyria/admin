const {open,signIn,ensureCustomersModal}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
const THEME=process.env.THEME||'dark';
(async()=>{
  const {b,page,errors}=await open({width:1280,height:800},URL);
  await signIn(page,'test@xmetal.com','123456');
  await page.evaluate(t=>{document.documentElement.dataset.theme=t;},THEME);
  await page.waitForTimeout(500);
  // reference: the app's standard window (account window)
  await page.click('#toolbarMenuButton'); await page.waitForTimeout(400);
  await page.click('#accountMenuButton'); await page.waitForTimeout(1200);
  const ref=await page.evaluate(()=>{const m=[...document.querySelectorAll('.standardized-modal-window')].find(x=>x.offsetParent); const r=m.getBoundingClientRect(); return {top:Math.round(r.top),bottom:Math.round(r.bottom),w:Math.round(r.width)};});
  await page.screenshot({path:`shots/desk-cmp-${THEME}-app-window.png`});
  await page.evaluate(()=>{document.querySelectorAll('.modal-backdrop').forEach(b=>b.hidden=true);});
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page); await page.waitForTimeout(900);
  const mine=await page.evaluate(()=>{const m=document.querySelector('#customersModal .xm-modal'); const r=m.getBoundingClientRect(); return {top:Math.round(r.top),bottom:Math.round(r.bottom),w:Math.round(r.width)};});
  await page.screenshot({path:`shots/desk-cmp-${THEME}-customers.png`});
  await page.evaluate(()=>{document.getElementById('customersModal').hidden=true;});
  const mh=await page.evaluate(()=>document.getElementById('toolbarMenu').hidden);
  if(mh){ await page.click('#toolbarMenuButton'); await page.waitForTimeout(400); }
  await page.click('#xmMenuDebts'); await page.waitForTimeout(1200);
  const debts=await page.evaluate(()=>{const m=document.querySelector('#debtsModal .xm-modal'); const r=m.getBoundingClientRect(); return {top:Math.round(r.top),bottom:Math.round(r.bottom),w:Math.round(r.width)};});
  await page.screenshot({path:`shots/desk-cmp-${THEME}-debts.png`});
  console.log('APP WINDOW', JSON.stringify(ref));
  console.log('CUSTOMERS', JSON.stringify(mine));
  console.log('DEBTS', JSON.stringify(debts));
  console.log('ERRORS', errors.slice(0,3));
  await b.close(); process.exit(0);
})();
