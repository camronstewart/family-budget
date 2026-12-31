const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { createSwCacheServer } = require('../sw-cache-server.js');

const ROOT = path.join(__dirname, '../..');
const PORT = 4174;
const BASE = 'http://127.0.0.1:' + PORT;

function readRoot(name) {
  return fs.readFileSync(path.join(ROOT, name), 'utf8');
}

function staleAppJs() {
  return readRoot('app.js')
    .replace("source.textContent = fund.account_name ? '' : ('This money comes from ' + monthLabel + '.');", "source.textContent = '';")
    .replace("preview.textContent = fund.account_name ? '' : ('Available now ' + formatMoney(available, true) + '. After this deposit ' + formatMoney(after, true) + '.');", "preview.textContent = '';");
}

function staleSwJs() {
  return `const CACHE_NAME = 'family-budget-shell-v7';
const SHELL_ASSETS = ['./', './index.html', './styles.css', './config.js', './pace.js', './app.js', './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png'];
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req).then((resp) => {
        if (resp && resp.ok) {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return resp;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
`;
}

let server;

test.beforeAll(async () => {
  server = createSwCacheServer({
    port: PORT,
    files: {
      stale: {
        '/app.js': staleAppJs(),
        '/sw.js': staleSwJs()
      }
    }
  });
  await server.listen();
});

test.afterAll(async () => {
  if (server) await server.close();
});

async function setGeneration(request, generation) {
  await request.post(BASE + '/test/generation', { data: { generation } });
}

async function openSignedIn(page) {
  await page.addInitScript(() => {
    localStorage.setItem('fb_session_v1', 'test-session');
  });
  await page.goto(BASE + '/');
  await expect(page.locator('#app-view')).toBeVisible();
  await expect(page.locator('#sum-planned')).not.toHaveText('$0.00');
}

async function shellSnapshot(page) {
  return page.evaluate(async () => {
    const keys = await caches.keys();
    const cache = keys.includes('family-budget-shell-v18') ? await caches.open('family-budget-shell-v18') : null;
    const html = cache ? await (await cache.match('./'))?.text() : '';
    const app = cache ? await (await cache.match('./app.js'))?.text() : '';
    return {
      keys,
      htmlHasDepositCopy: html.includes('fund-adjust-source'),
      appFillsDepositCopy: app.includes('This money comes from '),
      session: localStorage.getItem('fb_session_v1')
    };
  });
}

test('updating from a GitHub Pages HTTP cache loads matching HTML and app.js', async ({ page, request }) => {
  await request.post(BASE + '/test/reset');
  await setGeneration(request, 'stale');
  await openSignedIn(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.click('#tab-funds');
  await page.getByRole('button', { name: 'Deposit to Car repair' }).click();
  await expect(page.locator('#sheet-fund-adjust')).toBeVisible();
  await expect(page.locator('#fund-adjust-source')).toHaveText('');
  await page.click('[data-close="sheet-fund-adjust"]');

  await setGeneration(request, 'current');
  await expect.poll(async () => {
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    return page.evaluate(() => caches.keys());
  }, { timeout: 15000 }).toEqual(['family-budget-shell-v18']);

  await page.goto(BASE + '/');
  await expect(page.locator('#app-view')).toBeVisible();
  await expect(page.locator('#sum-planned')).not.toHaveText('$0.00');
  await page.click('#tab-funds');
  await page.getByRole('button', { name: 'Deposit to Car repair' }).click();
  await expect(page.locator('#fund-adjust-source')).toContainText('This money comes from Dec 2026');
  await expect(page.locator('#fund-adjust-preview')).toContainText('Available now $4,089.48');
  await expect(page.locator('#fund-adjust-preview')).toContainText('After this deposit');

  const snap = await shellSnapshot(page);
  expect(snap.keys).toEqual(['family-budget-shell-v18']);
  expect(snap.htmlHasDepositCopy).toBeTruthy();
  expect(snap.appFillsDepositCopy).toBeTruthy();
  expect(snap.session).toBe('test-session');
});

test('offline reload keeps the cached shell and session', async ({ page, request, context }) => {
  await request.post(BASE + '/test/reset');
  await setGeneration(request, 'current');
  await openSignedIn(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#app-view')).toBeVisible();
  await expect(page.locator('#month-label')).toHaveText('Dec 2026');
  await expect(page.locator('#sheet-fund-adjust')).toHaveCount(1);
  expect(await page.evaluate(() => localStorage.getItem('fb_session_v1'))).toBe('test-session');
  expect(await page.evaluate(() => caches.keys())).toEqual(['family-budget-shell-v18']);
  await context.setOffline(false);
});
