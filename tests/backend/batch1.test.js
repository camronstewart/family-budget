'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { loadBackend, defaultSeed, savingsSeed, releaseSeed } = require('../gas-harness.js');

function monthSummary(api, month) {
  return api.call('budget.get', { month }).data.summary;
}

function budget(api, month) {
  return api.call('budget.get', { month: month || '2026-12' }).data;
}

function fund(api, id) {
  return budget(api).sinking_funds.find((f) => f.id === id);
}

function account(api, id) {
  return budget(api).savings_accounts.find((a) => a.account_id === id);
}

function categorySpent(api, category) {
  const bucket = budget(api).buckets.find((b) => b.category === category);
  return bucket ? bucket.spent : 0;
}

describe('batch 1 refund splits, pending returns, sweeps, deletes, savings, and edits', () => {
  it('splitting a refund keeps both parts as refunds and preserves the negative spend impact', () => {
    const api = loadBackend({ seed: releaseSeed() });
    const marked = api.call('tx.refund', { tx_id: 'tx_dec_refund_old', category: 'Clothing', mark_refund: true });
    assert.equal(marked.ok, true);
    const before = monthSummary(api, '2026-12');
    const clothingBefore = categorySpent(api, 'Clothing');
    const shoppingBefore = categorySpent(api, 'Shopping & Family');

    const split = api.call('tx.split', {
      id: 'tx_dec_refund_old',
      part1_amount: 8,
      part1_category: 'Clothing',
      part2_category: 'Shopping & Family'
    });
    assert.equal(split.ok, true);
    assert.equal(split.data.part1.type, 'refund');
    assert.equal(split.data.part2.type, 'refund');
    assert.equal(split.data.part1.amount, 8);
    assert.equal(split.data.part2.amount, 12);
    assert.equal(split.data.part1.amount + split.data.part2.amount, 20);

    const after = budget(api);
    const parts = after.transactions.filter((t) => t.description === 'Sample shoe store refund');
    assert.equal(parts.length, 2);
    parts.forEach((tx) => {
      assert.equal(tx.type, 'refund');
      assert.equal(tx.excluded, false);
      assert.equal(tx.exclude_reason, 'refund');
      assert.ok(tx.amount > 0);
    });
    assert.equal(categorySpent(api, 'Clothing'), clothingBefore + 12);
    assert.equal(categorySpent(api, 'Shopping & Family'), shoppingBefore - 12);
    assert.equal(monthSummary(api, '2026-12').total_spent, before.total_spent);
    assert.equal(monthSummary(api, '2026-12').left_to_spend, before.left_to_spend);
  });

  it('returning a pending linked deposit clears the pending transfer and restores unassigned cash', () => {
    const api = loadBackend({ seed: savingsSeed() });
    const beforeAccount = account(api, 'm1_hysa');
    const before = monthSummary(api, '2026-12');
    api.call('fund.adjust', { id: 'fund_trips', month: '2026-12', amount: 250, kind: 'deposit' });
    assert.equal(fund(api, 'fund_trips').pending_amount, 250);
    assert.equal(account(api, 'm1_hysa').pending_total, 250);

    const returned = api.call('fund.adjust', { id: 'fund_trips', month: '2026-12', amount: 250, kind: 'return' });
    assert.equal(returned.ok, true);
    assert.equal(fund(api, 'fund_trips').saved_amount, 3000);
    assert.equal(fund(api, 'fund_trips').pending_amount, 0);
    const afterAccount = account(api, 'm1_hysa');
    assert.equal(afterAccount.pending_total, 0);
    assert.equal(afterAccount.unassigned, beforeAccount.unassigned);
    assert.equal(monthSummary(api, '2026-12').left_to_spend, before.left_to_spend);
    assert.equal(monthSummary(api, '2026-12').assigned_to_savings, before.assigned_to_savings);
  });

  it('partially returning a pending deposit reduces the pending transfer without a ghost remainder', () => {
    const api = loadBackend({ seed: savingsSeed() });
    api.call('fund.adjust', { id: 'fund_trips', month: '2026-12', amount: 250, kind: 'deposit' });
    api.call('fund.adjust', { id: 'fund_trips', month: '2026-12', amount: 100, kind: 'return' });
    assert.equal(fund(api, 'fund_trips').saved_amount, 3150);
    assert.equal(fund(api, 'fund_trips').pending_amount, 150);
    assert.equal(account(api, 'm1_hysa').pending_total, 150);
    assert.equal(monthSummary(api, '2026-12').assigned_to_savings, 150);
  });

  it('sweeping surplus into a linked sinking fund creates a pending transfer', () => {
    const api = loadBackend({ seed: savingsSeed() });
    const before = monthSummary(api, '2026-12');
    const swept = api.call('surplus.sweep', {
      month: '2026-12',
      allocations: [{ fund_id: 'fund_trips', amount: 100 }]
    });
    assert.equal(swept.ok, true);
    assert.equal(fund(api, 'fund_trips').saved_amount, 3100);
    assert.equal(fund(api, 'fund_trips').pending_amount, 100);
    assert.equal(account(api, 'm1_hysa').pending_total, 100);
    const after = monthSummary(api, '2026-12');
    assert.equal(after.left_to_spend, before.left_to_spend - 100);
    assert.equal(after.assigned_to_savings, 100);

    api.call('savings.balance.save', { account_id: 'fold_reserve', balance: 800, minimum_balance: 0 });
    api.call('fund.link', { id: 'fund_demo', account_id: 'fold_reserve' });
    const foldSweep = api.call('surplus.sweep', {
      month: '2026-12',
      allocations: [{ fund_id: 'fund_demo', amount: 50 }]
    });
    assert.equal(foldSweep.ok, true);
    assert.equal(fund(api, 'fund_demo').pending_amount, 50);
    const completed = api.call('fund.transfer.complete', { fund_id: 'fund_demo', update_balance: true });
    assert.equal(completed.ok, true);
    assert.equal(fund(api, 'fund_demo').pending_amount, 0);
    assert.equal(account(api, 'fold_reserve').balance, 850);
  });

  it('deleting a fund with a historical balance does not inflate this month available to spend', () => {
    const api = loadBackend();
    const before = monthSummary(api, '2026-12');
    const deleted = api.call('fund.delete', { id: 'fund_demo', month: '2026-12' });
    assert.equal(deleted.ok, true);
    assert.equal(deleted.data.returned, 0);
    assert.equal(deleted.data.historical, 400);
    const after = monthSummary(api, '2026-12');
    assert.equal(after.left_to_spend, before.left_to_spend);
    assert.equal(after.assigned_to_savings, before.assigned_to_savings);
    assert.equal(after.left_to_assign, before.left_to_assign);
  });

  it('deleting a fund returns only this month deposits and leaves earlier savings out of the month', () => {
    const seed = defaultSeed();
    seed.FundMoves = [
      ['id', 'month', 'fund_id', 'amount', 'kind', 'created_at'],
      ['fm-nov', '2026-11', 'fund_demo', 150, 'deposit', '2026-11-04T00:00:00.000Z']
    ];
    const api = loadBackend({ seed });
    api.call('fund.adjust', { id: 'fund_demo', month: '2026-12', amount: 50, kind: 'deposit' });
    assert.equal(fund(api, 'fund_demo').saved_amount, 450);
    const beforeDelete = monthSummary(api, '2026-12');
    const deleted = api.call('fund.delete', { id: 'fund_demo', month: '2026-12' });
    assert.equal(deleted.ok, true);
    assert.equal(deleted.data.returned, 50);
    assert.equal(deleted.data.historical, 400);
    const after = monthSummary(api, '2026-12');
    assert.equal(after.left_to_spend, beforeDelete.left_to_spend + 50);
    assert.equal(after.assigned_to_savings, 0);
    assert.equal(monthSummary(api, '2026-11').assigned_to_savings, 150);
  });

  it('warns when a savings balance is below the minimum even with $0 allocated', () => {
    const seed = savingsSeed();
    seed.SavingsBalances = [
      ['account_id', 'account_name', 'balance', 'last_updated'],
      ['m1_hysa', 'M1 High-Yield Savings', 10000, '2026-12-26T12:00:00.000Z'],
      ['schwab_family', 'Schwab Family Saving', 2400, '2026-12-26T12:00:00.000Z'],
      ['navy_federal', 'Navy Federal savings', 1500, '2026-12-26T12:00:00.000Z'],
      ['fold_reserve', 'Fold Reserve', 80, '2026-12-26T12:00:00.000Z']
    ];
    seed.SavingsAccounts.push(['fold_reserve', 'Fold Reserve', 100, '2026-12-26T12:00:00.000Z']);
    const api = loadBackend({ seed });
    const fold = account(api, 'fold_reserve');
    assert.equal(fold.allocated, 0);
    assert.equal(fold.below_minimum, true);
    assert.equal(fold.below_minimum_amount, 20);
    assert.equal(fold.over_allocated, false);
  });

  it('edits amount, date, note, and income or expense type through tx.update', () => {
    const api = loadBackend();
    const before = monthSummary(api, '2026-12');
    const edited = api.call('tx.update', {
      tx_id: 'tx_dec_groc',
      amount: 40,
      date: '2026-12-10',
      description: 'Sample grocery edit',
      category: 'Groceries',
      type: 'expense'
    });
    assert.equal(edited.ok, true);
    const tx = budget(api).transactions.find((t) => t.tx_id === 'tx_dec_groc');
    assert.equal(tx.amount, 40);
    assert.equal(tx.date, '2026-12-10');
    assert.equal(tx.description, 'Sample grocery edit');
    assert.equal(tx.category, 'Groceries');
    assert.equal(monthSummary(api, '2026-12').total_spent, before.total_spent - 46.42);

    const toIncome = api.call('tx.update', {
      tx_id: 'tx_dec_dine',
      type: 'income',
      amount: 24.1,
      description: 'Sample cafe refund as income'
    });
    assert.equal(toIncome.ok, true);
    const incomeTx = budget(api).transactions.find((t) => t.tx_id === 'tx_dec_dine');
    assert.equal(incomeTx.type, 'income');
    assert.equal(incomeTx.category, 'Income');
    assert.equal(monthSummary(api, '2026-12').income_total, 4224.1);

    const toExpense = api.call('tx.update', {
      tx_id: 'tx_dec_dine',
      type: 'expense',
      category: 'Dining',
      amount: 24.1
    });
    assert.equal(toExpense.ok, true);
    assert.equal(budget(api).transactions.find((t) => t.tx_id === 'tx_dec_dine').type, 'expense');
    assert.equal(budget(api).transactions.find((t) => t.tx_id === 'tx_dec_dine').category, 'Dining');
  });

  it('creating a fund with already in savings does not change the month or create a pending transfer', () => {
    const api = loadBackend({ seed: savingsSeed() });
    const before = monthSummary(api, '2026-12');
    const created = api.call('fund.save', {
      month: '2026-12',
      name: 'Sample car insurance',
      goal_amount: 600,
      saved_amount: 200,
      monthly_target: 50,
      icon: 'car',
      account_id: 'm1_hysa',
      already_in_savings: true
    });
    assert.equal(created.ok, true);
    assert.equal(created.data.already_in_savings, true);
    const createdFund = fund(api, created.data.fund.id);
    assert.equal(createdFund.saved_amount, 200);
    assert.equal(createdFund.pending_amount, 0);
    const after = monthSummary(api, '2026-12');
    assert.equal(after.left_to_spend, before.left_to_spend);
    assert.equal(after.assigned_to_savings, before.assigned_to_savings);
    assert.equal(account(api, 'm1_hysa').allocated, 6200);
  });

  it('creating a fund with already in savings off still takes the opening balance from the month', () => {
    const api = loadBackend();
    const before = monthSummary(api, '2026-12');
    const created = api.call('fund.save', {
      month: '2026-12',
      name: 'Sample holiday',
      goal_amount: 300,
      saved_amount: 40,
      monthly_target: 20,
      icon: 'gift',
      already_in_savings: false
    });
    assert.equal(created.ok, true);
    assert.equal(monthSummary(api, '2026-12').left_to_spend, before.left_to_spend - 40);
    assert.equal(monthSummary(api, '2026-12').assigned_to_savings, 40);
  });
});
