const {open} = require('./lib2');
(async () => {
  const {s, b, page, errors} = await open({width:390, height:844});
  page.on('dialog', d => d.accept());
  const log = [];
  const shot = async n => { await page.screenshot({path:'/downloads/'+n+'.png'}); log.push('shot '+n); };
  try {
    await page.waitForTimeout(3000);
    await page.click('#toolbarMenuButton'); await page.waitForTimeout(600);
    await page.click('#xmMenuCustomers'); await page.waitForTimeout(1800);
    await page.click('#xmAddCustomer'); await page.waitForTimeout(600);
    await page.fill('#xmCustomerName','أبو محمد');
    await page.click('#xmCustomerForm button[type="submit"]'); await page.waitForTimeout(2000);
    await page.click('[data-customer]'); await page.waitForTimeout(1500);
    await page.click('[data-xm-opening]'); await page.waitForTimeout(900);
    await shot('new-debt-form');
    // cash debt 20000 dated 2026-12-10
    await page.fill('#xmOpeningAmount','20000');
    await page.fill('#xmOpeningDate','2026-12-10');
    await page.fill('#xmOpeningNote','سلفة');
    await page.click('#xmOpeningForm button[type="submit"]'); await page.waitForTimeout(2500);
    let st = await page.evaluate(()=>{
      const d=document.getElementById('xmCustomerDetail');
      const acts=[...document.querySelectorAll('.xm-ledger-action')].map(x=>x.textContent.trim());
      return {bal:window.XMetalCustomers.customers()[0].summary.byCurrency.primary.balance, acts, oldest:document.getElementById('xmOldestDebt')?.textContent};
    });
    log.push('after add: '+JSON.stringify(st));
    await shot('statement-actions');
    // edit the debt: 20000 -> 30000
    await page.click('[data-xm-move-edit]'); await page.waitForTimeout(900);
    await shot('edit-form');
    const editFields = await page.evaluate(()=>({amount:document.getElementById('xmMoveAmount')?.value, date:document.getElementById('xmMoveDate')?.value, note:document.getElementById('xmMoveNote')?.value, kind:document.querySelector('[data-move-kind].is-active')?.textContent}));
    log.push('edit prefilled: '+JSON.stringify(editFields));
    await page.fill('#xmMoveAmount','30000');
    await page.click('#xmMoveEditForm button[type="submit"]'); await page.waitForTimeout(2800);
    st = await page.evaluate(()=>({bal:window.XMetalCustomers.customers()[0].summary.byCurrency.primary.balance, ledger:document.querySelector('.xm-ledger-card .xm-ledger-amount')?.textContent}));
    log.push('after edit: '+JSON.stringify(st));
    // delete it
    await page.click('[data-xm-move-delete]'); await page.waitForTimeout(2800);
    st = await page.evaluate(()=>({bal:window.XMetalCustomers.customers()[0].summary.byCurrency.primary.balance, empty:document.getElementById('xmLedger')?.innerText.slice(0,60)}));
    log.push('after delete: '+JSON.stringify(st));
    await shot('after-delete');
  } catch (e) { log.push('ERROR '+e.message); }
  console.log(log.join('\n'));
  if (errors.length) console.log('page errors:\n'+errors.slice(0,6).join('\n'));
  await b.close(); if (s) s.close();
})();
