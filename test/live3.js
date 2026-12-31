const {open,signIn}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await page.evaluate(()=>{document.documentElement.dataset.theme='dark';});
  await page.waitForTimeout(500);
  const src=await page.evaluate(()=>[...document.querySelectorAll('link[rel=stylesheet],script[src]')].map(e=>e.getAttribute('href')||e.getAttribute('src')).filter(u=>u&&u.includes('customers')));
  const mh=await page.evaluate(()=>document.getElementById('toolbarMenu').hidden);
  if(mh){ await page.click('#toolbarMenuButton'); await page.waitForTimeout(400); }
  await page.click('#xmMenuCustomers'); await page.waitForTimeout(1400);
  const size=await page.evaluate(()=>{const r=document.querySelector('#customersModal .xm-modal').getBoundingClientRect(); return Math.round(r.width)+'x'+Math.round(r.height);});
  await page.screenshot({path:'shots/live3-customers.png'});
  await page.evaluate(()=>{document.getElementById('customersModal').hidden=true;});
  const mh2=await page.evaluate(()=>document.getElementById('toolbarMenu').hidden);
  if(mh2){ await page.click('#toolbarMenuButton'); await page.waitForTimeout(400); }
  await page.click('#xmMenuPaymentMethods'); await page.waitForTimeout(1000);
  await page.screenshot({path:'shots/live3-methods.png'});
  await page.evaluate(()=>{document.getElementById('xmPaymentMethodsModal').hidden=true;});
  await page.evaluate(()=>document.querySelector('[data-sell-item="p3"]').click());
  await page.waitForTimeout(1200);
  await page.click('#saleCustomerBlock [data-xm-pay-type="partial"]'); await page.waitForTimeout(500);
  await page.screenshot({path:'shots/live3-partial.png'});
  console.log('ASSETS', JSON.stringify(src));
  console.log('SIZE', size);
  console.log('ERRORS', errors.slice(0,4));
  await b.close(); process.exit(0);
})();
