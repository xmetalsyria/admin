// Recomputes every number from the movement ledger and compares it with the
// stored summaries and global totals. Returns a list of mismatches.
async function verify(page){
  return page.evaluate(async()=>{
    const uid=window.firebaseAuth.currentUser.uid;
    const db=window.getFirebaseDb();
    const U=(c)=>db.collection('users').doc(uid).collection(c);
    const custSnap=await U('customers').get();
    const movSnap=await U('customerMovements').get();
    const totalsSnap=await U('stats').doc('customerTotals').get();
    const totals=totalsSnap.exists?totalsSnap.data():{totalDebt:0,totalPaid:0,debtorsCount:0,customersCount:0};
    const movs=movSnap.docs.map(d=>Object.assign({id:d.id},d.data()));
    const problems=[];
    const round2=(v)=>Math.round((Number(v)+Number.EPSILON)*100)/100;
    let sumDebt=0, sumPaid=0, debtors=0;
    custSnap.docs.forEach(doc=>{
      const c=doc.data(); const s=c.summary||{};
      const mine=movs.filter(m=>m.customerId===doc.id);
      const expPurchases=round2(mine.reduce((a,m)=>a+Number(m.totalDelta||0),0));
      const expPaid=round2(mine.reduce((a,m)=>a+Number(m.paidDelta||0),0));
      const expBalance=round2(mine.reduce((a,m)=>a+Number(m.balanceDelta||0),0));
      if(round2(s.totalPurchases)!==expPurchases) problems.push(`${c.name}: المشتريات ${s.totalPurchases} != ${expPurchases}`);
      if(round2(s.totalPaid)!==expPaid) problems.push(`${c.name}: السداد ${s.totalPaid} != ${expPaid}`);
      if(round2(s.balance)!==expBalance) problems.push(`${c.name}: الدين ${s.balance} != ${expBalance}`);
      if(round2(s.balance)!==round2(expPurchases-expPaid)) problems.push(`${c.name}: الدين لا يساوي المشتريات-السداد`);
      // running balance per movement
      const ordered=mine.slice().sort((a,b)=>Number(a.seq)-Number(b.seq));
      let run=0;
      ordered.forEach(m=>{ run=round2(run+Number(m.balanceDelta||0));
        if(round2(m.balanceAfter)!==run) problems.push(`${c.name}: رصيد الحركة ${m.id} = ${m.balanceAfter} != ${run}`); });
      sumDebt=round2(sumDebt+expBalance); sumPaid=round2(sumPaid+expPaid);
      if(expBalance>0) debtors++;
    });
    if(round2(totals.totalDebt)!==sumDebt) problems.push(`إجمالي الديون ${totals.totalDebt} != ${sumDebt}`);
    if(round2(totals.totalPaid)!==sumPaid) problems.push(`إجمالي المسدد ${totals.totalPaid} != ${sumPaid}`);
    if(Number(totals.debtorsCount)!==debtors) problems.push(`عدد المدينين ${totals.debtorsCount} != ${debtors}`);
    if(Number(totals.customersCount)!==custSnap.size) problems.push(`عدد الزبائن ${totals.customersCount} != ${custSnap.size}`);
    return {ok:problems.length===0, problems,
      snapshot:{customers:custSnap.docs.map(d=>({name:d.data().name,summary:d.data().summary})),
        totals, movements:movs.map(m=>({id:m.id,kind:m.kind,totalDelta:m.totalDelta,paidDelta:m.paidDelta,balanceDelta:m.balanceDelta,balanceAfter:m.balanceAfter,customerId:m.customerId,paymentType:m.paymentType}))}};
  });
}
module.exports={verify};
