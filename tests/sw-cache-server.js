'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { loadBackend } = require('./gas-harness.js');

const ROOT = path.join(__dirname, '..');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json'
};

function createSwCacheServer(options) {
  const port = Number((options && options.port) || 4174);
  const state = {
    generation: 'current',
    files: Object.assign({}, (options && options.files) || {})
  };
  let api = loadBackend();

  function fileFor(urlPath) {
    if (state.files[state.generation] && state.files[state.generation][urlPath]) {
      return { body: Buffer.from(state.files[state.generation][urlPath]), ext: path.extname(urlPath) || '.html' };
    }
    let rel = urlPath === '/' ? '/index.html' : urlPath;
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return null;
    return { body: fs.readFileSync(file), ext: path.extname(file) };
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');

    if (req.method === 'POST' && url.pathname === '/test/reset') {
      api = loadBackend();
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/test/generation') {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        state.generation = (JSON.parse(raw || '{}').generation) || 'current';
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: true, generation: state.generation }));
      });
      return;
    }
    if (req.method === 'POST' && (url.pathname === '/api' || url.pathname === '/exec')) {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        try {
          const body = JSON.parse(raw || '{}');
          if (body.action === 'auth.google') {
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ ok: true, data: { session: api.token } }));
            return;
          }
          const out = api.context.doPost({ postData: { contents: JSON.stringify(body) } });
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(out.getContent());
        } catch (err) {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: false, error: { code: 'ERROR', message: err.message } }));
        }
      });
      return;
    }

    if (url.pathname === '/config.js') {
      const body = 'window.BUDGET_CONFIG = { OAUTH_CLIENT_ID: "test-client", WEB_APP_URL: "/api" };\n';
      res.writeHead(200, {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Cache-Control': 'max-age=600'
      });
      res.end(body);
      return;
    }

    const found = fileFor(decodeURIComponent(url.pathname));
    if (!found) {
      res.writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
      res.end('not found');
      return;
    }
    const etag = '"' + crypto.createHash('sha1').update(found.body).digest('hex') + '"';
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, { ETag: etag, 'Cache-Control': 'max-age=600' });
      res.end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[found.ext] || 'application/octet-stream',
      'Cache-Control': 'max-age=600',
      ETag: etag
    });
    res.end(found.body);
  });

  return {
    port,
    listen() {
      return new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
    },
    close() {
      return new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
    }
  };
}

module.exports = { createSwCacheServer };
