'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const sw = fs.readFileSync(path.join(__dirname, '../../sw.js'), 'utf8');

describe('service worker shell cache', () => {
  it('precaches with reload so GitHub Pages HTTP cache cannot fill a new shell', () => {
    assert.match(sw, /cache:\s*'reload'/);
    assert.doesNotMatch(sw, /cache\.addAll/);
  });

  it('serves the versioned cache and does not rewrite it from later fetches', () => {
    assert.match(sw, /caches\.open\(CACHE_NAME\)/);
    assert.doesNotMatch(sw, /caches\.match\(req\)/);
    assert.doesNotMatch(sw, /\.put\(req/);
  });

  it('bumps the shell cache so stuck clients install a fresh set', () => {
    assert.match(sw, /family-budget-shell-v13/);
    assert.match(sw, /budget-view\.js/);
  });
});
