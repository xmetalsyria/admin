/* Verifies the treasury fix on the test account with Ibrahim's exact record shape:
 * sales totalling 112,500 ل.س at rate 14,500, of which 35,000 ل.س is debt, and the
 * 17,500 ل.س cash sale that has no customer (the one that used to land as 1.21).
 * Expected balance: 77,500 ل.س, and a ledger whose effects add up to it.
 *
 * Run: node test/treasury-verify.js
 */
const { chromium } = require('playwright-core');
const { serve } = require('./serve');
const fs = require('fs');

const EMAIL = 'test@xmetal.com';
const PASSWORD = fs.readFileSync('/home/sandbox/.vault/x-metal-test-account-c04aa8/password', 'utf8').trim();
const RATE = 14500;

(async () => {
  const server = await serve(8099);
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar', serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)); });
  page.on('dialog', d => d.accept());

  await page.goto('http://localhost:8099/index.html', { waitUntil: 'load' });
  await page.waitForTimeout(5000);
  await page.click('#toolbarMenuButton');
  await page.waitForTimeout(500);
  const account = await page.$('#accountLogoutButton');
  if (account) { await account.click(); await page.waitForTimeout(1200); }
  const email = await page.$('#email');
  if (email && await email.isVisible()) {
    await page.fill('#email', EMAIL);
    await page.fill('#password', PASSWORD);
    await page.click('#loginForm button[type="submit"]');
  }
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(500);
    const st = await page.evaluate(() => (window.XMetalLocalSync ? window.XMetalLocalSync.status().state : ''));
    if (st === 'synced') break;
  }
  await page.waitForTimeout(3000);

  const built = await page.evaluate(async ({ rate }) => {
    const db = window.getFirebaseDb();
    const uid = window.firebaseAuth.currentUser.uid;
    const root = db.collection('users').doc(uid);
    for (const name of ['customers', 'customerMovements']) {
      const snap = await root.collection(name).get();
      for (const doc of snap.docs) await root.collection(name).doc(doc.id).delete();
    }
    const sales = await root.collection('sales').get();
    for (const doc of sales.docs) {
      const data = doc.data() || {};
      if (data.type === 'invoice' || data.type === 'sale-counter' || doc.id.indexOf('_detail_') === 0 || doc.id.indexOf('_meta_') === 0) continue;
      await root.collection('sales').doc(doc.id).delete();
    }
    await root.collection('currencySettings').doc('settings').set({
      secondaryCurrencyEnabled: true, secondaryCurrencyName: 'ل.س', exchangeRate: rate,
      defaultPriceDisplayCurrency: 'secondary', defaultInputCurrency: 'secondary',
      defaultSaleCurrency: 'secondary', defaultPurchaseCurrency: 'secondary',
      secondSalePriceEnabled: false, updatedAt: Date.now()
    }, { merge: true });
    const methods = await root.collection('paymentMethods').get();
    for (const doc of methods.docs) await root.collection('paymentMethods').doc(doc.id).delete();
    const methodId = 'pm_cash_secondary';
    await root.collection('paymentMethods').doc(methodId).set({ name: 'كاش', type: 'cash', currency: 'secondary', createdAt: Date.now() });

    const now = Date.now();
    const customerId = 'cust_treasury_check';
    const salesToWrite = [
      { id: 'sale_check_cash_customer', item: 'عظمة كربريتر جلد', secondary: 60000, type: 'cash', customer: customerId, paid: 60000 },
      { id: 'sale_check_debt_a', item: 'زحاطات', secondary: 30000, type: 'debt', customer: customerId, paid: 0 },
      { id: 'sale_check_debt_b', item: 'طابة صفرا', secondary: 5000, type: 'debt', customer: customerId, paid: 0 },
      { id: 'sale_check_cash_no_customer', item: 'اكس جالينك نص', secondary: 17500, type: 'cash', customer: '', paid: 17500 }
    ];
    let totalPurchases = 0;
    let totalPaid = 0;
    let balance = 0;
    for (let index = 0; index < salesToWrite.length; index += 1) {
      const row = salesToWrite[index];
      const totalPrimary = Math.round((row.secondary / rate) * 1e10) / 1e10;
      const timestamp = now + index * 1000;
      const doc = {
        saleId: row.id, type: 'quick', itemId: 'item_' + index, itemName: row.item,
        quantity: 1, unitPrice: totalPrimary, totalAmount: totalPrimary,
        saleCurrency: 'secondary', exchangeRateAtSale: rate, secondaryCurrencyEnabledAtSale: true,
        secondaryCurrencyNameAtSale: 'ل.س', paymentType: row.type,
        paidAmount: row.paid, dueAmount: Math.round(row.secondary - row.paid),
        timestamp: timestamp, status: 'completed'
      };
      if (row.customer) doc.customerId = row.customer;
      if (row.type === 'cash') { doc.paymentMethodId = methodId; doc.paymentMethodName = 'كاش'; }
      await root.collection('sales').doc(row.id).set(doc);
      if (row.customer) {
        await root.collection('customerMovements').doc(row.id).set({
          customerId: row.customer, kind: 'sale', saleId: row.id, saleType: 'quick',
          items: [{ name: row.item, quantity: 1, unitPrice: totalPrimary, lineTotal: row.secondary }],
          totalDelta: row.secondary, paidDelta: row.paid,
          balanceDelta: Math.round(row.secondary - row.paid),
          paymentType: row.type, methodId: row.type === 'cash' ? methodId : '',
          methodName: row.type === 'cash' ? 'كاش' : '', currency: 'secondary', saleCurrency: 'secondary',
          saleExchangeRate: rate, timestamp: timestamp, seq: index + 1
        });
        totalPurchases += row.secondary;
        totalPaid += row.paid;
        balance += Math.round(row.secondary - row.paid);
      }
    }
    await root.collection('customers').doc(customerId).set({
      name: 'زبون الخزينة', phone: '0937000999', createdAt: now, updatedAt: now,
      summary: {
        totalPurchases: totalPurchases, totalPaid: totalPaid, balance: balance,
        movementsCount: 3, nextSeq: 4, lastMovementAt: now, oldestDebtAt: now,
        byCurrency: {
          primary: { purchases: 0, paid: 0, balance: 0 },
          secondary: { purchases: totalPurchases, paid: totalPaid, balance: balance }
        }
      }
    });
    await root.collection('stats').doc('customerTotals').set({
      totalDebt: 0, totalPaid: 0, debtorsCount: 1, customersCount: 1, updatedAt: now,
      debt: { primary: 0, secondary: balance }, paid: { primary: 0, secondary: totalPaid }
    }, { merge: true });
    return { customerId, sales: salesToWrite.map(s => s.id) };
  }, { rate: RATE });
  console.log('BUILT', JSON.stringify(built));

  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(8000);
  await page.evaluate(() => { if (window.XMetalCustomers) window.XMetalCustomers.refresh(); });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { if (window.XMetalTreasury) window.XMetalTreasury.open(); });
  await page.waitForTimeout(6000);

  const result = await page.evaluate(() => ({
    totals: document.getElementById('xmTreasuryTotals') ? document.getElementById('xmTreasuryTotals').innerText : null,
    accounts: document.getElementById('xmTreasuryAccounts') ? document.getElementById('xmTreasuryAccounts').innerText : null,
    log: document.getElementById('xmTreasuryLog') ? document.getElementById('xmTreasuryLog').innerText : null,
    foot: document.getElementById('xmTreasuryLogFoot') ? document.getElementById('xmTreasuryLogFoot').innerText : null,
    buckets: window.XMetalTreasury.balances()
  }));
  console.log('RESULT', JSON.stringify(result, null, 2));
  console.log('EXPECTED secondary:', 77500);
  console.log('ERRORS', errors.slice(0, 5));
  await page.screenshot({ path: '/downloads/treasury-verify.png' });
  await browser.close();
  server.close();
})().catch(error => { console.error('VERIFY FAILED', error); process.exit(1); });
