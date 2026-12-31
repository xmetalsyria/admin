const {open,signIn}=require('./lib2');
const {verify}=require('./verify');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>{console.log('DIALOG',d.message()); d.accept();});
  await signIn(page,'test@xmetal.com','123456');
  const sales=await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    const snap=await db.collection('users').doc(uid).collection('sales').get();
    return snap.docs.filter(d=>d.id.indexOf('_meta')!==0&&d.id.indexOf('_detail')!==0).map(d=>{const v=d.data();return {id:d.id,type:v.type,item:v.itemName,qty:v.quantity,total:v.totalAmount,status:v.status};});
  });
  console.log('SALES', JSON.stringify(sales));
  const target=sales.find(s=>s.type!=='invoice'&&s.status!=='cancelled');
  await page.click('#recordsButton'); await page.waitForTimeout(1800);
  const btns=await page.evaluate(()=>[...document.querySelectorAll('[data-edit-sale]')].map(b=>b.getAttribute('data-edit-sale')));
  console.log('EDIT BUTTONS', JSON.stringify(btns), 'target', target&&target.id);
  if(!target||!btns.includes(target.id)){ console.log('TARGET NOT LISTED'); await b.close(); process.exit(0); }
  await page.click(`[data-edit-sale="${target.id}"]`); await page.waitForTimeout(1800);
  const st=await page.evaluate(()=>({qty:document.getElementById('saleQuantity').value,price:document.getElementById('salePrice').value}));
  await page.fill('#saleQuantity','2'); await page.waitForTimeout(700);
  const st2=await page.evaluate(()=>({qty:document.getElementById('saleQuantity').value,price:document.getElementById('salePrice').value,total:document.getElementById('calculatedTotal').textContent}));
  console.log('EDIT', JSON.stringify(st),'->',JSON.stringify(st2));
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(4000);
  const err=await page.evaluate(()=>({e:document.getElementById('saleError').textContent, open:!document.getElementById('saleModal').hidden}));
  console.log('AFTER SAVE', JSON.stringify(err));
  await page.evaluate(()=>{['saleModal','historyModal'].forEach(id=>{const m=document.getElementById(id); if(m) m.hidden=true;});});
  await page.waitForTimeout(600);
  const v=await verify(page);
  console.log('C1 EDIT LIVE', v.ok, JSON.stringify(v.snapshot.customers[0].summary), JSON.stringify(v.snapshot.totals), JSON.stringify(v.problems));
  console.log('ERRORS', errors.slice(0,5));
  await b.close(); process.exit(0);
})();
