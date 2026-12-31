const {open,signIn}=require('./lib2');
(async()=>{
  const {b,page,errors}=await open({width:390,height:844});
  await signIn(page,'test@xmetal.com','123456');
  const n=await page.evaluate(()=>window.XMetalCustomers?window.XMetalCustomers.customers().length:-1);
  console.log('CUSTOMERS', n);
  console.log('ERRORS', errors.slice(0,5));
  await b.close(); process.exit(0);
})();
