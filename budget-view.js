/**
 * Family Budget — planned / spent / remaining view math (pure, no DOM).
 * Loaded by index.html before app.js; also require()-able from Node unit tests.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BudgetView = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function round2(n) {
    return Math.round(Number(n || 0) * 100) / 100;
  }

  function isHiddenCategory(name) {
    var cat = String(name || '').trim().toLowerCase();
    return cat === 'income' || cat === 'excluded';
  }

  /**
   * Color from spent ÷ planned using exact ratios, not rounded percents.
   * Green: 0% through 95% inclusive. Yellow: above 95% through 100% inclusive.
   * Red: above 100%. $0 planned is green if nothing was spent and red otherwise.
   */
  function spendLevel(spent, planned) {
    var s = Number(spent) || 0;
    var p = Number(planned) || 0;
    if (p <= 0) return s > 0 ? 'red' : 'green';
    var ratio = s / p;
    if (ratio > 1) return 'red';
    if (ratio > 0.95) return 'yellow';
    return 'green';
  }

  function spentRatio(spent, planned) {
    var s = Number(spent) || 0;
    var p = Number(planned) || 0;
    if (p <= 0) return s > 0 ? 1 : 0;
    return s / p;
  }

  function progressWidth(spent, planned) {
    var ratio = spentRatio(spent, planned);
    if (ratio < 0) return 0;
    if (ratio > 1) return 100;
    return ratio * 100;
  }

  function remainingAmount(planned, spent) {
    return round2(Number(planned || 0) - Number(spent || 0));
  }

  function displayedBuckets(buckets) {
    return (buckets || []).filter(function (b) {
      return b && !isHiddenCategory(b.category);
    });
  }

  function sumField(rows, field) {
    var total = 0;
    for (var i = 0; i < rows.length; i++) {
      total = round2(total + Number(rows[i][field] || 0));
    }
    return total;
  }

  /**
   * Monthly planned / spent / remaining from displayed categories, plus any
   * leftover spending that is not in those categories so the month total
   * never drops money.
   */
  function monthSpendView(buckets, summary) {
    var rows = displayedBuckets(buckets);
    var planned = sumField(rows, 'target');
    var categorySpent = sumField(rows, 'spent');
    var monthSpent = summary && summary.total_spent !== undefined
      ? round2(summary.total_spent)
      : categorySpent;
    var otherSpent = round2(monthSpent - categorySpent);
    var spent = monthSpent;
    var remaining = remainingAmount(planned, spent);
    var over = [];
    for (var i = 0; i < rows.length; i++) {
      var left = remainingAmount(rows[i].target, rows[i].spent);
      if (left < 0) {
        over.push({
          category: rows[i].category,
          over: round2(Math.abs(left))
        });
      }
    }
    return {
      rows: rows,
      planned: planned,
      spent: spent,
      remaining: remaining,
      categorySpent: categorySpent,
      otherSpent: otherSpent,
      level: spendLevel(spent, planned),
      ratio: spentRatio(spent, planned),
      overCategories: over
    };
  }

  function savingsView(summary) {
    var sm = summary || {};
    var planned = round2(sm.plan_savings !== undefined ? sm.plan_savings : 0);
    var setAside = round2(sm.assigned_to_savings !== undefined ? sm.assigned_to_savings : planned);
    return {
      planned: planned,
      setAside: setAside,
      remaining: remainingAmount(planned, setAside)
    };
  }

  /**
   * Sum of sinking-fund monthly targets. Informational only: this total is
   * not assigned, not saved, and does not change available to spend.
   */
  function sinkingFundsPlanned(funds) {
    var list = funds || [];
    var total = 0;
    for (var i = 0; i < list.length; i++) {
      var fund = list[i];
      if (!fund) continue;
      var target = Number(fund.monthly_target);
      if (!isFinite(target) || target < 0) target = 0;
      total = round2(total + target);
    }
    return total;
  }

  function overspendHidesInTotal(monthRemaining, overCategories) {
    return Number(monthRemaining) >= 0 && (overCategories || []).length > 0;
  }

  function overspendNote(overCategories, monthRemaining) {
    var list = overCategories || [];
    if (!list.length) return '';
    var parts = list.map(function (item) {
      return item.category + ' by $' + Number(item.over).toFixed(2);
    });
    var head = list.length === 1
      ? '1 category is over budget: '
      : list.length + ' categories are over budget: ';
    var note = head + parts.join(', ') + '.';
    if (overspendHidesInTotal(monthRemaining, list)) {
      note += list.length === 1
        ? ' Leftovers in other categories hide it in this total.'
        : ' Leftovers in other categories hide them in this total.';
    }
    return note;
  }

  return {
    round2: round2,
    isHiddenCategory: isHiddenCategory,
    spendLevel: spendLevel,
    spentRatio: spentRatio,
    progressWidth: progressWidth,
    remainingAmount: remainingAmount,
    displayedBuckets: displayedBuckets,
    monthSpendView: monthSpendView,
    savingsView: savingsView,
    sinkingFundsPlanned: sinkingFundsPlanned,
    overspendNote: overspendNote,
    overspendHidesInTotal: overspendHidesInTotal
  };
});
