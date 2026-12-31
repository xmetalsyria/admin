const {open,signIn,ensureCustomersModal}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await page.waitForTimeout(1500);
  await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    try{ await db.collection('users').doc(uid).collection('customers').doc('_meta_statement_counter').delete(); }catch(e){}
  });
  await page.reload({waitUntil:'load'}); await page.waitForTimeout(4500);
  await signIn(page,'test@xmetal.com','123456'); await page.waitForTimeout(1500);
  const custs=await page.evaluate(()=>window.XMetalCustomers.customers().map(c=>({id:c.id,name:c.name})));
  console.log('CUSTS', JSON.stringify(custs));
  const cid=custs[0].id;
  await ensureCustomersModal(page); await page.waitForTimeout(800);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1500);
  await page.waitForFunction(()=>document.querySelectorAll('#xmLedger .xm-ledger-card').length>0,{timeout:20000}).catch(()=>{});
  console.log('CARDS', await page.evaluate(()=>document.querySelectorAll('#xmLedger .xm-ledger-card').length));
  await page.click('#customerDetailModal [data-xm-export]'); await page.waitForTimeout(7000);
  const st=await page.evaluate(()=>{const m=document.getElementById('xmStatementPreviewModal'); const h=document.getElementById('xmStatementPreviewContent'); return {open:m&&!m.hidden, pages:h?h.querySelectorAll('canvas').length:0, title:(document.getElementById('xmStatementPreviewTitle')||{}).textContent};});
  console.log('STATE', JSON.stringify(st));
  await page.screenshot({path:'shots/stmt-v3-phone.png'});
  await page.setViewportSize({width:1280,height:900}); await page.waitForTimeout(800);
  await page.screenshot({path:'shots/stmt-v3-desktop.png'});
  console.log('ERRORS', errors.slice(0,3)); await b.close(); process.exit(0);
})();
