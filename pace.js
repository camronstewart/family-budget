/**
 * Family Budget (Simple) — Month-pace math (pure, no DOM).
 * Loaded by index.html before app.js; also require()-able from Node unit tests.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BudgetPace = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function daysInMonth(ym) {
    var parts = String(ym).split('-').map(Number);
    return new Date(parts[0], parts[1], 0).getDate();
  }

  function money(n) {
    var v = Math.round(Math.abs(Number(n) || 0));
    return '$' + v.toLocaleString('en-US');
  }

  /**
   * @param {{month:string, today:string, totalTarget:number, totalSpent:number}} input
   *   month: YYYY-MM being viewed; today: YYYY-MM-DD (local)
   * @returns {{kind:'current'|'past'|'future', day:number|null, daysInMonth:number,
   *   markerPct:number|null, expected:number|null, diff:number, status:string, label:string}}
   */
  function computePace(input) {
    var month = String(input.month || '');
    var today = String(input.today || '');
    var currentMonth = today.slice(0, 7);
    var target = Number(input.totalTarget) || 0;
    var spent = Number(input.totalSpent) || 0;
    var dim = daysInMonth(month) || 30;

    if (month < currentMonth) {
      var d = Math.round((target - spent) * 100) / 100;
      var tail = d >= 0 ? money(d) + ' under budget' : money(d) + ' over budget';
      return { kind: 'past', day: null, daysInMonth: dim, markerPct: null, expected: target, diff: d, status: d >= 0 ? 'under' : 'over', label: 'Month complete · ' + tail };
    }
    if (month > currentMonth) {
      return { kind: 'future', day: null, daysInMonth: dim, markerPct: null, expected: 0, diff: 0, status: 'future', label: 'Month not started' };
    }

    var day = Math.min(dim, Math.max(1, Number(today.slice(8, 10)) || 1));
    var expected = target * (day / dim);
    var diff = Math.round((expected - spent) * 100) / 100;
    var status = diff >= 0 ? 'ahead' : 'over';
    var text = diff >= 0 ? money(diff) + ' ahead of pace' : money(diff) + ' over pace';
    if (target <= 0) text = 'no monthly target set';
    return {
      kind: 'current',
      day: day,
      daysInMonth: dim,
      markerPct: (day / dim) * 100,
      expected: Math.round(expected * 100) / 100,
      diff: diff,
      status: target <= 0 ? 'none' : status,
      label: 'Day ' + day + '/' + dim + ' · ' + text
    };
  }

  return { computePace: computePace, daysInMonth: daysInMonth };
});
