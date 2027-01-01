const {open} = require('./lib2');
(async () => {
  const {s, b, page, errors} = await open({width:390, height:844});
  await page.waitForTimeout(2500);
  const st1 = await page.evaluate(()=>({url:location.href, menu:!!document.getElementById('toolbarMenuButton'), menuHidden:document.getElementById('toolbarMenu')?.hidden, cust:!!document.getElementById('xmMenuCustomers'), body:document.body.innerText.slice(0,120)}));
  console.log('before:', JSON.stringify(st1));
  await page.click('#toolbarMenuButton'); await page.waitForTimeout(900);
  const st2 = await page.evaluate(()=>({menuHidden:document.getElementById('toolbarMenu').hidden, items:[...document.querySelectorAll('#toolbarMenu button')].map(b=>b.id).slice(0,6)}));
  console.log('after click:', JSON.stringify(st2));
  console.log('errors:', errors.slice(0,5).join('\n'));
  await b.close(); if (s) s.close();
})();
