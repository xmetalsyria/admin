const {open,signIn,ensureCustomersModal}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456'); await page.waitForTimeout(1500);
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page); await page.waitForTimeout(800);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1500);
  await page.waitForFunction(()=>document.querySelectorAll('#xmLedger .xm-ledger-card').length>0,{timeout:20000}).catch(()=>{});
  await page.click('#customerDetailModal [data-xm-export]'); await page.waitForTimeout(6500);
  await page.screenshot({path:'shots/stmt-v4-phone.png'});
  await page.setViewportSize({width:1280,height:1000}); await page.waitForTimeout(700);
  await page.screenshot({path:'shots/stmt-v4-desktop.png'});
  // pagination probe with synthetic rows
  const pag=await page.evaluate(async()=>{
    const movements=[];
    for(let i=0;i<30;i++){
      movements.push({date:'31/12/2026، 4:'+String(10+i).padStart(2,'0')+' م',
        detail:(i%5===0?'سداد':'بيع بالدين — بطارية 12V × 2'),
        amount:(i%5===0?'−':'')+'500 ل.س', method:(i%5===0?'نقدي':'—'),
        balance:(3000+i*500).toLocaleString('en-US')+' ل.س'});
    }
    const payload={statementNumber:99,timestamp:Date.now(),organizerName:'Test',customerName:'أبو علي',
      customerPhone:'0937000222',customerAddress:'بصرى الشام',companyProfileAtSale:(window.xmetalContext.companyProfile?window.xmetalContext.companyProfile():{}),
      scopeLabel:'كشف ديون',movements:movements,
      summaryRows:[{label:'المشتريات (ل.س)',value:'15,000 ل.س'},{label:'السداد (ل.س)',value:'3,000 ل.س'},{label:'الدين المتبقي (ل.س)',value:'12,000 ل.س',danger:true}]};
    const canvases=await window.XMetalStatementRenderer.render(payload,1);
    const host=document.getElementById('xmStatementPreviewContent');
    host.innerHTML=''; canvases.forEach(c=>{c.className='invoice-preview-canvas'; host.appendChild(c);});
    return canvases.length;
  });
  console.log('PAGES', pag);
  await page.waitForTimeout(600);
  await page.screenshot({path:'shots/stmt-v4-pag1.png'});
  await page.evaluate(()=>{const h=document.getElementById('xmStatementPreviewContent'); if(h&&h.children[1]) h.children[1].scrollIntoView();});
  await page.waitForTimeout(500);
  await page.screenshot({path:'shots/stmt-v4-pag2.png'});
  console.log('ERRORS', errors.slice(0,3)); await b.close(); process.exit(0);
})();
