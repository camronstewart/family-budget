'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { loadBackend } = require('../gas-harness.js');

describe('original backend plus monthly income', () => {
  let api;
  beforeEach(() => { api = loadBackend(); });

  it('keeps different received incomes in two months', () => {
    const nov = api.call('budget.get', { month: '2026-11' });
    const dec = api.call('budget.get', { month: '2026-12' });
    assert.equal(nov.ok, true);
    assert.equal(nov.data.summary.received_income, 3100);
    assert.equal(dec.data.summary.received_income, 4200);
    assert.equal(nov.data.summary.budgeted_income, 3100);
    assert.equal(dec.data.summary.budgeted_income, 4200);
  });

  it('available to spend follows income minus savings minus spending', () => {
    const dec = api.call('budget.get', { month: '2026-12' }).data.summary;
    assert.equal(dec.left_to_spend, 4089.48);
    assert.equal(dec.assigned_to_savings, 0);
  });

  it('editing one month does not change another month', () => {
    api.call('income.save', { month: '2026-12', income_mode: 'custom', custom_amount: 4500 });
    const nov = api.call('budget.get', { month: '2026-11' }).data.summary;
    const dec = api.call('budget.get', { month: '2026-12' }).data.summary;
    assert.equal(dec.budgeted_income, 4500);
    assert.equal(dec.income_mode, 'custom');
    assert.equal(dec.left_to_spend, 4389.48);
    assert.equal(nov.budgeted_income, 3100);
    assert.equal(nov.income_mode, 'actual');
  });

  it('defaults to actual income so new income raises available to spend', () => {
    api.call('tx.add', {
      amount: 250,
      category: 'Income',
      type: 'income',
      description: 'Sample extra deposit',
      date: '2026-12-20'
    });
    const dec = api.call('budget.get', { month: '2026-12' }).data.summary;
    assert.equal(dec.income_mode, 'actual');
    assert.equal(dec.received_income, 4450);
    assert.equal(dec.budgeted_income, 4450);
    assert.equal(dec.left_to_spend, 4339.48);
  });

  it('restoring excluded income increases actual income and available to spend', () => {
    let dec = api.call('budget.get', { month: '2026-12' }).data.summary;
    assert.equal(dec.received_income, 4200);
    api.call('tx.update', { tx_id: 'tx_dec_bonus', excluded: false });
    dec = api.call('budget.get', { month: '2026-12' }).data.summary;
    assert.equal(dec.received_income, 5000);
    assert.equal(dec.budgeted_income, 5000);
    assert.equal(dec.left_to_spend, 4889.48);
  });

  it('does not let later income overwrite a custom amount', () => {
    api.call('income.save', { month: '2026-12', income_mode: 'custom', custom_amount: 4000 });
    api.call('tx.update', { tx_id: 'tx_dec_bonus', excluded: false });
    const dec = api.call('budget.get', { month: '2026-12' }).data.summary;
    assert.equal(dec.budgeted_income, 4000);
    assert.equal(dec.received_income, 5000);
    assert.equal(dec.income_mismatch, true);
    assert.equal(dec.left_to_spend, 3889.48);
  });

  it('warns when allocations exceed income and reports a balanced month', () => {
    api.call('income.save', { month: '2026-12', income_mode: 'custom', custom_amount: 3000 });
    api.call('savings.save', { month: '2026-12', savings_amount: 200 });
    let dec = api.call('budget.get', { month: '2026-12' }).data.summary;
    assert.equal(dec.assign_status, 'over');
    api.call('income.save', { month: '2026-12', income_mode: 'custom', custom_amount: 3100 });
    dec = api.call('budget.get', { month: '2026-12' }).data.summary;
    assert.equal(dec.assigned_to_spend, 2900);
    assert.equal(dec.left_to_assign, 0);
    assert.equal(dec.assign_status, 'balanced');
  });

  it('plan.save writes category and savings amounts for one month only', () => {
    api.call('plan.save', {
      month: '2026-12',
      savings_amount: 300,
      allocations: [{ category: 'Groceries', target_amount: 450 }]
    });
    const dec = api.call('budget.get', { month: '2026-12' }).data;
    const nov = api.call('budget.get', { month: '2026-11' }).data;
    assert.equal(dec.buckets.find((b) => b.category === 'Groceries').target, 450);
    assert.equal(dec.summary.assigned_to_savings, 300);
    assert.equal(nov.buckets.find((b) => b.category === 'Groceries').target, 600);
    assert.equal(nov.summary.assigned_to_savings, 0);
  });

  it('persists month income on the MonthIncome tab', () => {
    api.call('income.save', { month: '2026-12', income_mode: 'custom', custom_amount: 3900 });
    api.call('savings.save', { month: '2026-12', savings_amount: 150 });
    const sheet = api.ss.getSheetByName('MonthIncome');
    assert.ok(sheet);
    const again = loadBackend({ seed: null });
    // reload from the same in-memory sheet by calling get again
    const dec = api.call('budget.get', { month: '2026-12' }).data.summary;
    assert.equal(dec.budgeted_income, 3900);
    assert.equal(dec.assigned_to_savings, 150);
    assert.equal(again.call('budget.get', { month: '2026-12' }).data.summary.budgeted_income, 4200);
  });

  it('csv import adds synthetic income without changing a custom budget', () => {
    api.call('income.save', { month: '2026-12', income_mode: 'custom', custom_amount: 4200 });
    const csv = 'date,desc,amount\n2026-12-22,Sample paycheck,500\n2026-12-22,Sample grocery store,-42.10\n';
    const res = api.call('csv.import', { files: [csv] });
    assert.equal(res.ok, true);
    assert.equal(res.data.imported_income, 1);
    assert.equal(res.data.imported_expenses, 1);
    const dec = api.call('budget.get', { month: '2026-12' }).data.summary;
    assert.equal(dec.budgeted_income, 4200);
    assert.equal(dec.received_income, 4700);
    assert.equal(dec.income_mismatch, true);
  });

  it('preserves original auth failure for a missing session', () => {
    const out = api.context.doPost({ postData: { contents: JSON.stringify({ action: 'budget.get', month: '2026-12' }) } });
    const json = JSON.parse(out.getContent());
    assert.equal(json.ok, false);
    assert.equal(json.error.code, 'AUTH');
  });
});
