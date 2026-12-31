const {open,signIn}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456'); await page.waitForTimeout(2000);
  await page.evaluate(()=>document.getElementById('xmMenuPaymentMethods').click()); await page.waitForTimeout(3500);
  const list=await page.evaluate(()=>[...document.querySelectorAll('#xmMethodList .xm-method-row')].map(r=>r.textContent.replace(/\s+/g,' ').trim()));
  console.log('LIST', JSON.stringify(list));
  await page.screenshot({path:'shots/pm-window.png'});
  console.log('ERRORS', errors.slice(0,3)); await b.close(); process.exit(0);
})();
