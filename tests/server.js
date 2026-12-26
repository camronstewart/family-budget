'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadBackend, savingsSeed, releaseSeed } = require('./gas-harness.js');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT || 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.gs': 'text/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json'
};

let api = loadBackend();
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
    api = loadBackend();
    failNext = '';
    send(res, 200, JSON.stringify({ ok: true }));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/test/seed-savings') {
    api = loadBackend({ seed: savingsSeed() });
    failNext = '';
    send(res, 200, JSON.stringify({ ok: true }));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/test/seed-release') {
    api = loadBackend({ seed: releaseSeed() });
    failNext = '';
    send(res, 200, JSON.stringify({ ok: true }));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/test/interrupt-apply-targets') {
    api = loadBackend({ seed: releaseSeed() });
    failNext = '';
    const sheet = api.ss.getSheetByName('Targets');
    const originalGetRange = sheet.getRange.bind(sheet);
    let writes = 0;
    sheet.getRange = function() {
      const range = originalGetRange.apply(sheet, arguments);
      const setValues = range.setValues.bind(range);
      range.setValues = function(values) {
        writes += 1;
        if (writes === 2) throw new Error('Synthetic target write failure');
        return setValues(values);
      };
      return range;
    };
    const preview = api.call('moves.preview', { month: '2026-12' });
    const first = api.call('moves.apply', {
      month: '2026-12',
      tx_ids: preview.data.selected_ids,
      move_targets: true,
      request_id: 'req-interrupt-targets'
    });
    sheet.getRange = originalGetRange;
    send(res, 200, JSON.stringify({ ok: first.ok === false, pending: api.call('budget.get', { month: '2026-12' }).data.pending_move }));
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

  if (req.method === 'POST' && (url.pathname === '/api' || url.pathname === '/exec')) {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      try {
        const body = JSON.parse(raw || '{}');
        if (failNext && body.action === failNext) {
          failNext = '';
          send(res, 200, JSON.stringify({ ok: false, error: { code: 'ERROR', message: 'Synthetic failure' } }));
          return;
        }
        if (body.action === 'auth.google') {
          send(res, 200, JSON.stringify({ ok: true, data: { session: api.token } }));
          return;
        }
        const out = api.context.doPost({ postData: { contents: JSON.stringify(body) } });
        send(res, 200, out.getContent());
      } catch (err) {
        send(res, 200, JSON.stringify({ ok: false, error: { code: 'ERROR', message: err.message } }));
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
