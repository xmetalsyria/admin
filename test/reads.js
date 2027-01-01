/* Measures Firestore reads for the same navigation sequence, before and after a fix.
 * Run: node test/reads.js [label]
 * Prints one JSON blob: per-step billed reads, per-collection breakdown, render churn.
 */
const { chromium } = require('playwright-core');
const { serve } = require('./serve');
const fs = require('fs');

const EMAIL = 'test@xmetal.com';
const PASSWORD = fs.readFileSync('/home/sandbox/.vault/x-metal-test-account-c04aa8/password', 'utf8').trim();
const LABEL = process.argv[2] || 'run';

const METER = `(() => {
  const state = { reads: 0, docs: 0, cacheServed: 0, calls: [] };
  window.__xmReads = state;
  function pathOf(ref) {
    try { if (ref && typeof ref.path === 'string' && ref.path) return ref.path; } catch (e) {}
    try {
      const d = ref && ref._delegate;
      if (d && d._query && d._query.path) return d._query.path.canonicalString();
      if (d && d.path) return d.path.canonicalString();
    } catch (e) {}
    return 'unknown';
  }
  function label(path, isDoc) {
    const parts = String(path).split('/');
    if (parts.length >= 3 && parts[0] === 'users') {
      let rest = parts.slice(2);
      if (isDoc) rest = rest.slice(0, rest.length - 1);
      return rest.join('/');
    }
    return path;
  }
  function record(kind, ref, snap, opts, isDoc) {
    const docs = snap && snap.docs ? snap.docs.length : 1;
    const fromCache = !!(snap && snap.metadata && snap.metadata.fromCache);
    const source = (opts && opts.source) || (fromCache ? 'cache' : 'server');
    const billed = source !== 'cache' && !fromCache;
    const entry = { kind, path: label(pathOf(ref), isDoc), docs, source, billed };
    state.calls.push(entry);
    if (billed) { state.reads += 1; state.docs += docs; } else { state.cacheServed += 1; }
  }
  function patch() {
    const f = window.firebase && window.firebase.firestore;
    if (!f || !f.Query || !f.Query.prototype) return false;
    if (f.Query.prototype.__xmMeter) return true;
    const qp = f.Query.prototype, dp = f.DocumentReference.prototype;
    const qget = qp.get;
    qp.get = function () {
      const self = this, args = [].slice.call(arguments);
      const opts = args[0] && typeof args[0] === 'object' ? args[0] : null;
      return qget.apply(self, args).then(s => { record('query', self, s, opts, false); return s; });
    };
    const dget = dp.get;
    dp.get = function () {
      const self = this, args = [].slice.call(arguments);
      const opts = args[0] && typeof args[0] === 'object' ? args[0] : null;
      return dget.apply(self, args).then(s => { record('document', self, s, opts, true); return s; });
    };
    const qsnap = qp.onSnapshot;
    qp.onSnapshot = function () {
      const self = this, args = [].slice.call(arguments), cb = args[0];
      let first = true;
      if (typeof cb === 'function') {
        args[0] = function (s) { if (first) { first = false; record('listener', self, s, null, false); } return cb.apply(this, arguments); };
      }
      return qsnap.apply(self, args);
    };
    const dsnap = dp.onSnapshot;
    dp.onSnapshot = function () {
      const self = this, args = [].slice.call(arguments), cb = args[0];
      let first = true;
      if (typeof cb === 'function') {
        args[0] = function (s) { if (first) { first = false; record('document-listener', self, s, null, true); } return cb.apply(this, arguments); };
      }
      return dsnap.apply(self, args);
    };
    qp.__xmMeter = true;
    return true;
  }
  let tries = 0;
  (function install() { if (patch() || tries++ > 400) return; setTimeout(install, 50); })();
  window.__xmSummary = function () {
    const byCollection = {};
    state.calls.forEach(c => {
      byCollection[c.path] = byCollection[c.path] || { calls: 0, docs: 0, billed: 0 };
      byCollection[c.path].calls++; byCollection[c.path].docs += c.docs; if (c.billed) byCollection[c.path].billed++;
    });
    return { billedReads: state.reads, billedDocs: state.docs, cacheServed: state.cacheServed, byCollection };
  };
  window.__xmReset = function () { state.reads = 0; state.docs = 0; state.cacheServed = 0; state.calls = []; };
})();`;


const TIMING = `(() => {
  window.__xmTiming = { start: Math.round(performance.now()), shellVisibleAt: null, firstCardAt: null, splashGoneAt: null, blankShellFrames: 0 };
  (function poll() {
    const shell = document.getElementById('appShell');
    const splash = document.getElementById('splashScreen');
    const t = window.__xmTiming;
    if (shell && !shell.hidden && t.shellVisibleAt === null) t.shellVisibleAt = Math.round(performance.now());
    if (shell && !shell.hidden && !document.querySelector('.product-card') && t.firstCardAt === null) t.blankShellFrames++;
    if (document.querySelector('.product-card') && t.firstCardAt === null) t.firstCardAt = Math.round(performance.now());
    if (splash && splash.classList.contains('ready') && t.splashGoneAt === null) t.splashGoneAt = Math.round(performance.now());
    if (performance.now() < 20000) setTimeout(poll, 50);
  })();
})();`;

const CHURN = `(() => {
  window.__xmChurn = { mutations: 0, removed: 0, added: 0, emptyFrames: 0, longTasks: [] };
  const grid = document.getElementById('productsGrid');
  if (!grid) return;
  const mo = new MutationObserver(list => {
    window.__xmChurn.mutations += list.length;
    list.forEach(m => { if (m.type === 'childList') { window.__xmChurn.removed += m.removedNodes.length; window.__xmChurn.added += m.addedNodes.length; } });
    if (!grid.querySelector('.product-card')) window.__xmChurn.emptyFrames++;
  });
  mo.observe(grid, { childList: true, subtree: true });
  try { new PerformanceObserver(l => l.getEntries().forEach(e => window.__xmChurn.longTasks.push(Math.round(e.duration)))).observe({ entryTypes: ['longtask'] }); } catch (e) {}
})();`;

(async () => {
  const server = await serve(8099);
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: 'ar',
    serviceWorkers: 'block'
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)); });
  await page.addInitScript(METER);
  await page.addInitScript(TIMING);

  const report = { label: LABEL, steps: [], errors };

  await page.goto('http://localhost:8099/index.html', { waitUntil: 'load' });
  await page.waitForTimeout(5000);

  // ---- sign in (one-time first sync on this device)
  await page.click('#toolbarMenuButton');
  await page.waitForTimeout(500);
  const accountButton = await page.$('#accountLogoutButton');
  if (accountButton) { await accountButton.click(); await page.waitForTimeout(1200); }
  const emailBox = await page.$('#email');
  if (emailBox && await emailBox.isVisible()) {
    await page.fill('#email', EMAIL);
    await page.fill('#password', PASSWORD);
    await page.click('#loginForm button[type="submit"]');
  }
  let synced = false;
  for (let i = 0; i < 60; i++) {
    await page.waitForTimeout(500);
    const state = await page.evaluate(() => (window.XMetalLocalSync ? window.XMetalLocalSync.status().state : ''));
    if (state === 'synced') { synced = true; break; }
  }
  await page.waitForTimeout(4000);
  const signIn = await page.evaluate(() => window.__xmSummary());
  report.steps.push({ step: 'sign-in (first sync)', synced, ...signIn });
  report.productCount = await page.evaluate(() => document.querySelectorAll('.product-card').length);

  const step = async (name, fn) => {
    await page.evaluate(() => window.__xmReset());
    await fn();
    await page.waitForTimeout(3000);
    const summary = await page.evaluate(() => window.__xmSummary());
    report.steps.push({ step: name, ...summary });
  };

  await page.evaluate(CHURN);

  const resume = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const openRecords = async (tab) => {
    await page.evaluate(() => { document.getElementById('recordsButton').click(); });
    await page.waitForTimeout(2500);
    if (tab) {
      await page.evaluate(t => {
        const el = document.querySelector('[data-records-tab="' + t + '"]');
        if (el) el.click();
      }, tab);
      await page.waitForTimeout(2500);
    }
    await page.evaluate(() => {
      document.querySelectorAll('[data-close-modal]').forEach(b => { if (b.dataset.closeModal === 'historyModal') b.click(); });
    });
    await page.waitForTimeout(800);
  };
  const openCustomers = async () => {
    await page.evaluate(() => { if (window.XMetalCustomers) window.XMetalCustomers.open(); });
    await page.waitForTimeout(2500);
    await page.evaluate(() => {
      const modal = document.getElementById('customersModal');
      if (modal) modal.hidden = true;
    });
    await page.waitForTimeout(800);
  };

  await step('resume (app foreground)', resume);
  await step('open records: sales', () => openRecords(null));
  await step('open records: operations log', () => openRecords('operations'));
  await step('open customers (1)', openCustomers);
  await step('open customers (2)', openCustomers);
  await step('resume again', resume);

  // ---- cold start with the account already signed in (what "opening the app" costs)
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(10000);
  const cold = await page.evaluate(() => ({ summary: window.__xmSummary(), timing: window.__xmTiming }));
  report.steps.push({ step: 'cold start (signed in, app reopened)', ...cold.summary, timing: cold.timing });

  report.churn = await page.evaluate(() => window.__xmChurn);
  report.syncState = await page.evaluate(() => (window.XMetalLocalSync ? window.XMetalLocalSync.status() : null));

  // screenshot of the products page at phone width
  await page.screenshot({ path: '/downloads/xm-' + LABEL + '-products.png' });

  await browser.close();
  server.close();
  console.log(JSON.stringify(report, null, 2));
})().catch(error => {
  console.error('MEASURE FAILED', error);
  process.exit(1);
});
