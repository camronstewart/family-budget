'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const view = require('../../budget-view.js');
const { loadBackend, defaultSeed, releaseSeed } = require('../gas-harness.js');

describe('color boundaries use exact spent/planned ratios', () => {
  it('is green at 0% and at 95% inclusive', () => {
    assert.equal(view.spendLevel(0, 100), 'green');
    assert.equal(view.spendLevel(95, 100), 'green');
    assert.equal(view.spendLevel(950, 1000), 'green');
  });

  it('is yellow just above 95% and at 100% inclusive', () => {
    assert.equal(view.spendLevel(95.01, 100), 'yellow');
    assert.equal(view.spendLevel(950.01, 1000), 'yellow');
    assert.equal(view.spendLevel(100, 100), 'yellow');
  });

  it('is red just above 100%', () => {
    assert.equal(view.spendLevel(100.01, 100), 'red');
    assert.equal(view.spendLevel(1000.01, 1000), 'red');
  });

  it('does not use a rounded percent for the 95% cutoff', () => {
    // 95.04% rounds to 95.0% at one decimal, but the exact ratio is above 95%.
    assert.equal(view.spendLevel(95.04, 100), 'yellow');
    assert.equal(Math.round((95.04 / 100) * 1000) / 10, 95);
  });

  it('treats $0 planned as green with no spend and red with any spend', () => {
    assert.equal(view.spendLevel(0, 0), 'green');
    assert.equal(view.spendLevel(0.01, 0), 'red');
    assert.equal(view.spendLevel(12, 0), 'red');
  });
});

describe('monthly planned, spent, and remaining totals', () => {
  it('reconciles category rows with the month total', () => {
    const buckets = [
      { category: 'Groceries', target: 100, spent: 40 },
      { category: 'Dining', target: 50, spent: 55 },
      { category: 'Income', target: 0, spent: 0 }
    ];
    const month = view.monthSpendView(buckets, { total_spent: 95 });
    assert.equal(month.planned, 150);
    assert.equal(month.spent, 95);
    assert.equal(month.remaining, 55);
    assert.equal(month.otherSpent, 0);
    assert.equal(month.rows.length, 2);
  });

  it('keeps spending that is not in a displayed category in the month total', () => {
    const buckets = [
      { category: 'Groceries', target: 100, spent: 40 },
      { category: 'Excluded', target: 0, spent: 12.5 }
    ];
    const month = view.monthSpendView(buckets, { total_spent: 52.5 });
    assert.equal(month.categorySpent, 40);
    assert.equal(month.otherSpent, 12.5);
    assert.equal(month.spent, 52.5);
    assert.equal(month.remaining, 47.5);
  });

  it('warns when a category is over even if the month total is not', () => {
    const buckets = [
      { category: 'Groceries', target: 100, spent: 40 },
      { category: 'Shopping & Family', target: 50, spent: 62.75 }
    ];
    const month = view.monthSpendView(buckets, { total_spent: 102.75 });
    assert.equal(month.remaining, 47.25);
    assert.equal(month.overCategories.length, 1);
    assert.equal(month.overCategories[0].category, 'Shopping & Family');
    assert.equal(month.overCategories[0].over, 12.75);
    assert.equal(view.overspendHidesInTotal(month.remaining, month.overCategories), true);
    assert.match(view.overspendNote(month.overCategories, month.remaining), /Shopping & Family by \$12.75/);
    assert.match(view.overspendNote(month.overCategories, month.remaining), /hide it in this total/);
  });

  it('uses plural grammar when several categories are over budget', () => {
    const over = [
      { category: 'Dining', over: 5 },
      { category: 'Shopping & Family', over: 12.75 }
    ];
    const note = view.overspendNote(over, 20);
    assert.match(note, /2 categories are over budget/);
    assert.match(note, /hide them in this total/);
    assert.doesNotMatch(note, /hide it in this total/);
  });

  it('does not count uncategorized spending as an over-budget category', () => {
    const buckets = [
      { category: 'Groceries', target: 100, spent: 110 },
      { category: 'Dining', target: 50, spent: 60 }
    ];
    const month = view.monthSpendView(buckets, { total_spent: 203.33 });
    assert.equal(month.otherSpent, 33.33);
    assert.equal(month.spent, 203.33);
    assert.equal(month.overCategories.length, 2);
    assert.equal(month.overCategories.some((item) => item.category === 'Other spending'), false);
    assert.doesNotMatch(view.overspendNote(month.overCategories, month.remaining), /Other spending/);
  });
});

describe('savings stay separate from spending totals', () => {
  it('keeps planned savings and savings set aside out of spending planned/spent', () => {
    const month = view.monthSpendView(
      [{ category: 'Groceries', target: 600, spent: 86.42 }],
      { total_spent: 86.42, plan_savings: 200, assigned_to_savings: 250 }
    );
    const savings = view.savingsView({ plan_savings: 200, assigned_to_savings: 250 });
    assert.equal(month.planned, 600);
    assert.equal(month.spent, 86.42);
    assert.equal(savings.planned, 200);
    assert.equal(savings.setAside, 250);
    assert.equal(savings.remaining, -50);
  });
});

describe('backend totals still feed the month view', () => {
  it('starts from default synthetic spending and ignores excluded transfers', () => {
    const api = loadBackend();
    const data = api.call('budget.get', { month: '2026-12' }).data;
    const month = view.monthSpendView(data.buckets, data.summary);
    assert.equal(data.summary.total_spent, 110.52);
    assert.equal(month.spent, 110.52);
    assert.equal(month.planned, 2900);
    assert.equal(month.remaining, 2789.48);
    assert.equal(month.otherSpent, 0);
    const savings = view.savingsView(data.summary);
    assert.equal(savings.planned, 0);
    assert.equal(savings.setAside, 0);
  });

  it('lets a refund reduce category and month spent without counting as income', () => {
    const api = loadBackend({ seed: releaseSeed() });
    const before = api.call('budget.get', { month: '2026-12' }).data;
    api.call('tx.refund', { tx_id: 'tx_dec_refund_old', category: 'Clothing', mark_refund: true });
    const after = api.call('budget.get', { month: '2026-12' }).data;
    const beforeMonth = view.monthSpendView(before.buckets, before.summary);
    const afterMonth = view.monthSpendView(after.buckets, after.summary);
    assert.equal(after.summary.received_income, before.summary.received_income);
    assert.equal(afterMonth.spent, view.round2(beforeMonth.spent - 20));
    const clothing = after.buckets.find((b) => b.category === 'Clothing');
    assert.equal(clothing.spent, -20);
  });

  it('leaves excluded rows out of spent totals', () => {
    const api = loadBackend();
    const before = api.call('budget.get', { month: '2026-12' }).data.summary.total_spent;
    api.call('tx.update', { tx_id: 'tx_dec_groc', excluded: true, exclude_reason: 'user_excluded' });
    const after = api.call('budget.get', { month: '2026-12' }).data;
    const month = view.monthSpendView(after.buckets, after.summary);
    assert.equal(after.summary.total_spent, view.round2(before - 86.42));
    assert.equal(month.spent, after.summary.total_spent);
    assert.equal(after.buckets.find((b) => b.category === 'Groceries').spent, 0);
  });

  it('counts a sinking fund deposit as savings set aside, not spending', () => {
    const api = loadBackend();
    api.call('fund.adjust', { id: 'fund_demo', amount: 50, month: '2026-12', kind: 'deposit' });
    const data = api.call('budget.get', { month: '2026-12' }).data;
    const month = view.monthSpendView(data.buckets, data.summary);
    const savings = view.savingsView(data.summary);
    assert.equal(month.spent, 110.52);
    assert.equal(savings.planned, 0);
    assert.equal(savings.setAside, 50);
    assert.equal(data.summary.left_to_spend, 4039.48);
  });
});

describe('available to spend stays income minus savings set aside minus spent', () => {
  it('does not change the existing available-to-spend formula', () => {
    const api = loadBackend({ seed: defaultSeed() });
    api.call('savings.save', { month: '2026-12', savings_amount: 200 });
    const summary = api.call('budget.get', { month: '2026-12' }).data.summary;
    assert.equal(summary.left_to_spend, 3889.48);
    assert.equal(view.savingsView(summary).planned, 200);
    assert.equal(view.savingsView(summary).setAside, 200);
  });
});

describe('sinking funds planned is the sum of monthly targets', () => {
  it('adds monthly targets across several funds', () => {
    assert.equal(view.sinkingFundsPlanned([
      { monthly_target: 100 },
      { monthly_target: 250 },
      { monthly_target: 50 }
    ]), 400);
  });

  it('keeps cents when targets are not whole dollars', () => {
    assert.equal(view.sinkingFundsPlanned([
      { monthly_target: 100 },
      { monthly_target: 44.72 }
    ]), 144.72);
  });

  it('treats missing, empty, and zero targets as $0', () => {
    assert.equal(view.sinkingFundsPlanned([
      { monthly_target: 0 },
      { monthly_target: null },
      { monthly_target: '' },
      {},
      null
    ]), 0);
  });

  it('returns $0 for an empty or missing fund list', () => {
    assert.equal(view.sinkingFundsPlanned([]), 0);
    assert.equal(view.sinkingFundsPlanned(null), 0);
    assert.equal(view.sinkingFundsPlanned(undefined), 0);
  });

  it('ignores negative or non-numeric monthly targets', () => {
    assert.equal(view.sinkingFundsPlanned([
      { monthly_target: 80 },
      { monthly_target: -10 },
      { monthly_target: 'nope' }
    ]), 80);
  });

  it('sums the default synthetic funds from budget.get', () => {
    const api = loadBackend();
    const data = api.call('budget.get', { month: '2026-12' }).data;
    assert.equal(data.sinking_funds[0].monthly_target, 100);
    assert.equal(view.sinkingFundsPlanned(data.sinking_funds), 100);
  });

  it('does not change planned spending, planned savings, left to assign, or available to spend', () => {
    const api = loadBackend();
    const before = api.call('budget.get', { month: '2026-12' }).data;
    const beforeMonth = view.monthSpendView(before.buckets, before.summary);
    const beforeSavings = view.savingsView(before.summary);

    api.call('fund.save', {
      id: 'fund_demo',
      month: '2026-12',
      name: 'Car repair',
      goal_amount: 1200,
      saved_amount: 400,
      monthly_target: 175.25,
      icon: 'car'
    });

    const after = api.call('budget.get', { month: '2026-12' }).data;
    const afterMonth = view.monthSpendView(after.buckets, after.summary);
    const afterSavings = view.savingsView(after.summary);

    assert.equal(view.sinkingFundsPlanned(after.sinking_funds), 175.25);
    assert.equal(afterMonth.planned, beforeMonth.planned);
    assert.equal(afterMonth.spent, beforeMonth.spent);
    assert.equal(afterSavings.planned, beforeSavings.planned);
    assert.equal(afterSavings.setAside, beforeSavings.setAside);
    assert.equal(after.summary.left_to_assign, before.summary.left_to_assign);
    assert.equal(after.summary.left_to_spend, before.summary.left_to_spend);
    assert.equal(after.summary.plan_savings, before.summary.plan_savings);
    assert.equal(after.summary.assigned_to_savings, before.summary.assigned_to_savings);
  });
});
