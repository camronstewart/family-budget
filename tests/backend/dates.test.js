'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadBackend, defaultSeed } = require('../gas-harness.js');

// Live Apps Script getValues() can return sheet dates as 00:00 UTC on the
// stored calendar day. Formatting that instant in America/Denver is the
// previous evening, which is the production month-shift bug.
const DEC_1_UTC = new Date(Date.UTC(2026, 11, 1));
const DEC_15_UTC = new Date(Date.UTC(2026, 11, 15));
const DEC_1_DENVER_MIDNIGHT = new Date('2026-12-01T07:00:00.000Z');
const DEC_1_SERIAL = 46357;

function groceries(api, month) {
  return api.call('budget.get', { month }).data.buckets.find((b) => b.category === 'Groceries');
}

describe('sheet calendar dates stay on the stored day in America/Denver', () => {
  it('formats a UTC-midnight sheet date as the previous evening in Denver', () => {
    const api = loadBackend();
    assert.equal(api.context.Utilities.formatDate(DEC_1_UTC, 'America/Denver', 'yyyy-MM-dd'), '2026-11-30');
    assert.equal(api.context.Utilities.formatDate(DEC_15_UTC, 'America/Denver', 'yyyy-MM'), '2026-12');
    assert.equal(api.context.formatSheetMonth_(DEC_1_UTC), '2026-12');
    assert.equal(api.context.formatSheetDate_(DEC_1_UTC), '2026-12-01');
    assert.equal(api.context.formatSheetDate_(DEC_15_UTC), '2026-12-15');
    assert.equal(api.context.formatSheetMonth_(DEC_1_SERIAL), '2026-12');
    assert.equal(api.context.formatSheetMonth_(DEC_1_DENVER_MIDNIGHT), '2026-12');
  });

  it('keeps December 1 target dates and serial 46357 in December', () => {
    const seed = defaultSeed();
    seed.Targets.push([DEC_1_UTC, 'Groceries', 425, 1, '#15803d', '', '2026-12-10T00:00:00.000Z']);
    seed.Targets.push([DEC_1_SERIAL, 'Dining', 175, 2, '#b45309', '', '2026-12-11T00:00:00.000Z']);
    seed.Targets.push([DEC_1_DENVER_MIDNIGHT, 'Gas & Auto', 90, 3, '#2563eb', '', '2026-12-12T00:00:00.000Z']);
    const api = loadBackend({ seed });

    assert.equal(groceries(api, '2026-12').target, 425);
    assert.equal(api.call('budget.get', { month: '2026-12' }).data.buckets.find((b) => b.category === 'Dining').target, 175);
    assert.equal(api.call('budget.get', { month: '2026-12' }).data.buckets.find((b) => b.category === 'Gas & Auto').target, 90);
    assert.equal(groceries(api, '2026-11').target, 600);
    assert.equal(api.call('budget.get', { month: '2026-11' }).data.buckets.find((b) => b.category === 'Dining').target, 200);
  });

  it('keeps first-of-month and mid-month transaction month dates in December', () => {
    const seed = defaultSeed();
    seed.Transactions.push([
      'tx_dec_first', DEC_1_UTC, DEC_1_UTC, 'Sample first-of-month market', 12, 'Groceries', 'manual', '', false, '',
      '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z'
    ]);
    seed.Transactions.push([
      'tx_dec_mid', DEC_15_UTC, DEC_15_UTC, 'Sample mid-month cafe', 8, 'Dining', 'manual', '', false, '',
      '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'
    ]);
    const api = loadBackend({ seed });

    const dec = api.call('budget.get', { month: '2026-12' }).data;
    const nov = api.call('budget.get', { month: '2026-11' }).data;
    const first = dec.transactions.find((t) => t.tx_id === 'tx_dec_first');
    const mid = dec.transactions.find((t) => t.tx_id === 'tx_dec_mid');

    assert.ok(first);
    assert.equal(first.date, '2026-12-01');
    assert.equal(first.month, '2026-12');
    assert.ok(mid);
    assert.equal(mid.date, '2026-12-15');
    assert.equal(mid.month, '2026-12');
    assert.equal(nov.transactions.some((t) => t.tx_id === 'tx_dec_first' || t.tx_id === 'tx_dec_mid'), false);
    assert.equal(dec.summary.total_spent, 130.52);
  });

  it('reads MonthIncome rows whose month cell is a December 1 date', () => {
    const seed = defaultSeed();
    seed.MonthIncome = [
      ['month', 'income_mode', 'custom_amount', 'savings_amount', 'updated_at'],
      [DEC_1_UTC, 'custom', 3900, 150, '2026-12-10T00:00:00.000Z']
    ];
    const api = loadBackend({ seed });
    const dec = api.call('budget.get', { month: '2026-12' }).data.summary;
    const nov = api.call('budget.get', { month: '2026-11' }).data.summary;
    assert.equal(dec.budgeted_income, 3900);
    assert.equal(dec.assigned_to_savings, 150);
    assert.equal(nov.budgeted_income, 3100);
    assert.equal(nov.assigned_to_savings, 0);
  });

  it('reads FundMoves months and sinking-fund target dates stored as dates or serials', () => {
    const seed = defaultSeed();
    seed.SinkingFunds = [
      ['id', 'name', 'goal_amount', 'saved_amount', 'monthly_target', 'target_date', 'icon', 'updated_at'],
      ['fund_demo', 'Car repair', 1200, 400, 100, DEC_1_UTC, 'car', '']
    ];
    seed.FundMoves = [
      ['id', 'month', 'fund_id', 'amount', 'kind', 'created_at'],
      ['fm-date', DEC_1_UTC, 'fund_demo', 30, 'deposit', '2026-12-02T00:00:00.000Z'],
      ['fm-serial', DEC_1_SERIAL, 'fund_demo', 20, 'deposit', '2026-12-03T00:00:00.000Z'],
      ['fm-mid', DEC_15_UTC, 'fund_demo', 10, 'deposit', '2026-12-16T00:00:00.000Z']
    ];
    const api = loadBackend({ seed });
    const dec = api.call('budget.get', { month: '2026-12' }).data;
    const nov = api.call('budget.get', { month: '2026-11' }).data;
    const fund = dec.sinking_funds.find((f) => f.id === 'fund_demo');

    assert.equal(fund.target_date, '2026-12-01');
    assert.equal(dec.summary.fund_savings, 60);
    assert.equal(dec.summary.left_to_spend, 4029.48);
    assert.equal(nov.summary.fund_savings, 0);
    assert.equal(nov.summary.left_to_spend, 3046);
  });
});
