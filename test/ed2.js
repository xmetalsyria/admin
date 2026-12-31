const {open,signIn}=require('./lib2');
const {verify}=require('./verify');
(async()=>{
  const {b,page,errors}=await open({width:390,height:844});
  page.on('dialog',d=>d.accept());
  await signIn(page,'test@xmetal.com','123456');
  const target=await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    const snap=await db.collection('users').doc(uid).collection('sales').get();
    const rows=snap.docs.filter(d=>d.id.indexOf('_')!==0).map(d=>({id:d.id,...d.data()}));
    const p=rows.find(r=>r.paymentType==='partial');
    return p?{id:p.saleId,paid:p.paidAmount,due:p.dueAmount,total:p.totalAmount}:null;
  });
  console.log('TARGET PARTIAL', JSON.stringify(target));
  if(!target){ await b.close(); process.exit(0); }
  await page.click('#recordsButton'); await page.waitForTimeout(1800);
  await page.click(`[data-edit-sale="${target.id}"]`); await page.waitForTimeout(1800);
  const restored=await page.evaluate(()=>({type:[...document.querySelectorAll('#saleCustomerBlock [data-xm-pay-type]')].filter(b=>b.classList.contains('is-active')).map(b=>b.textContent.trim()),
    paid:document.getElementById('salePartialAmount').value,
    panel:!document.getElementById('salePartial').hidden}));
  console.log('RESTORED', JSON.stringify(restored));
  await page.fill('#salePartialAmount','15'); await page.waitForTimeout(600);
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(4500);
  const err=await page.evaluate(()=>document.getElementById('saleError').textContent);
  if(err) console.log('EDIT ERROR', err);
  await page.evaluate(()=>{['saleModal','historyModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});});
  await page.waitForTimeout(500);
  const v=await verify(page);
  const rows=await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    return (await db.collection('users').doc(uid).collection('customerMovements').get()).docs.map(d=>{const x=d.data();return {seq:x.seq,kind:x.kind,pd:x.paidDelta,bd:x.balanceDelta,after:x.balanceAfter};});
  });
  console.log('VERIFY', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.problems));
  console.log('ROWS', JSON.stringify(rows));
  console.log('ERRORS', errors.slice(0,4));
  await b.close(); process.exit(0);
})();
