const {open,signIn}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:1280,height:800},URL);
  await signIn(page,'test@xmetal.com','123456');
  await page.evaluate(()=>{document.documentElement.dataset.theme='light';});
  await page.waitForTimeout(500);
  const mh=await page.evaluate(()=>document.getElementById('toolbarMenu').hidden);
  if(mh){ await page.click('#toolbarMenuButton'); await page.waitForTimeout(400); }
  await page.click('#xmMenuCustomers'); await page.waitForTimeout(1400);
  await page.screenshot({path:'shots/desk-customers.png'});
  const cid=await page.evaluate(()=>{const e=document.querySelector('#xmCustomerCards [data-customer]'); return e?e.getAttribute('data-customer'):null;});
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1300);
  await page.screenshot({path:'shots/desk-detail.png'});
  console.log('OK', await page.evaluate(()=>{const m=document.querySelector('#customerDetailModal .xm-modal').getBoundingClientRect(); return Math.round(m.width)+'x'+Math.round(m.height);}));
  console.log('ERRORS', errors.slice(0,3));
  await b.close(); process.exit(0);
})();
