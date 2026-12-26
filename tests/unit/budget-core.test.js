'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

function round2(n) { return Math.round(Number(n || 0) * 100) / 100; }

function availableToSpend(budgeted, savings, spent) {
  return round2(Number(budgeted || 0) - Number(savings || 0) - Number(spent || 0));
}

describe('available to spend', () => {
  it('rises when that month income rises', () => {
    assert.equal(availableToSpend(4200, 0, 110.52), 4089.48);
    assert.equal(availableToSpend(5000, 0, 110.52), 4889.48);
  });

  it('subtracts savings once and does not also subtract category leftovers', () => {
    assert.equal(availableToSpend(4200, 400, 110.52), 3689.48);
  });

  it('treats a sinking fund deposit as savings set aside for that month', () => {
    const planSavings = 0;
    const fundDeposit = 50;
    assert.equal(availableToSpend(4200, planSavings + fundDeposit, 110.52), 4039.48);
  });
});
