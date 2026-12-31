const {open,signIn}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  await signIn(page,'test@xmetal.com','123456');
  await page.evaluate(()=>{document.documentElement.dataset.theme='dark';});
  await page.waitForTimeout(500);
  const mh=await page.evaluate(()=>document.getElementById('toolbarMenu').hidden);
  if(mh){ await page.click('#toolbarMenuButton'); await page.waitForTimeout(400); }
  await page.click('#xmMenuCustomers'); await page.waitForTimeout(1200);
  await page.click('#xmAddCustomer'); await page.waitForTimeout(900);
  const h=await page.evaluate(()=>Math.round(document.querySelector('#xmCustomerFormModal .xm-modal').getBoundingClientRect().height));
  await page.screenshot({path:'shots/live2-dark-form.png'});
  await page.evaluate(()=>{document.getElementById('xmCustomerFormModal').hidden=true;});
  const cid=await page.evaluate(()=>{const e=document.querySelector('#xmCustomerCards [data-customer]'); return e?e.getAttribute('data-customer'):null;});
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1200);
  await page.click('#customerDetailModal [data-xm-pay]'); await page.waitForTimeout(900);
  await page.screenshot({path:'shots/live2-dark-payment.png'});
  console.log('FORM HEIGHT', h);
  console.log('ERRORS', errors.slice(0,3));
  await b.close(); process.exit(0);
})();
