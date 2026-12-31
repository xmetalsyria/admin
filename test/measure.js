const {open,signIn,ensureCustomersModal}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  await signIn(page,'test@xmetal.com','123456');
  // add-product window
  await page.evaluate(()=>document.getElementById('toolbarMenuButton').click()); await page.waitForTimeout(400);
  await page.click('#accountMenuButton').catch(()=>{});
  await page.waitForTimeout(800);
  const menu=await page.evaluate(()=>{const m=document.getElementById('toolbarMenu'); if(m) m.hidden=true;});
  // open the product admin window via its known button
  await page.evaluate(()=>{const b=document.getElementById('addProductButton')||document.querySelector('[data-open-product-admin]'); if(b) b.click();});
  await page.waitForTimeout(1200);
  const product=await page.evaluate(()=>{
    const candidates=[...document.querySelectorAll('.modal')].filter(m=>!m.closest('[hidden]')&&m.offsetParent);
    return candidates.map(m=>{const r=m.getBoundingClientRect(); return {cls:m.className, top:Math.round(r.top), bottom:Math.round(r.bottom), h:Math.round(r.height), w:Math.round(r.width)};});
  });
  console.log('VISIBLE MODALS', JSON.stringify(product));
  await page.evaluate(()=>{document.querySelectorAll('.modal-backdrop').forEach(b=>b.hidden=true);});
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page); await page.waitForTimeout(900);
  const mine=await page.evaluate(()=>{const m=document.querySelector('#customersModal .xm-modal'); const r=m.getBoundingClientRect(); return {top:Math.round(r.top),bottom:Math.round(r.bottom),h:Math.round(r.height),w:Math.round(r.width)};});
  const back=await page.evaluate(()=>{const b=document.getElementById('customersModal'); const cs=getComputedStyle(b); return {align:cs.alignItems,padding:cs.padding};});
  console.log('CUSTOMERS', JSON.stringify(mine), JSON.stringify(back));
  await page.screenshot({path:'shots/measure-customers.png'});
  console.log('ERRORS', errors.slice(0,3));
  await b.close(); process.exit(0);
})();
