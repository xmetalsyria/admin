const {open,signIn,ensureCustomersModal}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
const THEME=process.env.THEME||'light';
(async()=>{
  const {b,page,errors}=await open({width:1280,height:800},URL);
  await signIn(page,'test@xmetal.com','123456');
  await page.evaluate(t=>{document.documentElement.dataset.theme=t;},THEME);
  await page.waitForTimeout(600);
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page); await page.waitForTimeout(900);
  await page.screenshot({path:`shots/desk2-${THEME}-customers.png`});
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1300);
  await page.screenshot({path:`shots/desk2-${THEME}-detail.png`});
  await page.click('#customerDetailModal [data-xm-pay]'); await page.waitForTimeout(1000);
  await page.screenshot({path:`shots/desk2-${THEME}-payment.png`});
  console.log('OK', THEME);
  console.log('ERRORS', errors.slice(0,3));
  await b.close(); process.exit(0);
})();
