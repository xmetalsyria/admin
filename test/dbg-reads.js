const { chromium } = require('playwright-core');
const { serve } = require('./serve');
(async () => {
  const server = await serve(8099);
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox','--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar', serviceWorkers: 'block' });
  const page = await context.newPage();
  const logs = [];
  page.on('pageerror', e => logs.push('pageerror: ' + e.message));
  page.on('console', m => logs.push(m.type() + ': ' + m.text().slice(0, 300)));
  page.on('requestfailed', r => logs.push('reqfail: ' + r.url().slice(0,120) + ' ' + (r.failure()||{}).errorText));
  await page.goto('http://localhost:8099/index.html', { waitUntil: 'load' });
  await page.waitForTimeout(9000);
  const info = await page.evaluate(() => ({
    title: document.title,
    splashReady: document.getElementById('splashScreen').classList.contains('ready'),
    appShellHidden: document.getElementById('appShell').hidden,
    loginHidden: document.getElementById('loginScreen').hidden,
    bodyText: document.body.innerText.slice(0, 300),
    hasFirebase: !!window.firebase,
    projectId: window.firebaseProjectId,
    authUser: window.firebaseAuth && window.firebaseAuth.currentUser ? { uid: window.firebaseAuth.currentUser.uid, anon: window.firebaseAuth.currentUser.isAnonymous } : null,
    guestStore: !!window.XMetalGuestLocalStore,
    sync: window.XMetalLocalSync ? window.XMetalLocalSync.status() : null
  }));
  console.log(JSON.stringify({ info, logs: logs.slice(0, 30) }, null, 2));
  await browser.close(); server.close();
})();
