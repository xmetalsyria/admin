const {chromium}=require('playwright-core');
const LIVE = process.env.XM_LIVE === '1';
(async()=>{
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await (await b.newContext({viewport:{width:1280,height:800},locale:'ar'})).newPage();
  const errors=[]; page.on('pageerror',e=>errors.push(e.message));
  await page.goto(LIVE?'https://xmetalsyria.github.io/admin/':'http://localhost:8099/index.html',{waitUntil:'load'});
  await page.waitForTimeout(5000);
  await page.click('#toolbarMenuButton'); await page.waitForTimeout(300);
  await page.click('#accountLogoutButton'); await page.waitForTimeout(400);
  await page.fill('#email',process.env.XM_TEST_EMAIL); await page.fill('#password',process.env.XM_TEST_PASS);
  await page.click('#loginForm button[type="submit"]');
  for(let i=0;i<30;i++){ await page.waitForTimeout(700); const s=await page.evaluate(()=>window.XMetalLocalSync.status().state); if(s==='synced') break; }
  const res=await page.evaluate(async()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    const U=()=>db.collection('users').doc(uid);
    const fp=window.firebase.firestore.FieldPath.documentId();
    const tests=[
      ['sales history', ()=>U().collection('sales').where('timestamp','>',0).orderBy('timestamp','desc').limit(20).get()],
      ['activity summaries', ()=>U().collection('activityLog').where('recordType','==','summary').orderBy('timestamp','desc').limit(25).get()],
      ['purchase invoice summaries', ()=>U().collection('purchaseInvoices').where('recordType','==','summary').orderBy('timestamp','desc').limit(25).get()],
      ['activity by entity', ()=>U().collection('activityLog').where('entity','==','productInvoice').get()],
      ['stats by owner', ()=>U().collection('stats').where('ownerUid','==',uid).get()],
      ['purchase orders createdAt desc', ()=>U().collection('purchaseOrders').orderBy('createdAt','desc').limit(5).get()],
      ['purchase orders serialNumber desc', ()=>U().collection('purchaseOrders').orderBy('serialNumber','desc').limit(1).get()],
      ['purchase orders createdAt asc', ()=>U().collection('purchaseOrders').orderBy('createdAt','asc').get()],
      ['inventory sessions by status', ()=>U().collection('inventoryCountSessions').where('status','in',['open','active','in_progress']).get()],
      ['balance verifications createdAt desc', ()=>U().collection('balanceVerifications').orderBy('createdAt','desc').limit(10).get()],
      ['items paged by document id', ()=>U().collection('items').orderBy(fp).limit(5).get()],
      ['stats document id range', ()=>U().collection('stats').where(fp,'>=','dailySummary_2026').where(fp,'<','dailySummary_2027').get()]
    ];
    const out=[];
    for(const [name,fn] of tests){
      try{ const s=await fn(); out.push({name, ok:true, docs:s.size}); }
      catch(e){ out.push({name, ok:false, code:e.code||'', msg:(e.message||'').slice(0,90)}); }
    }
    return out;
  });
  for(const r of res) console.log((r.ok?'PASS ':'FAIL ')+r.name+(r.ok?(' ('+r.docs+' docs)'):(' -> '+r.code+' '+r.msg)));
  console.log('PAGE ERRORS', errors.slice(0,5));
  await b.close(); process.exit(0);
})();
