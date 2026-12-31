const {open,signIn,ensureCustomersModal}=require('./lib2');
(async()=>{
  const {b,s,page,errors}=await open({width:1280,height:800});
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await page.evaluate(()=>{ window.__copied=null;
    if(navigator.clipboard){ const w=navigator.clipboard.writeText.bind(navigator.clipboard);
      navigator.clipboard.writeText=function(t){ window.__copied=t; return w(t).catch(()=>{}); }; }
    const orig=document.execCommand.bind(document);
    document.execCommand=function(cmd){ if(cmd==='copy'){ const t=document.activeElement; if(t&&t.value) window.__copied=t.value; } return orig(cmd); };
  });
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page);
  await page.waitForTimeout(800);
  await page.screenshot({path:'shots/d-customers.png'});
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1500);
  await page.screenshot({path:'shots/d-detail.png'});
  await page.click('#customerDetailModal [data-xm-share]'); await page.waitForTimeout(1500);
  const copied=await page.evaluate(()=>window.__copied);
  console.log('STATEMENT >>>\n'+(copied||'(none)'));
  await page.evaluate(()=>{document.getElementById('customerDetailModal').hidden=true;document.getElementById('customersModal').hidden=true;});
  const menuHidden=await page.evaluate(()=>document.getElementById('toolbarMenu').hidden);
  if(menuHidden){ await page.click('#toolbarMenuButton'); await page.waitForTimeout(400); }
  await page.click('#xmMenuDebts'); await page.waitForTimeout(1500);
  await page.screenshot({path:'shots/d-debts.png'});
  console.log('ERRORS', errors.slice(0,6));
  await b.close(); s.close(); process.exit(0);
})();
