const {open,signIn}=require('./lib2');
(async()=>{
  const {b,page}=await open({width:390,height:844},'https://xmetalsyria.github.io/admin/');
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await page.evaluate(()=>document.getElementById('xmMenuPaymentMethods').click()); await page.waitForTimeout(1500);
  const info=await page.evaluate(()=>{
    const modal=document.getElementById('xmPaymentMethodsModal');
    return {text: modal?modal.textContent.replace(/\s+/g,' ').trim().slice(0,300):'none',
      selects: [...document.querySelectorAll('#xmPaymentMethod option, #salePartialMethod option')].map(o=>o.textContent.trim())};
  });
  console.log(JSON.stringify(info).slice(0,600)); await b.close(); process.exit(0);
})();
