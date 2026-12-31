const {open,signIn,ensureCustomersModal}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page); await page.waitForTimeout(800);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1400);
  const btn=await page.$('#customerDetailModal [data-xm-export]');
  console.log('BTN', !!btn);
  if(btn) await btn.click();
  await page.waitForTimeout(6000);
  const st=await page.evaluate(()=>{
    const m=document.getElementById('xmStatementPreviewModal');
    const host=document.getElementById('xmStatementPreviewContent');
    return {open: m && !m.hidden, canvases: host?host.querySelectorAll('canvas').length:0,
      title: (document.getElementById('xmStatementPreviewTitle')||{}).textContent,
      size: host&&host.querySelector('canvas')?host.querySelector('canvas').width+'x'+host.querySelector('canvas').height:'none',
      toast: (document.getElementById('toast')||{}).textContent};
  });
  console.log('STATE', JSON.stringify(st));
  await page.screenshot({path:'shots/stmt-preview-phone.png'});
  await page.setViewportSize({width:1280,height:900}); await page.waitForTimeout(900);
  await page.screenshot({path:'shots/stmt-preview-desktop.png'});
  console.log('ERRORS', errors.slice(0,4)); await b.close(); process.exit(0);
})();
