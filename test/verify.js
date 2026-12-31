// Recomputes every number from the movement ledger and compares it with the
// stored customer summaries, the per-movement running balances and the totals.
async function verify(page){
  return page.evaluate(async ()=>{
    const db=window.getFirebaseDb(); const uid=window.firebaseAuth.currentUser.uid;
    const custSnap=await db.collection('users').doc(uid).collection('customers').get();
    const movSnap=await db.collection('users').doc(uid).collection('customerMovements').get();
    const totSnap=await db.collection('users').doc(uid).collection('stats').doc('customerTotals').get();
    const customers=custSnap.docs.map(d=>({id:d.id,...d.data()}));
    const movements=movSnap.docs.map(d=>({id:d.id,...d.data()}));
    const totals=totSnap.exists?totSnap.data():{};
    const problems=[];
    const r2=v=>Math.round((Number(v)||0)*1e10)/1e10;
    const eq=(a,b)=>Math.abs(r2(a)-r2(b))<0.005;
    const CURRENCIES=['primary','secondary'];
    const norm=(summary)=>{
      const data=summary||{};
      const stored=data.byCurrency&&typeof data.byCurrency==='object'?data.byCurrency:null;
      const out={};
      CURRENCIES.forEach(code=>{
        if(stored&&stored[code]) out[code]={purchases:r2(stored[code].purchases),paid:r2(stored[code].paid),balance:r2(stored[code].balance)};
        else if(code==='primary') out[code]={purchases:r2(data.totalPurchases),paid:r2(data.totalPaid),balance:r2(data.balance)};
        else out[code]={purchases:0,paid:0,balance:0};
      });
      return out;
    };
    const snapshot={customers:[],totals:{},movementCount:movements.length};
    let grand={primary:{debt:0,paid:0},secondary:{debt:0,paid:0}};
    customers.forEach(c=>{
      const summary=norm(c.summary);
      const mine=movements.filter(m=>m.customerId===c.id).sort((a,b)=>(Number(a.seq)||0)-(Number(b.seq)||0));
      const calc={primary:{purchases:0,paid:0,balance:0},secondary:{purchases:0,paid:0,balance:0}};
      const running={primary:0,secondary:0};
      mine.forEach(m=>{
        const cur=m.currency==='secondary'?'secondary':'primary';
        calc[cur].purchases=r2(calc[cur].purchases+(Number(m.totalDelta)||0));
        calc[cur].paid=r2(calc[cur].paid+(Number(m.paidDelta)||0));
        calc[cur].balance=r2(calc[cur].balance+(Number(m.balanceDelta)||0));
        if(m.appliedCurrency&&m.appliedCurrency!==cur){
          const applied=Number(m.appliedDelta)||0;
          calc[m.appliedCurrency].balance=r2(calc[m.appliedCurrency].balance+applied);
          calc[m.appliedCurrency].paid=r2(calc[m.appliedCurrency].paid-applied);
        }
        running[cur]=r2(running[cur]+(Number(m.balanceDelta)||0));
        if(m.appliedCurrency&&m.appliedCurrency!==cur){
          running[m.appliedCurrency]=r2(running[m.appliedCurrency]+(Number(m.appliedDelta)||0));
        }
        const stored=(m.balancesAfter||{})[cur];
        const expected=running[cur];
        if(stored!==undefined&&!eq(stored,expected)){
          problems.push(`${c.name}: رصيد الحركة ${m.id} (${cur}) = ${stored} != ${expected}`);
        }
      });
      CURRENCIES.forEach(code=>{
        ['purchases','paid','balance'].forEach(field=>{
          if(!eq(summary[code][field],calc[code][field])){
            problems.push(`${c.name}: ${code}.${field} = ${summary[code][field]} != ${calc[code][field]}`);
          }
        });
        grand[code].debt=r2(grand[code].debt+summary[code].balance);
        grand[code].paid=r2(grand[code].paid+summary[code].paid);
      });
      snapshot.customers.push({name:c.name,summary:summary});
    });
    CURRENCIES.forEach(code=>{
      const storedDebt=totals.debt&&totals.debt[code]!==undefined?totals.debt[code]:(code==='primary'?(totals.totalDebt||0):0);
      const storedPaid=totals.paid&&totals.paid[code]!==undefined?totals.paid[code]:(code==='primary'?(totals.totalPaid||0):0);
      if(!eq(storedDebt,grand[code].debt)) problems.push(`totals.debt.${code} = ${storedDebt} != ${grand[code].debt}`);
      if(!eq(storedPaid,grand[code].paid)) problems.push(`totals.paid.${code} = ${storedPaid} != ${grand[code].paid}`);
      snapshot.totals[code]={debt:r2(storedDebt),paid:r2(storedPaid)};
    });
    snapshot.debtorsCount=totals.debtorsCount;
    snapshot.customersCount=totals.customersCount;
    return {ok:problems.length===0,problems,snapshot};
  });
}
module.exports={verify};
