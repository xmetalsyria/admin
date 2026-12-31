const {chromium}=require('playwright-core');
const {serve}=require('./serve');
async function open(viewport,url){
  const s=url?null:await serve(8099);
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await (await b.newContext({viewport:viewport||{width:390,height:844},locale:'ar',serviceWorkers:'block'})).newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push('pageerror: '+e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push('console: '+m.text().slice(0,180));});
  await page.goto(url||'http://localhost:8099/index.html',{waitUntil:'load'});
  await page.waitForTimeout(url?6000:4500);
  return {s,b,page,errors};
}
async function signIn(page,email,pass){
  await page.click('#toolbarMenuButton'); await page.waitForTimeout(300);
  const logout=await page.$('#accountLogoutButton');
  if(logout){ await page.click('#accountLogoutButton'); await page.waitForTimeout(400); }
  const emailBox=await page.$('#email');
  if(!emailBox || !(await emailBox.isVisible())){ await page.waitForTimeout(1200); return; }
  await page.fill('#email',email); await page.fill('#password',pass);
  await page.click('#loginForm button[type="submit"]');
  for(let i=0;i<40;i++){ await page.waitForTimeout(600);
    const st=await page.evaluate(()=>window.XMetalLocalSync?window.XMetalLocalSync.status().state:'');
    if(st==='synced') break; }
  await page.waitForTimeout(800);
}
async function ensureCustomersModal(page){
  const open = await page.evaluate(()=>!document.getElementById('customersModal').hidden);
  if (open) return;
  const menuHidden = await page.evaluate(()=>document.getElementById('toolbarMenu').hidden);
  if (menuHidden) { await page.click('#toolbarMenuButton'); await page.waitForTimeout(400); }
  await page.click('#xmMenuCustomers'); await page.waitForTimeout(700);
}
async function addCustomer(page,{name,phone,address,notes}){
  await ensureCustomersModal(page);
  await page.click('#xmAddCustomer'); await page.waitForTimeout(500);
  await page.fill('#xmCustomerName',name);
  if(phone) await page.fill('#xmCustomerPhone',phone);
  if(address) await page.fill('#xmCustomerAddress',address);
  if(notes) await page.fill('#xmCustomerNotes',notes);
  await page.click('#xmCustomerForm button[type="submit"]');
  for (let i=0;i<20;i++){
    await page.waitForTimeout(400);
    const found = await page.evaluate((n)=>window.XMetalCustomers.customers().some(c=>c.name===n), name);
    if (found) break;
  }
  await page.waitForTimeout(300);
}
async function state(page){
  return page.evaluate(()=>({customers: window.XMetalCustomers.customers().map(c=>({id:c.id,name:c.name,summary:c.summary})),
    totals: window.XMetalCustomers.totals()}));
}
async function resetCustomers(page){
  await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    for(const c of ['customers','customerMovements']){
      const snap=await db.collection('users').doc(uid).collection(c).get();
      for(const d of snap.docs) await db.collection('users').doc(uid).collection(c).doc(d.id).delete();
    }
    await db.collection('users').doc(uid).collection('stats').doc('customerTotals')
      .set({totalDebt:0,totalPaid:0,debtorsCount:0,customersCount:0,updatedAt:Date.now()});
  });
  await page.waitForTimeout(1500);
}
async function resetAll(page){
  await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    for(const c of ['customers','customerMovements']){
      const snap=await db.collection('users').doc(uid).collection(c).get();
      for(const d of snap.docs) await db.collection('users').doc(uid).collection(c).doc(d.id).delete();
    }
    const sales=await db.collection('users').doc(uid).collection('sales').get();
    for(const d of sales.docs){
      const data=d.data();
      if(data.type==='invoice' || d.id.indexOf('_detail_')===0){
        await db.collection('users').doc(uid).collection('sales').doc(d.id).delete();
      }
    }
    const items=await db.collection('users').doc(uid).collection('items').get();
    for(const d of items.docs){ await db.collection('users').doc(uid).collection('items').doc(d.id).update({quantity:20}); }
    await db.collection('users').doc(uid).collection('stats').doc('customerTotals')
      .set({totalDebt:0,totalPaid:0,debtorsCount:0,customersCount:0,updatedAt:Date.now()});
  });
  await page.waitForTimeout(1500);
}
module.exports={open,signIn,addCustomer,state,ensureCustomersModal,resetCustomers,resetAll};
