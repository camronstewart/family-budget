'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const Handlers = require('../apps-script/Handlers.js');
const { createMemoryStore } = require('./memory-store.js');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT || 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json'
};

function seed() {
  return createMemoryStore({
    targets: [
      { month: 'DEFAULT', category: 'Groceries', target_amount: 600, sort_order: 1, color: '#15803d' },
      { month: 'DEFAULT', category: 'Dining', target_amount: 200, sort_order: 2, color: '#b45309' },
      { month: 'DEFAULT', category: 'Gas & Auto', target_amount: 180, sort_order: 3, color: '#2563eb' },
      { month: 'DEFAULT', category: 'Bills & Home', target_amount: 1400, sort_order: 4, color: '#7c3aed' },
      { month: 'DEFAULT', category: 'Shopping & Family', target_amount: 250, sort_order: 5, color: '#db2777' },
      { month: 'DEFAULT', category: 'Fun & Trips', target_amount: 150, sort_order: 6, color: '#0891b2' },
      { month: 'DEFAULT', category: 'Giving & Misc', target_amount: 120, sort_order: 7, color: '#be123c' }
    ],
    transactions: [
      { tx_id: 'tx_nov_pay', date: '2026-11-01', month: '2026-11', description: 'Sample November paycheck', amount: 3100, category: 'Income', excluded: false },
      { tx_id: 'tx_nov_groc', date: '2026-11-08', month: '2026-11', description: 'Sample grocery store', amount: 54, category: 'Groceries', excluded: false },
      { tx_id: 'tx_dec_pay', date: '2026-12-01', month: '2026-12', description: 'Sample December paycheck', amount: 4200, category: 'Income', excluded: false },
      { tx_id: 'tx_dec_bonus', date: '2026-12-15', month: '2026-12', description: 'Sample excluded bonus', amount: 800, category: 'Income', excluded: true, exclude_reason: 'manual' },
      { tx_id: 'tx_dec_groc', date: '2026-12-04', month: '2026-12', description: 'Sample grocery store', amount: 86.42, category: 'Groceries', excluded: false },
      { tx_id: 'tx_dec_dine', date: '2026-12-06', month: '2026-12', description: 'Sample cafe', amount: 24.1, category: 'Dining', excluded: false }
    ],
    funds: [
      { id: 'fund_demo', name: 'Car repair', goal_amount: 1200, saved_amount: 400, monthly_target: 100, target_date: '2027-06', icon: 'car' }
    ]
  });
}

let store = seed();
let failNext = '';

function send(res, status, body, type) {
  res.writeHead(status, {
    'Content-Type': type || 'application/json',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*'
  });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');

  if (req.method === 'POST' && url.pathname === '/test/reset') {
    store = seed();
    failNext = '';
    send(res, 200, JSON.stringify({ ok: true }));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/test/fail-next') {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      failNext = (JSON.parse(raw || '{}').action) || 'budget.get';
      send(res, 200, JSON.stringify({ ok: true }));
    });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/test/snapshot') {
    send(res, 200, JSON.stringify(store.snapshot()));
    return;
  }

  if (req.method === 'POST' && (url.pathname === '/api' || url.pathname === '/exec')) {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      try {
        const body = JSON.parse(raw || '{}');
        if (body.action === 'auth.google') {
          send(res, 200, JSON.stringify({ ok: true, data: { session: 'test-session' } }));
          return;
        }
        if (body.session !== 'test-session' && body.action !== 'auth.google') {
          send(res, 200, JSON.stringify({ ok: false, error: { code: 'AUTH', message: 'Invalid or expired session' } }));
          return;
        }
        if (failNext && body.action === failNext) {
          failNext = '';
          send(res, 200, JSON.stringify({ ok: false, error: { code: 'ERROR', message: 'Synthetic failure' } }));
          return;
        }
        if (body.action === 'auth.logout') {
          send(res, 200, JSON.stringify({ ok: true, data: { logged_out: true } }));
          return;
        }
        const data = Handlers.dispatch(store, body.action, body);
        send(res, 200, JSON.stringify({ ok: true, data: data }));
      } catch (err) {
        send(res, 200, JSON.stringify({ ok: false, error: { code: err.budgetCode || 'ERROR', message: err.message } }));
      }
    });
    return;
  }

  let urlPath = decodeURIComponent(url.pathname);
  if (urlPath === '/') urlPath = '/index.html';
  if (urlPath === '/config.js') {
    send(res, 200, 'window.BUDGET_CONFIG = { OAUTH_CLIENT_ID: "test-client", WEB_APP_URL: "/api" };\n', 'text/javascript; charset=utf-8');
    return;
  }
  const file = path.join(ROOT, urlPath);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    send(res, 404, 'not found', 'text/plain');
    return;
  }
  send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] || 'application/octet-stream');
});

if (require.main === module) {
  server.listen(PORT, '127.0.0.1', () => {
    console.log('Family Budget test server on http://127.0.0.1:' + PORT);
  });
}

module.exports = { server, PORT };
