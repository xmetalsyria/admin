/* Reproduces the treasury balance discrepancy on the test account.
 *
 * Scenario (from Ibrahim's real case): products sold for 112,500 ل.س in total,
 * of which 35,000 ل.س deferred (دين). The treasury should show 77,500 ل.س.
 *
 * Run: node test/treasury-repro.js
 */
const { chromium } = require('playwright-core');
const { serve } = require('./serve');
const fs = require('fs');

const EMAIL = 'test@xmetal.com';
const PASSWORD = fs.readFileSync('/home/sandbox/.vault/x-metal-test-account-c04aa8/password', 'utf8').trim();
const RATE = 15000;
const TOTAL_SECONDARY = 112500;
const DEBT_SECONDARY = 35000;

(async () => {
  const server = await serve(8099);
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar', serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)); });
  page.on('dialog', d => d.accept());

  await page.goto('http://localhost:8099/index.html', { waitUntil: 'load' });
  await page.waitForTimeout(5000);

  // sign in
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

  // clean slate for the treasury scenario + a known currency setup
  const setup = await page.evaluate(async ({ rate }) => {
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
      if (data.type === 'invoice' || doc.id.indexOf('_detail_') === 0 || data.type === 'sale-counter') continue;
      await root.collection('sales').doc(doc.id).delete();
    }
    await root.collection('stats').doc('customerTotals').set({ totalDebt: 0, totalPaid: 0, debtorsCount: 0, customersCount: 0, updatedAt: Date.now() });
    // currency: dollar primary, ل.س secondary at a fixed rate, invoices shown in ل.س
    await root.collection('currencySettings').doc('settings').set({
      secondaryCurrencyEnabled: true,
      secondaryCurrencyName: 'ل.س',
      exchangeRate: rate,
      defaultPriceDisplayCurrency: 'secondary',
      secondarySalePriceEnabled: false,
      updatedAt: Date.now()
    }, { merge: true });
    // one cash drawer in ل.س
    const methods = await root.collection('paymentMethods').get();
    for (const doc of methods.docs) await root.collection('paymentMethods').doc(doc.id).delete();
    await root.collection('paymentMethods').doc('pm_cash_secondary').set({
      name: 'صندوق ل.س', type: 'cash', currency: 'secondary', createdAt: Date.now()
    });
    // a single product priced so one piece is exactly the invoice total
    const items = await root.collection('items').get();
    const first = items.docs[0];
    await root.collection('items').doc(first.id).set({
      name: 'بطارية 12V', quantity: 10, purchasePrice: 5, salePrice: 7.5, updatedAt: Date.now()
    }, { merge: true });
    return { productId: first.id, products: items.docs.map(d => d.id) };
  }, { rate: RATE });
  console.log('SETUP', JSON.stringify(setup));
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(6000);

  // add a customer through the app so its summary and totals are built by the app itself
  await page.evaluate(() => { if (window.XMetalCustomers) window.XMetalCustomers.open(); });
  await page.waitForTimeout(1500);
  await page.click('#xmAddCustomer');
  await page.waitForTimeout(600);
  await page.fill('#xmCustomerName', 'زبون الخزينة');
  await page.fill('#xmCustomerPhone', '0937000999');
  await page.click('#xmCustomerForm button[type="submit"]');
  await page.waitForTimeout(2500);
  await page.evaluate(() => { document.getElementById('customersModal').hidden = true; });
  await page.waitForTimeout(800);
  const customerId = await page.evaluate(() => (window.XMetalCustomers.customers()[0] || {}).id);

  // invoice sale: one piece of the product, partial payment, the rest is debt
  await page.click('#invoiceSaleButton');
  await page.waitForTimeout(1500);
  await page.click('#invoiceProductDropdownToggle');
  await page.waitForTimeout(800);
  await page.click('#invoiceProductChoices [data-invoice-add-product="' + setup.productId + '"]');
  await page.waitForTimeout(800);
  await page.click('#invoiceProductDropdownToggle');
  await page.waitForTimeout(500);
  const totalText = await page.evaluate(() => (document.getElementById('invoiceSaleTotalPrice') || {}).textContent);
  await page.click('[data-xm-pay-type="partial"][data-prefix="invoice"]');
  await page.waitForTimeout(700);
  await page.selectOption('#invoiceCustomerSelect', customerId);
  await page.waitForTimeout(700);
  const paid = TOTAL_SECONDARY - DEBT_SECONDARY;
  await page.fill('#invoicePartialAmount', String(paid));
  await page.waitForTimeout(500);
  const partialMethod = await page.$('#invoicePartialMethod');
  if (partialMethod) {
    const options = await page.evaluate(() => Array.from(document.querySelectorAll('#invoicePartialMethod option')).map(o => o.value));
    if (options.length) await page.selectOption('#invoicePartialMethod', options[0]);
  }
  await page.waitForTimeout(500);
  await page.click('#continueInvoiceSetup');
  await page.waitForTimeout(2000);
  await page.click('#saveInvoiceButton');
  await page.waitForTimeout(6000);

  const after = await page.evaluate(() => {
    const sales = (window.xmetalContext && window.xmetalContext.sales ? window.xmetalContext.sales() : [])
      .filter(s => s.type === 'invoice')
      .map(s => ({ id: s.saleId || s.id, total: s.totalAmount, currency: s.saleCurrency, paymentType: s.paymentType, paid: s.paidAmount, due: s.dueAmount, rate: s.exchangeRateAtSale }));
    return {
      saleTotalShown: document.getElementById('invoiceSaleTotalPrice') ? document.getElementById('invoiceSaleTotalPrice').textContent : null,
      sales,
      customers: window.XMetalCustomers.customers().map(c => ({ id: c.id, name: c.name, summary: c.summary })),
      treasury: window.XMetalTreasury ? window.XMetalTreasury.balances() : null,
      totals: window.XMetalCustomers.totals()
    };
  });
  console.log('AFTER SALE', JSON.stringify(after, null, 2));

  // open the treasury and read what it shows
  await page.evaluate(() => { if (window.XMetalTreasury) window.XMetalTreasury.open(); });
  await page.waitForTimeout(3000);
  const shown = await page.evaluate(() => ({
    totals: document.getElementById('xmTreasuryTotals') ? document.getElementById('xmTreasuryTotals').innerText : null,
    accounts: document.getElementById('xmTreasuryAccounts') ? document.getElementById('xmTreasuryAccounts').innerText : null,
    log: document.getElementById('xmTreasuryLog') ? document.getElementById('xmTreasuryLog').innerText : null
  }));
  console.log('TREASURY UI', JSON.stringify(shown, null, 2));
  console.log('EXPECTED secondary total:', TOTAL_SECONDARY - DEBT_SECONDARY);
  console.log('ERRORS', errors.slice(0, 5));
  await page.screenshot({ path: '/downloads/treasury-repro.png' });
  await browser.close();
  server.close();
})().catch(error => { console.error('REPRO FAILED', error); process.exit(1); });
