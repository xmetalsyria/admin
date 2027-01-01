const {open} = require('./lib2');
(async () => {
  const {s, b, page, errors} = await open({width:390, height:844});
  const log = [];
  const shot = async (name) => { await page.screenshot({path:'/downloads/'+name+'.png'}); log.push('shot '+name); };
  try {
    await page.waitForTimeout(3000);
    // guest mode: create a customer
    await page.click('#toolbarMenuButton'); await page.waitForTimeout(500);
    await page.click('#xmMenuCustomers'); await page.waitForTimeout(1500);
    await page.click('#xmAddCustomer'); await page.waitForTimeout(600);
    await page.fill('#xmCustomerName', 'أبو محمد');
    await page.click('#xmCustomerForm button[type="submit"]'); await page.waitForTimeout(2000);
    await page.click('[data-customer]'); await page.waitForTimeout(1500);
    const hasBtn = await page.evaluate(()=>!!document.querySelector('[data-xm-opening]'));
    log.push('add-debt button: '+hasBtn);
    await page.click('[data-xm-opening]'); await page.waitForTimeout(900);
    await shot('debt-form-cash');
    const kinds = await page.evaluate(()=>[...document.querySelectorAll('[data-xm-debt-kind]')].map(x=>x.textContent.trim()+(x.classList.contains('is-active')?'*':'')));
    log.push('kinds: '+JSON.stringify(kinds));
    // switch to purchases and add two items
    await page.click('[data-xm-debt-kind="purchases"]'); await page.waitForTimeout(500);
    await page.click('#xmOpeningAddItem'); await page.waitForTimeout(300);
    const names = await page.$$('.xm-opening-item-name');
    const prices = await page.$$('.xm-opening-item-price');
    await names[0].fill('بطارية 12V'); await prices[0].fill('45000'); await page.waitForTimeout(300);
    await names[1].fill('شمعة إشعال'); await prices[1].fill('5000'); await page.waitForTimeout(400);
    const total = await page.evaluate(()=>document.getElementById('xmOpeningItemsTotal').textContent);
    const amount = await page.evaluate(()=>document.getElementById('xmOpeningAmount').value);
    log.push('items total: '+total+' | amount field: '+amount);
    await page.fill('#xmOpeningDate','2026-12-15');
    await page.fill('#xmOpeningNote','دفتر قديم');
    await shot('debt-form-purchases');
    await page.click('#xmOpeningForm button[type="submit"]'); await page.waitForTimeout(3000);
    const state = await page.evaluate(()=>{
      const d=document.getElementById('xmCustomerDetail');
      const t=window.XMetalCustomers.totals();
      return {detail:d?d.innerText.replace(/\n+/g,' | ').slice(0,320):null, totals:t, oldest:document.getElementById('xmOldestDebt')?.textContent};
    });
    log.push('after save: '+JSON.stringify(state));
    await shot('debt-saved');
  } catch (e) {
    log.push('ERROR '+e.message);
  }
  console.log(log.join('\n'));
  if (errors.length) console.log('page errors:\n'+errors.slice(0,8).join('\n'));
  await b.close(); if (s) s.close();
})();
