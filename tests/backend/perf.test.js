'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadBackend, savingsSeed } = require('../gas-harness.js');

function instrument(ss) {
  const stats = { getValues: 0, bySheet: {} };
  const origGet = ss.getSheetByName.bind(ss);
  ss.getSheetByName = function(name) {
    const sheet = origGet(name);
    if (!sheet || sheet.__instrumented) return sheet;
    sheet.__instrumented = true;
    const origGetRange = sheet.getRange.bind(sheet);
    sheet.getRange = function() {
      const range = origGetRange.apply(sheet, arguments);
      const origValues = range.getValues.bind(range);
      range.getValues = function() {
        stats.getValues += 1;
        stats.bySheet[name] = (stats.bySheet[name] || 0) + 1;
        return origValues();
      };
      return range;
    };
    return sheet;
  };
  return stats;
}

function largeSeed() {
  const seed = savingsSeed();
  seed.Transactions = [seed.Transactions[0]];
  const cats = ['Groceries', 'Dining', 'Gas & Auto', 'Bills & Home', 'Shopping & Family', 'Medical', 'Utilities'];
  for (let i = 0; i < 207; i++) {
    const month = i < 90 ? '2026-11' : '2026-12';
    const day = String((i % 27) + 1).padStart(2, '0');
    seed.Transactions.push([
      'tx_syn_' + i,
      month + '-' + day,
      month,
      'Sample merchant ' + i,
      12.5,
      cats[i % cats.length],
      'fold_csv',
      month + '-' + day + '|sample merchant ' + i + '|-1250|1',
      false,
      '',
      month + '-' + day + 'T12:00:00.000Z',
      month + '-' + day + 'T12:00:00.000Z'
    ]);
  }
  seed.FundTxLinks = [
    ['tx_id', 'fund_id', 'role', 'pair_tx_id', 'move_id', 'applied', 'previous_category', 'previous_excluded', 'previous_reason', 'updated_at'],
    ['tx_syn_200', 'fund_trips', 'primary', '', '', true, 'Shopping & Family', false, '', '2026-12-20T00:00:00.000Z']
  ];
  seed.Settings.push(['category_rules_json', JSON.stringify([{ pattern: 'SAMPLE CAFE', category: 'Dining', learned: true }]), '']);
  return seed;
}

describe('budget load and save sheet reads', () => {
  it('reads each needed tab about once for a 207-row month load', () => {
    const api = loadBackend({ seed: largeSeed() });
    const stats = instrument(api.ss);
    const got = api.call('budget.get', { month: '2026-12' });
    assert.equal(got.ok, true);
    assert.ok(got.data.transactions.length > 100);
    assert.equal(stats.bySheet.Settings, 1);
    assert.ok(stats.bySheet.Transactions <= 3);
    assert.ok(stats.getValues <= 16, 'budget.get used ' + stats.getValues + ' sheet reads');
  });

  it('returns the updated month from a typical save without a second client fetch', () => {
    const api = loadBackend({ seed: largeSeed() });
    const saved = api.call('target.save', {
      category: 'Groceries',
      target_amount: 610,
      scope: 'month',
      month: '2026-12'
    });
    assert.equal(saved.ok, true);
    assert.equal(saved.data.budget.buckets.find((b) => b.category === 'Groceries').target, 610);
    assert.equal(saved.data.budget.summary.budgeted_income, api.call('budget.get', { month: '2026-12' }).data.summary.budgeted_income);
  });

  it('writes Balance month targets in one Targets read', () => {
    const api = loadBackend({ seed: largeSeed() });
    const stats = instrument(api.ss);
    const saved = api.call('plan.save', {
      month: '2026-12',
      allocations: [
        { category: 'Groceries', target_amount: 600 },
        { category: 'Dining', target_amount: 200 }
      ],
      savings_amount: 100
    });
    assert.equal(saved.ok, true);
    assert.equal(saved.data.summary.plan_savings, 100);
    assert.ok((stats.bySheet.Targets || 0) <= 3, 'plan.save reread Targets ' + stats.bySheet.Targets + ' times');
  });
});
