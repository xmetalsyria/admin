const {open,signIn}=require('./lib2');
const URL='https://xmetalsyria.github.io/admin/';
(async()=>{
  const {b,page,errors}=await open({width:390,height:844},URL);
  page.on('dialog',d=>d.accept());
  page.on('console',m=>{const t=m.text(); if(/error|تعذر|Unhandled/i.test(t)) console.log('CONSOLE',t.slice(0,180));});
  page.on('pageerror',e=>console.log('PAGEERROR', String(e).slice(0,200)));
  await signIn(page,'test@xmetal.com','123456'); await page.waitForTimeout(1500);
  await page.evaluate(()=>document.getElementById('xmMenuDebts').click()); await page.waitForTimeout(1500);
  await page.evaluate(()=>{document.querySelector('[data-xm-debt-cycles]').click();});
  await page.waitForTimeout(2500);
  const attr=await page.evaluate(()=>{const b=document.querySelector('[data-xm-cycle-export]'); return b?{n:b.getAttribute('data-xm-cycle-export'), c:b.getAttribute('data-xm-cycle-customer')}:null;});
  console.log('ATTR', JSON.stringify(attr));
  await page.evaluate(()=>{document.querySelector('[data-xm-cycle-export]').click();});
  for(let i=0;i<7;i++){ await page.waitForTimeout(1200);
    const t=await page.evaluate(()=>({toast:(document.getElementById('toast')||{}).textContent, open:(()=>{const m=document.getElementById('xmStatementPreviewModal');return m&&!m.hidden;})()}));
    if(t.toast||t.open) console.log('T'+i, JSON.stringify(t));
  }
  console.log('ERRORS', errors.slice(0,4)); await b.close(); process.exit(0);
})();
