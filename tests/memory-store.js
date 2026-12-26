'use strict';

const Core = require('../apps-script/BudgetCore.js');

const DEFAULT_COLORS = {
  'Groceries': '#15803d',
  'Dining': '#b45309',
  'Gas & Auto': '#2563eb',
  'Bills & Home': '#7c3aed',
  'Shopping & Family': '#db2777',
  'Fun & Trips': '#0891b2',
  'Giving & Misc': '#be123c'
};

function nowIso() {
  return new Date().toISOString();
}

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

function createMemoryStore(seed) {
  const state = {
    transactions: [],
    targets: Core.SPENDING_CATEGORIES.map((category, i) => ({
      month: 'DEFAULT',
      category,
      target_amount: 0,
      sort_order: i + 1,
      color: DEFAULT_COLORS[category],
      icon: '',
      updated_at: nowIso()
    })),
    settings: {
      currency: 'USD',
      schema_version: '2',
      category_rules_json: '[]',
      income_rules_json: JSON.stringify([
        { pattern: 'payroll|paycheck|direct dep|salary', note: 'generic income' }
      ]),
      swept_months_json: '[]'
    },
    funds: [],
    monthPlans: []
  };
  if (seed) applySeed(state, seed);

  function applySeed(target, data) {
    if (data.transactions) target.transactions = clone(data.transactions);
    if (data.targets) target.targets = clone(data.targets);
    if (data.settings) Object.assign(target.settings, clone(data.settings));
    if (data.funds) target.funds = clone(data.funds);
    if (data.monthPlans) target.monthPlans = clone(data.monthPlans);
  }

  return {
    snapshot() { return clone(state); },
    replace(next) { applySeed(state, next); },
    getTransactions() { return state.transactions; },
    setTransactions(rows) { state.transactions = rows; },
    getTargets() { return state.targets; },
    setTargets(rows) { state.targets = rows; },
    getSetting(key) { return state.settings[key]; },
    setSetting(key, value) { state.settings[key] = value; },
    getFunds() { return state.funds; },
    setFunds(rows) { state.funds = rows; },
    getMonthPlans() { return state.monthPlans; },
    setMonthPlans(rows) { state.monthPlans = rows; }
  };
}

module.exports = { createMemoryStore, DEFAULT_COLORS };
