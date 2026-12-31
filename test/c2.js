const {open,signIn,addCustomer,state,resetCustomers}=require('./lib2');
(async()=>{
  const {s,b,page,errors}=await open();
  await signIn(page,'test@xmetal.com','123456');
  await resetCustomers(page);
  await addCustomer(page,{name:'أبو محمد',phone:'0937000111',address:'بصرى الشام - السوق',notes:'زبون دائم'});
  await addCustomer(page,{name:'سامر الحلاق',phone:'0999888777',address:'درعا'});
  await addCustomer(page,{name:'ليلى',phone:'0944555666'});
  await page.waitForTimeout(600);
  await page.screenshot({path:'shots/c2-cards.png'});
  console.log(JSON.stringify(await state(page),null,1).slice(0,600));
  console.log('ERRORS',errors.slice(0,6));
  await b.close(); s.close(); process.exit(0);
})();
