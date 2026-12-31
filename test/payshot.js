const {open,signIn,ensureCustomersModal}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  await signIn(page,'test@xmetal.com','123456');
  await page.evaluate(()=>{document.documentElement.dataset.theme='dark';});
  await page.waitForTimeout(500);
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1200);
  await page.click('#customerDetailModal [data-xm-pay]'); await page.waitForTimeout(1000);
  await page.screenshot({path:'shots/final-payment-dark.png'});
  await page.click('[data-xm-settle]'); await page.waitForTimeout(600);
  await page.screenshot({path:'shots/final-settle-dark.png'});
  console.log('OK');
  console.log('ERRORS', errors.slice(0,3));
  await b.close(); process.exit(0);
})();
