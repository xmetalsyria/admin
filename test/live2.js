const {open,signIn}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
const THEME=process.env.THEME||'dark';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await page.evaluate(t=>{document.documentElement.dataset.theme=t;},THEME);
  await page.waitForTimeout(600);
  const src=await page.evaluate(()=>[...document.querySelectorAll('link[rel=stylesheet],script[src]')].map(e=>e.getAttribute('href')||e.getAttribute('src')).filter(u=>u&&u.includes('customers')));
  const menuHidden=await page.evaluate(()=>document.getElementById('toolbarMenu').hidden);
  if(menuHidden){ await page.click('#toolbarMenuButton'); await page.waitForTimeout(400); }
  await page.click('#xmMenuCustomers'); await page.waitForTimeout(1600);
  const style=await page.evaluate(()=>{const m=document.querySelector('#customersModal .xm-modal');const cs=getComputedStyle(m);return {bg:cs.backgroundColor,h:Math.round(m.getBoundingClientRect().height),w:Math.round(m.getBoundingClientRect().width),radius:cs.borderRadius};});
  await page.screenshot({path:`shots/live2-${THEME}-customers.png`});
  const cid=await page.evaluate(()=>{const e=document.querySelector('#xmCustomerCards [data-customer]'); return e?e.getAttribute('data-customer'):null;});
  if(cid){ await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1400);
    await page.screenshot({path:`shots/live2-${THEME}-detail.png`});
    await page.evaluate(()=>{document.getElementById('customerDetailModal').hidden=true;document.getElementById('customersModal').hidden=true;}); }
  if(menuHidden){ await page.click('#toolbarMenuButton'); await page.waitForTimeout(400); } else {
    const mh=await page.evaluate(()=>document.getElementById('toolbarMenu').hidden); if(mh){ await page.click('#toolbarMenuButton'); await page.waitForTimeout(400);} }
  await page.click('#xmMenuDebts'); await page.waitForTimeout(1500);
  await page.screenshot({path:`shots/live2-${THEME}-debts.png`});
  console.log('ASSETS', JSON.stringify(src));
  console.log('MODAL', JSON.stringify(style));
  console.log('ERRORS', errors.slice(0,4));
  await b.close(); process.exit(0);
})();
