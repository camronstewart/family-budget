'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Handlers = require('../../apps-script/Handlers.js');
const { createMemoryStore } = require('../memory-store.js');

function seededStore() {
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
      { tx_id: 'tx_nov_pay', date: '2026-11-01', month: '2026-11', description: 'Sample paycheck', amount: 3100, category: 'Income', excluded: false },
      { tx_id: 'tx_dec_pay', date: '2026-12-01', month: '2026-12', description: 'Sample paycheck', amount: 4200, category: 'Income', excluded: false },
      { tx_id: 'tx_dec_bonus', date: '2026-12-15', month: '2026-12', description: 'Sample bonus', amount: 800, category: 'Income', excluded: true },
      { tx_id: 'tx_dec_groc', date: '2026-12-04', month: '2026-12', description: 'Sample grocery', amount: 80, category: 'Groceries', excluded: false }
    ],
    funds: [
      { id: 'fund_demo', name: 'Car repair', goal_amount: 1200, saved_amount: 400, monthly_target: 100, target_date: '2027-06', icon: 'car' }
    ]
  });
}

describe('monthly income backend', () => {
  it('keeps different received incomes in two months', () => {
    const store = seededStore();
    const nov = Handlers.dispatch(store, 'budget.get', { month: '2026-11' });
    const dec = Handlers.dispatch(store, 'budget.get', { month: '2026-12' });
    assert.equal(nov.summary.received_income, 3100);
    assert.equal(dec.summary.received_income, 4200);
    assert.equal(nov.summary.budgeted_income, 3100);
    assert.equal(dec.summary.budgeted_income, 4200);
  });

  it('editing one month does not change another month', () => {
    const store = seededStore();
    Handlers.dispatch(store, 'income.save', { month: '2026-12', income_mode: 'custom', custom_amount: 4500 });
    const nov = Handlers.dispatch(store, 'budget.get', { month: '2026-11' });
    const dec = Handlers.dispatch(store, 'budget.get', { month: '2026-12' });
    assert.equal(dec.summary.budgeted_income, 4500);
    assert.equal(dec.summary.income_mode, 'custom');
    assert.equal(nov.summary.budgeted_income, 3100);
    assert.equal(nov.summary.income_mode, 'actual');
  });

  it('defaults to actual income so new income raises the budget', () => {
    const store = seededStore();
    Handlers.dispatch(store, 'tx.add', {
      amount: 250,
      category: 'Income',
      type: 'income',
      description: 'Sample extra deposit',
      date: '2026-12-20'
    });
    const dec = Handlers.dispatch(store, 'budget.get', { month: '2026-12' });
    assert.equal(dec.summary.income_mode, 'actual');
    assert.equal(dec.summary.received_income, 4450);
    assert.equal(dec.summary.budgeted_income, 4450);
  });

  it('restoring excluded income increases actual and default budgeted income', () => {
    const store = seededStore();
    let dec = Handlers.dispatch(store, 'budget.get', { month: '2026-12' });
    assert.equal(dec.summary.received_income, 4200);
    Handlers.dispatch(store, 'tx.update', { tx_id: 'tx_dec_bonus', excluded: false });
    dec = Handlers.dispatch(store, 'budget.get', { month: '2026-12' });
    assert.equal(dec.summary.received_income, 5000);
    assert.equal(dec.summary.budgeted_income, 5000);
  });

  it('does not let later income overwrite a custom amount', () => {
    const store = seededStore();
    Handlers.dispatch(store, 'income.save', { month: '2026-12', income_mode: 'custom', custom_amount: 4000 });
    Handlers.dispatch(store, 'tx.update', { tx_id: 'tx_dec_bonus', excluded: false });
    const dec = Handlers.dispatch(store, 'budget.get', { month: '2026-12' });
    assert.equal(dec.summary.budgeted_income, 4000);
    assert.equal(dec.summary.received_income, 5000);
    assert.equal(dec.summary.income_mismatch, true);
  });

  it('warns when allocations exceed income and reports a balanced month', () => {
    const store = seededStore();
    Handlers.dispatch(store, 'income.save', { month: '2026-12', income_mode: 'custom', custom_amount: 3000 });
    Handlers.dispatch(store, 'savings.save', { month: '2026-12', savings_amount: 200 });
    let dec = Handlers.dispatch(store, 'budget.get', { month: '2026-12' });
    assert.equal(dec.summary.assign_status, 'over');
    assert.ok(dec.summary.left_to_assign < 0);

    Handlers.dispatch(store, 'income.save', { month: '2026-12', income_mode: 'custom', custom_amount: 3100 });
    Handlers.dispatch(store, 'savings.save', { month: '2026-12', savings_amount: 200 });
    dec = Handlers.dispatch(store, 'budget.get', { month: '2026-12' });
    assert.equal(dec.summary.assigned_to_spend, 2900);
    assert.equal(dec.summary.left_to_assign, 0);
    assert.equal(dec.summary.assign_status, 'balanced');
  });

  it('persists month income in the store', () => {
    const store = seededStore();
    Handlers.dispatch(store, 'income.save', { month: '2026-12', income_mode: 'custom', custom_amount: 3900 });
    Handlers.dispatch(store, 'savings.save', { month: '2026-12', savings_amount: 150 });
    const snap = store.snapshot();
    const restored = createMemoryStore(snap);
    const dec = Handlers.dispatch(restored, 'budget.get', { month: '2026-12' });
    assert.equal(dec.summary.budgeted_income, 3900);
    assert.equal(dec.summary.assigned_to_savings, 150);
    const nov = Handlers.dispatch(restored, 'budget.get', { month: '2026-11' });
    assert.equal(nov.summary.budgeted_income, 3100);
  });

  it('month-only category targets do not change DEFAULT or other months', () => {
    const store = seededStore();
    Handlers.dispatch(store, 'target.save', {
      category: 'Groceries',
      target_amount: 450,
      scope: 'month',
      month: '2026-12'
    });
    const dec = Handlers.dispatch(store, 'budget.get', { month: '2026-12' });
    const nov = Handlers.dispatch(store, 'budget.get', { month: '2026-11' });
    assert.equal(dec.buckets.find((b) => b.category === 'Groceries').target, 450);
    assert.equal(nov.buckets.find((b) => b.category === 'Groceries').target, 600);
  });

  it('csv import adds synthetic income without changing a custom budget', () => {
    const store = seededStore();
    Handlers.dispatch(store, 'income.save', { month: '2026-12', income_mode: 'custom', custom_amount: 4200 });
    const csv = 'date,desc,amount\n2026-12-22,Sample paycheck,500\n2026-12-22,Sample grocery store,-42.10\n';
    const res = Handlers.dispatch(store, 'csv.import', { files: [csv] });
    assert.equal(res.imported_income, 1);
    assert.equal(res.imported_expenses, 1);
    const dec = Handlers.dispatch(store, 'budget.get', { month: '2026-12' });
    assert.equal(dec.summary.budgeted_income, 4200);
    assert.equal(dec.summary.received_income, 4700);
    assert.equal(dec.summary.income_mismatch, true);
  });
});
