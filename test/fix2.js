const {open,signIn,ensureCustomersModal}=require('./lib2');
(async()=>{
  const {b,page,errors}=await open({width:390,height:844});
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const mh=await page.evaluate(()=>document.getElementById('toolbarMenu').hidden);
  if(mh){ await page.click('#toolbarMenuButton'); await page.waitForTimeout(400); }
  await page.click('#xmMenuDebts'); await page.waitForTimeout(1400);
  const debtsOpen=await page.evaluate(()=>!document.getElementById('debtsModal').hidden);
  // open settlement from a debt row
  const payBtn=await page.$('#xmDebtList [data-xm-pay]');
  if(!payBtn){ console.log('NO DEBT ROW'); await b.close(); process.exit(0); }
  await payBtn.click(); await page.waitForTimeout(1200);
  const st=await page.evaluate(()=>{
    const pay=document.getElementById('xmPaymentModal');
    const debts=document.getElementById('debtsModal');
    const payZ=Number(getComputedStyle(pay).zIndex), debtsZ=Number(getComputedStyle(debts).zIndex);
    const r=pay.querySelector('.xm-modal').getBoundingClientRect();
    const topEl=document.elementFromPoint(Math.round(r.left+r.width/2), Math.round(r.top+30));
    return {debtsOpen, payOpen:!pay.hidden, payZ, debtsZ, onTop:Boolean(topEl&&topEl.closest('#xmPaymentModal'))};
  });
  console.log('LAYER', JSON.stringify(st));
  await page.screenshot({path:'shots/fix-layer.png'});
  console.log('ERRORS', errors.slice(0,3));
  await b.close(); process.exit(0);
})();
