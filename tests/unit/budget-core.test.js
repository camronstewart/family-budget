'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../../apps-script/BudgetCore.js');

describe('budget core', () => {
  it('counts only non-excluded income as received', () => {
    const txs = [
      { category: 'Income', amount: 3000, excluded: false },
      { category: 'Income', amount: 400, excluded: true },
      { category: 'Groceries', amount: 50, excluded: false }
    ];
    assert.equal(Core.actualIncome(txs), 3000);
  });

  it('defaults budgeted income to received income', () => {
    const resolved = Core.resolveBudgetedIncome({ income_mode: 'actual' }, 2750.5);
    assert.equal(resolved.income_mode, 'actual');
    assert.equal(resolved.budgeted_income, 2750.5);
    assert.equal(resolved.income_mismatch, false);
  });

  it('keeps a custom amount and flags a mismatch', () => {
    const resolved = Core.resolveBudgetedIncome({ income_mode: 'custom', custom_amount: 4000 }, 5100);
    assert.equal(resolved.budgeted_income, 4000);
    assert.equal(resolved.received_income, 5100);
    assert.equal(resolved.income_mismatch, true);
  });

  it('computes left to assign and over-assignment', () => {
    const left = Core.assignmentSummary(4000, 3200, 500);
    assert.equal(left.left_to_assign, 300);
    assert.equal(left.assign_status, 'left');
    const over = Core.assignmentSummary(4000, 3800, 400);
    assert.equal(over.left_to_assign, -200);
    assert.equal(over.assign_status, 'over');
    const balanced = Core.assignmentSummary(4000, 3500, 500);
    assert.equal(balanced.assign_status, 'balanced');
  });

  it('does not subtract savings from left to spend', () => {
    const summary = Core.buildMonthSummary({
      transactions: [
        { category: 'Income', amount: 4000 },
        { category: 'Groceries', amount: 250 }
      ],
      plan: { income_mode: 'actual', savings_amount: 500 },
      assigned_to_spend: 3000,
      assigned_to_savings: 500,
      swept_total: 0
    });
    assert.equal(summary.left_to_spend, 2750);
    assert.equal(summary.left_to_assign, 500);
    assert.equal(summary.assigned_to_savings, 500);
  });
});
