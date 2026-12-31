const {open,signIn,ensureCustomersModal}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    await db.collection('users').doc(uid).set({companyProfile:{
      name:'معادن إكس', offerings:'حديد وصفائح ومعدات', details:'بيع بالتجزئة والجملة',
      address:'دمشق - شارع الحمرا', contacts:[{name:'المكتب',phone:'+963 9377 086 49'}],
      socialLinks:[{platform:'whatsapp',url:'https://wa.me/963937708649'}]
    }},{merge:true});
  });
  await page.reload({waitUntil:'load'}); await page.waitForTimeout(5000);
  await signIn(page,'test@xmetal.com','123456');
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await ensureCustomersModal(page); await page.waitForTimeout(900);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1200);
  await page.waitForFunction(()=>document.querySelectorAll('#xmLedger .xm-ledger-card').length>0,{timeout:15000}).catch(()=>{});
  console.log('CARDS', await page.evaluate(()=>document.querySelectorAll('#xmLedger .xm-ledger-card').length));
  await page.click('#customerDetailModal [data-xm-export]'); await page.waitForTimeout(6500);
  await page.screenshot({path:'shots/stmt-branded-phone.png'});
  // download check
  const dl=await page.evaluate(()=>{const b=document.getElementById('xmStatementDownload'); if(!b) return 'no-btn'; b.click(); return 'clicked';});
  await page.waitForTimeout(2500);
  const st=await page.evaluate(()=>{const m=document.getElementById('xmStatementPreviewModal'); return {open:m&&!m.hidden, title:(document.getElementById('xmStatementPreviewTitle')||{}).textContent};});
  console.log('DL', dl, JSON.stringify(st));
  console.log('ERRORS', errors.slice(0,4)); await b.close(); process.exit(0);
})();
