const {open,signIn}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456'); await page.waitForTimeout(2000);
  await page.evaluate(()=>document.querySelector('[data-sell-item="p3"]').click()); await page.waitForTimeout(1800);
  await page.screenshot({path:'shots/pm-sale-cash.png'});
  const cash=await page.evaluate(()=>({row:!document.getElementById('saleCashMethodRow').hidden, opts:[...document.querySelectorAll('#saleCashMethod option')].map(o=>o.textContent.trim())}));
  await page.evaluate(()=>{const b=document.querySelector('#saleCustomerBlock [data-xm-pay-type="partial"]'); if(b) b.click();});
  await page.waitForTimeout(800);
  await page.screenshot({path:'shots/pm-sale-partial.png'});
  const part=await page.evaluate(()=>({panel:!document.getElementById('salePartial').hidden,
    currencyRow: !!document.getElementById('salePartialCurrencyRow'), cashRow: !document.getElementById('saleCashMethodRow').hidden,
    method:[...document.querySelectorAll('#salePartialMethod option')].map(o=>o.textContent.trim())}));
  console.log('CASH', JSON.stringify(cash)); console.log('PARTIAL', JSON.stringify(part));
  console.log('ERRORS', errors.slice(0,2)); await b.close(); process.exit(0);
})();
