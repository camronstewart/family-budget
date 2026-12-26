'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { loadBackend, defaultSeed } = require('../gas-harness.js');

function groceries(api, month) {
  return api.call('budget.get', { month }).data.buckets.find((b) => b.category === 'Groceries');
}

function targetRows(api) {
  return api.ss.getSheetByName('Targets').data.slice(1).filter((row) => row[1] === 'Groceries');
}

function monthSpecificGroceryRows(api) {
  return targetRows(api).filter((row) => row[0] !== 'DEFAULT');
}

describe('category target month persistence', () => {
  let api;
  beforeEach(() => { api = loadBackend(); });

  it('converts unformatted YYYY-MM writes into dates the way Google Sheets does', () => {
    const sheet = api.ss.getSheetByName('Targets');
    sheet.appendRow(['2026-12', 'Groceries', 450, 1, '#15803d', '', '2026-12-26T00:00:00.000Z']);
    const stored = sheet.data[sheet.data.length - 1][0];
    assert.equal(stored instanceof Date, true);
    assert.equal(stored.toISOString().slice(0, 10), '2026-12-01');
  });

  it('keeps this-month target saves as text and reloads the new amount', () => {
    const saved = api.call('target.save', {
      category: 'Groceries',
      target_amount: 450,
      scope: 'month',
      month: '2026-12'
    });
    assert.equal(saved.ok, true);
    const rows = monthSpecificGroceryRows(api);
    assert.equal(rows.length, 1);
    assert.equal(rows[0][0], '2026-12');
    assert.equal(groceries(api, '2026-12').target, 450);
    assert.equal(groceries(api, '2026-12').has_month_override, true);
    assert.equal(groceries(api, '2026-11').target, 600);
  });

  it('reads existing month-specific rows stored as dates or serials', () => {
    const seed = defaultSeed();
    seed.Targets.push([new Date(Date.UTC(2026, 11, 1)), 'Groceries', 425, 1, '#15803d', '', '2026-12-10T00:00:00.000Z']);
    seed.Targets.push([46357, 'Dining', 175, 2, '#b45309', '', '2026-12-11T00:00:00.000Z']);
    api = loadBackend({ seed });

    const dec = api.call('budget.get', { month: '2026-12' }).data;
    assert.equal(dec.buckets.find((b) => b.category === 'Groceries').target, 425);
    assert.equal(dec.buckets.find((b) => b.category === 'Dining').target, 175);
    assert.equal(api.call('budget.get', { month: '2026-11' }).data.buckets.find((b) => b.category === 'Groceries').target, 600);
  });

  it('lets the latest duplicate month row win and does not add another duplicate', () => {
    const seed = defaultSeed();
    seed.Targets.push([new Date(Date.UTC(2026, 11, 1)), 'Groceries', 410, 1, '#15803d', '', '2026-12-01T00:00:00.000Z']);
    seed.Targets.push([46357, 'Groceries', 480, 1, '#15803d', '', '2026-12-20T00:00:00.000Z']);
    api = loadBackend({ seed });

    assert.equal(groceries(api, '2026-12').target, 480);

    api.call('target.save', {
      category: 'Groceries',
      target_amount: 455,
      scope: 'month',
      month: '2026-12'
    });
    api.call('target.save', {
      category: 'Groceries',
      target_amount: 460,
      scope: 'month',
      month: '2026-12'
    });

    assert.equal(monthSpecificGroceryRows(api).length, 2);
    assert.equal(groceries(api, '2026-12').target, 460);
    assert.equal(groceries(api, '2026-11').target, 600);
  });

  it('saves all future months on DEFAULT without changing another month override', () => {
    api.call('target.save', {
      category: 'Groceries',
      target_amount: 450,
      scope: 'month',
      month: '2026-12'
    });
    api.call('target.save', {
      category: 'Groceries',
      target_amount: 700,
      scope: 'default'
    });

    const defaults = targetRows(api).filter((row) => row[0] === 'DEFAULT');
    assert.equal(defaults[0][2], 700);
    assert.equal(groceries(api, '2026-12').target, 450);
    assert.equal(groceries(api, '2026-11').target, 700);
  });

  it('persists Balance month category amounts for one month only', () => {
    api.call('plan.save', {
      month: '2026-12',
      savings_amount: 100,
      allocations: [
        { category: 'Groceries', target_amount: 450 },
        { category: 'Dining', target_amount: 180 }
      ]
    });
    api.call('plan.save', {
      month: '2026-12',
      allocations: [{ category: 'Groceries', target_amount: 470 }]
    });

    const groceryRows = monthSpecificGroceryRows(api);
    assert.equal(groceryRows.length, 1);
    assert.equal(groceryRows[0][0], '2026-12');
    assert.equal(groceries(api, '2026-12').target, 470);
    assert.equal(api.call('budget.get', { month: '2026-12' }).data.buckets.find((b) => b.category === 'Dining').target, 180);
    assert.equal(groceries(api, '2026-11').target, 600);
    assert.equal(api.call('budget.get', { month: '2026-11' }).data.buckets.find((b) => b.category === 'Dining').target, 200);
  });
});
