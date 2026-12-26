'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { loadBackend, defaultSeed } = require('../gas-harness.js');

function monthSummary(api, month) {
  return api.call('budget.get', { month }).data.summary;
}

function fundSaved(api, month) {
  return api.call('budget.get', { month }).data.sinking_funds.find((f) => f.id === 'fund_demo').saved_amount;
}

describe('sinking funds draw from the viewed month', () => {
  let api;
  beforeEach(() => { api = loadBackend(); });

  it('deposit reduces available to spend and left to assign and raises savings', () => {
    const before = monthSummary(api, '2026-12');
    const res = api.call('fund.adjust', { id: 'fund_demo', month: '2026-12', amount: 50, kind: 'deposit' });
    assert.equal(res.ok, true);
    const after = monthSummary(api, '2026-12');
    assert.equal(fundSaved(api, '2026-12'), 450);
    assert.equal(after.fund_savings, 50);
    assert.equal(after.assigned_to_savings, 50);
    assert.equal(after.left_to_spend, before.left_to_spend - 50);
    assert.equal(after.left_to_assign, before.left_to_assign - 50);
    assert.equal(monthSummary(api, '2026-11').left_to_spend, 3046);
    assert.equal(monthSummary(api, '2026-11').assigned_to_savings, 0);
    assert.equal(fundSaved(api, '2026-11'), 450);
  });

  it('blocks a deposit larger than available to spend', () => {
    const available = monthSummary(api, '2026-12').left_to_spend;
    const res = api.call('fund.adjust', {
      id: 'fund_demo',
      month: '2026-12',
      amount: available + 0.01,
      kind: 'deposit'
    });
    assert.equal(res.ok, false);
    assert.match(res.error.message, /available to spend/);
    assert.equal(fundSaved(api, '2026-12'), 400);
    assert.equal(monthSummary(api, '2026-12').assigned_to_savings, 0);
  });

  it('spend reduces only the fund balance', () => {
    api.call('fund.adjust', { id: 'fund_demo', month: '2026-12', amount: 50, kind: 'deposit' });
    const before = monthSummary(api, '2026-12');
    const res = api.call('fund.adjust', { id: 'fund_demo', month: '2026-12', amount: 20, kind: 'spend' });
    assert.equal(res.ok, true);
    const after = monthSummary(api, '2026-12');
    assert.equal(fundSaved(api, '2026-12'), 430);
    assert.equal(after.left_to_spend, before.left_to_spend);
    assert.equal(after.assigned_to_savings, before.assigned_to_savings);
  });

  it('return puts money back into the selected month', () => {
    api.call('fund.adjust', { id: 'fund_demo', month: '2026-12', amount: 50, kind: 'deposit' });
    const res = api.call('fund.adjust', { id: 'fund_demo', month: '2026-12', amount: 50, kind: 'return' });
    assert.equal(res.ok, true);
    const after = monthSummary(api, '2026-12');
    assert.equal(fundSaved(api, '2026-12'), 400);
    assert.equal(after.fund_savings, 0);
    assert.equal(after.left_to_spend, 4089.48);
    assert.equal(monthSummary(api, '2026-11').left_to_spend, 3046);
  });

  it('create, edit, and delete move money through the viewed month', () => {
    const created = api.call('fund.save', {
      month: '2026-12',
      name: 'Sample gifts',
      goal_amount: 200,
      saved_amount: 40,
      monthly_target: 20,
      icon: 'gift'
    });
    assert.equal(created.ok, true);
    assert.equal(monthSummary(api, '2026-12').fund_savings, 40);

    const id = created.data.fund.id;
    api.call('fund.save', {
      id,
      month: '2026-12',
      name: 'Sample gifts',
      goal_amount: 200,
      saved_amount: 55,
      monthly_target: 20,
      icon: 'gift'
    });
    assert.equal(monthSummary(api, '2026-12').fund_savings, 55);

    api.call('fund.delete', { id, month: '2026-12' });
    assert.equal(monthSummary(api, '2026-12').fund_savings, 0);
    assert.equal(monthSummary(api, '2026-12').left_to_spend, 4089.48);
    assert.equal(monthSummary(api, '2026-11').assigned_to_savings, 0);
  });

  it('sweep uses actual available money and deducts it', () => {
    const before = monthSummary(api, '2026-12');
    assert.equal(before.sweep_available, 4089.48);
    assert.ok(before.unspent_budget < before.left_to_spend);
    const tooMuch = api.call('surplus.sweep', {
      month: '2026-12',
      allocations: [{ fund_id: 'fund_demo', amount: before.sweep_available + 1 }]
    });
    assert.equal(tooMuch.ok, false);

    const swept = api.call('surplus.sweep', {
      month: '2026-12',
      allocations: [{ fund_id: 'fund_demo', amount: 100 }]
    });
    assert.equal(swept.ok, true);
    const after = monthSummary(api, '2026-12');
    assert.equal(after.left_to_spend, before.left_to_spend - 100);
    assert.equal(after.assigned_to_savings, 100);
    assert.equal(after.sweep_available, before.sweep_available - 100);
    assert.equal(fundSaved(api, '2026-12'), 500);
    assert.equal(monthSummary(api, '2026-11').assigned_to_savings, 0);
  });

  it('balance month savings does not erase fund deposits', () => {
    api.call('savings.save', { month: '2026-12', savings_amount: 200 });
    api.call('fund.adjust', { id: 'fund_demo', month: '2026-12', amount: 50, kind: 'deposit' });
    api.call('plan.save', {
      month: '2026-12',
      savings_amount: 200,
      allocations: [{ category: 'Groceries', target_amount: 600 }]
    });
    const after = monthSummary(api, '2026-12');
    assert.equal(after.plan_savings, 200);
    assert.equal(after.fund_savings, 50);
    assert.equal(after.assigned_to_savings, 250);
    assert.equal(after.left_to_spend, 4089.48 - 250);
  });

  it('stores fund move months as literal YYYY-MM text', () => {
    api.call('fund.adjust', { id: 'fund_demo', month: '2026-12', amount: 25, kind: 'deposit' });
    const sheet = api.ss.getSheetByName('FundMoves');
    assert.ok(sheet);
    assert.equal(sheet.data[1][1], '2026-12');
  });

  it('reads fund move months stored as dates', () => {
    const seed = defaultSeed();
    seed.FundMoves = [
      ['id', 'month', 'fund_id', 'amount', 'kind', 'created_at'],
      ['fm-date', new Date(Date.UTC(2026, 11, 1)), 'fund_demo', 30, 'deposit', '2026-12-02T00:00:00.000Z']
    ];
    api = loadBackend({ seed });
    const dec = monthSummary(api, '2026-12');
    assert.equal(dec.fund_savings, 30);
    assert.equal(dec.left_to_spend, 4059.48);
    assert.equal(monthSummary(api, '2026-11').fund_savings, 0);
  });

  it('keeps excluded savings transfers out of spending and savings', () => {
    api.call('tx.add', {
      amount: 75,
      category: 'Excluded',
      description: 'Sample savings transfer',
      date: '2026-12-18'
    });
    const added = api.call('budget.get', { month: '2026-12' }).data.transactions.find((t) => t.description === 'Sample savings transfer');
    api.call('tx.update', { tx_id: added.tx_id, excluded: true, exclude_reason: 'savings_investment' });
    const after = monthSummary(api, '2026-12');
    assert.equal(after.total_spent, 110.52);
    assert.equal(after.assigned_to_savings, 0);
    assert.equal(after.left_to_spend, 4089.48);
  });
});
