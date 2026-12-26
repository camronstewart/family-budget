/**
 * Family Budget — pure month math. No SpreadsheetApp, no DOM.
 * Loaded by Apps Script and by Node tests.
 */
var BudgetCore = (function () {
  'use strict';

  var SPENDING_CATEGORIES = [
    'Groceries',
    'Dining',
    'Gas & Auto',
    'Bills & Home',
    'Shopping & Family',
    'Fun & Trips',
    'Giving & Misc'
  ];

  function round2(n) {
    return Math.round(Number(n || 0) * 100) / 100;
  }

  function cents(n) {
    return Math.round(Number(n || 0) * 100);
  }

  function isIncomeTx(tx) {
    if (!tx) return false;
    return tx.type === 'income' || String(tx.category || '').toLowerCase() === 'income';
  }

  function isExcluded(tx) {
    if (!tx) return false;
    var v = tx.excluded;
    return v === true || v === 'TRUE' || v === 'true' || v === 1 || v === '1';
  }

  function isSpendingTx(tx) {
    return !!tx && !isIncomeTx(tx) && !isExcluded(tx) && String(tx.category || '').toLowerCase() !== 'excluded';
  }

  function actualIncome(transactions) {
    var sum = 0;
    (transactions || []).forEach(function (tx) {
      if (isIncomeTx(tx) && !isExcluded(tx)) sum += Number(tx.amount || 0);
    });
    return round2(sum);
  }

  function spentTotal(transactions) {
    var sum = 0;
    (transactions || []).forEach(function (tx) {
      if (isSpendingTx(tx)) sum += Number(tx.amount || 0);
    });
    return round2(sum);
  }

  function spentByCategory(transactions) {
    var map = {};
    (transactions || []).forEach(function (tx) {
      if (!isSpendingTx(tx)) return;
      var cat = tx.category || 'Giving & Misc';
      map[cat] = round2((map[cat] || 0) + Number(tx.amount || 0));
    });
    return map;
  }

  function resolveBudgetedIncome(plan, actual) {
    var received = round2(actual);
    var mode = plan && plan.income_mode === 'custom' ? 'custom' : 'actual';
    if (mode === 'custom') {
      var custom = round2(plan.custom_amount);
      return {
        income_mode: 'custom',
        budgeted_income: custom,
        received_income: received,
        income_mismatch: cents(custom) !== cents(received)
      };
    }
    return {
      income_mode: 'actual',
      budgeted_income: received,
      received_income: received,
      income_mismatch: false
    };
  }

  function assignmentSummary(budgetedIncome, categoryAssigned, savingsAssigned) {
    var income = round2(budgetedIncome);
    var categories = round2(categoryAssigned);
    var savings = round2(savingsAssigned);
    var assigned = round2(categories + savings);
    var left = round2(income - assigned);
    var status = 'left';
    if (cents(left) === 0) status = 'balanced';
    else if (left < 0) status = 'over';
    return {
      budgeted_income: income,
      assigned_to_spend: categories,
      assigned_to_savings: savings,
      assigned_total: assigned,
      left_to_assign: left,
      assign_status: status
    };
  }

  function leftToSpend(assignedToSpend, spent) {
    return round2(Number(assignedToSpend || 0) - Number(spent || 0));
  }

  function monthPlanFor(plans, month) {
    var list = plans || [];
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].month) === String(month)) return list[i];
    }
    return { month: month, income_mode: 'actual', custom_amount: '', savings_amount: 0 };
  }

  function buildMonthSummary(input) {
    var transactions = input.transactions || [];
    var received = actualIncome(transactions);
    var spent = spentTotal(transactions);
    var income = resolveBudgetedIncome(input.plan, received);
    var assignedSpend = round2(input.assigned_to_spend);
    var assignedSave = round2(input.assigned_to_savings);
    var assign = assignmentSummary(income.budgeted_income, assignedSpend, assignedSave);
    var left = leftToSpend(assignedSpend, spent);
    var pct = assignedSpend > 0 ? round2((spent / assignedSpend) * 100) : 0;
    var swept = round2(input.swept_total || 0);
    var unspent = Math.max(0, left);
    return {
      left_to_spend: left,
      total_spent: spent,
      total_target: assignedSpend,
      pct_spent: pct,
      income_total: received,
      received_income: received,
      spent_total: spent,
      budgeted_income: income.budgeted_income,
      income_mode: income.income_mode,
      income_mismatch: income.income_mismatch,
      assigned_to_spend: assignedSpend,
      assigned_to_savings: assignedSave,
      left_to_assign: assign.left_to_assign,
      assign_status: assign.assign_status,
      unspent_budget: unspent,
      sweep_available: Math.max(0, round2(unspent - swept))
    };
  }

  return {
    SPENDING_CATEGORIES: SPENDING_CATEGORIES,
    round2: round2,
    cents: cents,
    isIncomeTx: isIncomeTx,
    isExcluded: isExcluded,
    isSpendingTx: isSpendingTx,
    actualIncome: actualIncome,
    spentTotal: spentTotal,
    spentByCategory: spentByCategory,
    resolveBudgetedIncome: resolveBudgetedIncome,
    assignmentSummary: assignmentSummary,
    leftToSpend: leftToSpend,
    monthPlanFor: monthPlanFor,
    buildMonthSummary: buildMonthSummary
  };
})();

if (typeof module === 'object' && module.exports) module.exports = BudgetCore;
