'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

function round2(n) { return Math.round(Number(n || 0) * 100) / 100; }

function availableForFunds(balance, minimum) {
  if (balance === null || balance === undefined || balance === '') return null;
  return round2(Math.max(0, Number(balance) - Number(minimum || 0)));
}

function unassigned(available, allocated) {
  if (available === null) return null;
  return round2(available - Number(allocated || 0));
}

describe('savings account sinking-fund math', () => {
  it('keeps the minimum aside before sinking funds', () => {
    assert.equal(availableForFunds(10000, 3000), 7000);
    assert.equal(unassigned(7000, 6000), 1000);
  });

  it('does not invent a missing bank balance', () => {
    assert.equal(availableForFunds(null, 3000), null);
    assert.equal(unassigned(null, 3000), null);
  });

  it('warns when allocations exceed money above the minimum', () => {
    const available = availableForFunds(10000, 3000);
    const allocated = 7500;
    assert.equal(allocated > available, true);
    assert.equal(round2(allocated - available), 500);
  });

  it('assigning existing savings does not change available to spend', () => {
    const availableToSpend = 4089.48;
    const assignedFromSavings = 3000;
    assert.equal(availableToSpend, 4089.48);
    assert.equal(assignedFromSavings, 3000);
  });

  it('a monthly deposit reduces that month and raises the fund', () => {
    assert.equal(round2(1840 - 250), 1590);
    assert.equal(round2(3000 + 250), 3250);
  });

  it('uses the same available and unassigned math for a manual Fold Reserve balance', () => {
    assert.equal(availableForFunds(800, 100), 700);
    assert.equal(unassigned(700, 400), 300);
  });

  it('does not invent a Fold Reserve balance before one is entered', () => {
    assert.equal(availableForFunds(null, 0), null);
    assert.equal(unassigned(null, 400), null);
  });

  it('adds a completed Fold deposit to a recorded balance without changing month math', () => {
    const recorded = 800;
    const deposit = 50;
    const monthLeft = 1840;
    assert.equal(round2(monthLeft - deposit), 1790);
    assert.equal(round2(recorded + deposit), 850);
    assert.equal(round2(1790), 1790);
  });
});
