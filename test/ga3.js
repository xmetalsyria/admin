const {chromium}=require('playwright-core');
const URL='https://xmetalsyria.github.io/admin/';
const out=[]; const push=(n,ok,x)=>out.push([n,ok,x||'']);
async function addProduct(page,name,buy,sell,qty){
  await page.click('#addProductButton'); await page.waitForTimeout(1000);
  await page.fill('#adminProductName',name); await page.fill('#adminPurchasePrice',String(buy));
  await page.fill('#adminSalePrice',String(sell)); await page.fill('#adminQuantity',String(qty));
  await page.evaluate(()=>{const m=document.getElementById('locationEditModal'); const b=[...m.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='حفظ'); if(b) b.click();});
  await page.waitForTimeout(1800);
  await page.evaluate(()=>{const w=document.querySelector('.below-cost-confirm-save'); if(w) w.click();});
  await page.waitForTimeout(1000);
  await page.evaluate(()=>document.querySelectorAll('.below-cost-warning-global').forEach(n=>n.remove()));
}
async function sale(page,{item,price,type,paid,method}){
  await page.evaluate(i=>document.querySelector('[data-sell-item="'+i+'"]').click(), item);
  await page.waitForTimeout(1400);
  await page.evaluate(()=>{const el=document.getElementById('salePrice'); el.value=''; el.dispatchEvent(new Event('input',{bubbles:true}));});
  await page.type('#salePrice',String(price),{delay:10});
  await page.evaluate(t=>{const b=document.querySelector('#saleCustomerBlock [data-xm-pay-type="'+t+'"]'); if(b) b.click();}, type);
  await page.waitForTimeout(500);
  const cust=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0];
  if(type!=='cash'){ await page.selectOption('#saleCustomerSelect', cust.id); await page.waitForTimeout(400); }
  if(type==='partial'){ await page.fill('#salePartialAmount',String(paid)); await page.waitForTimeout(300); }
  if(method){ await page.evaluate(m=>{const s=document.getElementById('saleCashMethod')||document.getElementById('salePartialMethod'); if(!s) return; const o=[...s.options].find(o=>o.textContent.trim()===m); if(o){s.value=o.value; s.dispatchEvent(new Event('change',{bubbles:true}));}}, method); }
  await page.click('#saleForm button[type="submit"]'); await page.waitForTimeout(1500);
  await page.evaluate(()=>{const w=document.querySelector('.below-cost-confirm-save'); if(w) w.click();});
  await page.waitForTimeout(3500);
  await page.evaluate(()=>{document.querySelectorAll('.below-cost-warning-global').forEach(n=>n.remove()); const m=document.getElementById('saleModal'); if(m) m.hidden=true;});
}
(async()=>{
  const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true});
  const page=await b.newPage({viewport:{width:390,height:844}});
  page.on('dialog',d=>d.accept());
  const errors=[]; page.on('pageerror',e=>errors.push(String(e).slice(0,140)));
  await page.goto(URL,{waitUntil:'load'}); await page.waitForTimeout(6000);
  await addProduct(page,'بطارية 12V',100,150,20);
  await addProduct(page,'شاحن سريع',50,80,10);
  // customer
  await page.evaluate(()=>document.getElementById('toolbarMenuButton').click()); await page.waitForTimeout(400);
  await page.evaluate(()=>document.getElementById('xmMenuCustomers').click()); await page.waitForTimeout(1000);
  await page.click('#xmAddCustomer'); await page.waitForTimeout(700);
  await page.fill('#xmCustomerName','أحمد العلي'); await page.fill('#xmCustomerPhone','0992077342');
  await page.evaluate(()=>{const f=document.getElementById('xmCustomerForm'); f.requestSubmit?f.requestSubmit():f.querySelector('button[type="submit"]').click();});
  await page.waitForTimeout(1400);
  await page.evaluate(()=>{document.getElementById('customersModal').hidden=true;});
  const items=await page.evaluate(()=>[...document.querySelectorAll('[data-sell-item]')].map(x=>x.getAttribute('data-sell-item')));
  await sale(page,{item:items[0],price:150,type:'cash'});
  await sale(page,{item:items[1],price:80,type:'debt'});
  await sale(page,{item:items[0],price:150,type:'partial',paid:50});
  const sum=await page.evaluate(()=>{const c=window.XMetalCustomers.customers()[0]; const s=c.summary; return s;});
  push('مبيعات (نقدي 150 + آجل 80 + جزئي 150 دُفع 50)', sum && sum.secondary ? (sum.byCurrency.primary.purchases===230 && sum.byCurrency.primary.paid===50 && sum.byCurrency.primary.balance===180) : false, JSON.stringify(sum));
  await page.screenshot({path:'shots/g-home-after.png'});
  // customer detail with cycles
  await page.evaluate(()=>document.getElementById('toolbarMenuButton').click()); await page.waitForTimeout(400);
  await page.evaluate(()=>document.getElementById('xmMenuCustomers').click()); await page.waitForTimeout(1000);
  const cid=(await page.evaluate(()=>window.XMetalCustomers.customers()))[0].id;
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(2000);
  const cyc=await page.evaluate(()=>[...document.querySelectorAll('#xmLedger .xm-cycle-head')].map(h=>h.textContent.replace(/\s+/g,' ').trim()));
  push('دورات الدين في بطاقة الزبون', cyc.some(t=>/جارية/.test(t)), JSON.stringify(cyc).slice(0,220));
  await page.screenshot({path:'shots/g-customer-detail.png'});
  // debts section
  await page.evaluate(()=>{document.getElementById('customerDetailModal').hidden=true; document.getElementById('customersModal').hidden=true;});
  await page.evaluate(()=>document.getElementById('toolbarMenuButton').click()); await page.waitForTimeout(400);
  await page.evaluate(()=>document.getElementById('xmMenuDebts').click()); await page.waitForTimeout(1200);
  const debts=await page.evaluate(()=>document.getElementById('debtsModal').textContent.replace(/\s+/g,' ').trim().slice(0,160));
  push('قسم الديون يعرض الدين', /180/.test(debts)||/\$ ?180/.test(debts), debts);
  await page.screenshot({path:'shots/g-debts.png'});
  // methods window with receipts
  await page.evaluate(()=>{document.getElementById('debtsModal').hidden=true;});
  await page.evaluate(()=>document.getElementById('xmMenuPaymentMethods').click()); await page.waitForTimeout(2200);
  const methods=await page.evaluate(()=>[...document.querySelectorAll('#xmMethodList .xm-method-row')].map(r=>r.textContent.replace(/\s+/g,' ').trim()));
  push('نافذة طرق الدفع والمقبوضات', methods.length>=1, JSON.stringify(methods).slice(0,260));
  await page.screenshot({path:'shots/g-methods.png'});
  await page.evaluate(()=>{document.getElementById('xmPaymentMethodsModal').hidden=true;});
  // statement export from customer
  await page.evaluate(()=>document.getElementById('xmMenuCustomers').click()); await page.waitForTimeout(1200);
  await page.click(`#xmCustomerCards [data-customer="${cid}"]`); await page.waitForTimeout(1800);
  await page.waitForFunction(()=>document.querySelectorAll('#xmLedger .xm-ledger-card').length>0,{timeout:15000}).catch(()=>{});
  await page.click('#customerDetailModal [data-xm-export]'); await page.waitForTimeout(6000);
  const st=await page.evaluate(()=>({open:(()=>{const m=document.getElementById('xmStatementPreviewModal');return m&&!m.hidden;})(), title:(document.getElementById('xmStatementPreviewTitle')||{}).textContent}));
  push('تصدير كشف الحساب كصورة', st.open, JSON.stringify(st));
  await page.setViewportSize({width:1280,height:1000}); await page.waitForTimeout(700);
  await page.screenshot({path:'shots/g-statement.png'});
  console.log('RESULTS'); out.forEach(r=>console.log(' •',r[0],'|',r[1]?'PASS':'FAIL','|',String(r[2]).slice(0,300)));
  console.log('ERRORS', errors.slice(0,4));
  await b.close(); process.exit(0);
})();
