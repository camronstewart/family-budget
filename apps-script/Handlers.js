/**
 * Family Budget — API handlers against a store interface.
 * Store methods are implemented by MemoryStore (tests) or SheetStore (Apps Script).
 */
var BudgetHandlers = (function () {
  'use strict';

  var Core = (typeof BudgetCore !== 'undefined')
    ? BudgetCore
    : (typeof require === 'function' ? require('./BudgetCore.js') : null);

  function fail(code, message) {
    var err = new Error(message);
    err.budgetCode = code;
    throw err;
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function normalizeMonth(value) {
    if (value instanceof Date && !isNaN(value.getTime())) {
      return value.getFullYear() + '-' + pad2(value.getMonth() + 1);
    }
    var s = String(value || '').trim();
    if (/^\d{4}-\d{2}$/.test(s)) return s;
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 7);
    return s;
  }

  function excelSerialToIso(n) {
    var utc = Date.UTC(1899, 11, 30) + Math.round(Number(n)) * 86400000;
    var d = new Date(utc);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  function normalizeDate(value) {
    if (value instanceof Date && !isNaN(value.getTime())) {
      return value.getFullYear() + '-' + pad2(value.getMonth() + 1) + '-' + pad2(value.getDate());
    }
    if (typeof value === 'number' && value > 20000) return excelSerialToIso(value);
    var s = String(value || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    var mdy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (mdy) return mdy[3] + '-' + pad2(mdy[1]) + '-' + pad2(mdy[2]);
    if (/^\d+(\.\d+)?$/.test(s) && Number(s) > 20000) return excelSerialToIso(Number(s));
    return s;
  }

  function monthFromDate(iso) {
    return String(iso || '').slice(0, 7);
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function newId(prefix) {
    return prefix + '_' + Math.random().toString(16).slice(2, 10) + Date.now().toString(16).slice(-4);
  }

  function parseJson(raw, fallback) {
    try { return JSON.parse(raw || ''); } catch (e) { return fallback; }
  }

  function truthyExcluded(v) {
    return Core.isExcluded({ excluded: v });
  }

  function txOut(row) {
    var date = normalizeDate(row.date);
    var income = Core.isIncomeTx(row);
    return {
      tx_id: row.tx_id,
      date: date,
      month: normalizeMonth(row.month) || monthFromDate(date),
      description: row.description || '',
      amount: Core.round2(row.amount),
      category: income ? 'Income' : (row.category || ''),
      source: row.source || '',
      excluded: truthyExcluded(row.excluded),
      exclude_reason: row.exclude_reason || '',
      type: income ? 'income' : 'expense',
      is_split: String(row.dedupe_key || '').indexOf('split:') === 0 || !!row.is_split
    };
  }

  function monthTransactions(store, month) {
    return store.getTransactions().filter(function (tx) {
      var m = normalizeMonth(tx.month) || monthFromDate(normalizeDate(tx.date));
      return m === month;
    }).map(txOut).sort(function (a, b) {
      return a.date < b.date ? 1 : a.date > b.date ? -1 : 0;
    });
  }

  function resolveTargets(store, month) {
    var rows = store.getTargets();
    return Core.SPENDING_CATEGORIES.map(function (category, idx) {
      var monthRow = null;
      var defRow = null;
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        if (r.category !== category) continue;
        var m = String(r.month || '');
        if (m === month) monthRow = r;
        if (m === 'DEFAULT' || m === 'default') defRow = r;
      }
      var src = monthRow || defRow || {};
      return {
        category: category,
        target: Core.round2(src.target_amount),
        sort_order: Number(src.sort_order || idx + 1),
        color: src.color || '#475569',
        icon: src.icon || '',
        has_month_override: !!monthRow
      };
    });
  }

  function sweptInfo(store, month) {
    var list = parseJson(store.getSetting('swept_months_json'), []);
    var total = 0;
    var swept = false;
    (list || []).forEach(function (row) {
      if (row && row.month === month) {
        swept = true;
        total = Core.round2(total + Number(row.total || 0));
      }
    });
    return { swept: swept, total: total };
  }

  function getPlan(store, month) {
    return Core.monthPlanFor(store.getMonthPlans(), month);
  }

  function savePlan(store, month, patch) {
    var plans = store.getMonthPlans().slice();
    var found = false;
    for (var i = 0; i < plans.length; i++) {
      if (String(plans[i].month) === month) {
        plans[i] = Object.assign({}, plans[i], patch, { month: month, updated_at: nowIso() });
        found = true;
        break;
      }
    }
    if (!found) {
      plans.push(Object.assign({
        month: month,
        income_mode: 'actual',
        custom_amount: '',
        savings_amount: 0,
        updated_at: nowIso()
      }, patch));
    }
    store.setMonthPlans(plans);
    return getPlan(store, month);
  }

  function budgetGet(store, req) {
    var month = normalizeMonth(req.month);
    if (!/^\d{4}-\d{2}$/.test(month)) fail('VALIDATION', 'month must be YYYY-MM');
    var txs = monthTransactions(store, month);
    var targets = resolveTargets(store, month);
    var spentMap = Core.spentByCategory(txs);
    var buckets = targets.map(function (t) {
      var spent = Core.round2(spentMap[t.category] || 0);
      var target = Core.round2(t.target);
      var left = Core.round2(target - spent);
      var pct = target > 0 ? Core.round2((spent / target) * 100) : (spent > 0 ? 100 : 0);
      return {
        category: t.category,
        target: target,
        spent: spent,
        left: left,
        pct: pct,
        color: t.color,
        icon: t.icon,
        has_month_override: t.has_month_override
      };
    });
    var assignedSpend = buckets.reduce(function (s, b) { return s + Number(b.target || 0); }, 0);
    var plan = getPlan(store, month);
    var sweep = sweptInfo(store, month);
    var summary = Core.buildMonthSummary({
      transactions: txs,
      plan: plan,
      assigned_to_spend: assignedSpend,
      assigned_to_savings: plan.savings_amount,
      swept_total: sweep.total
    });
    return {
      month: month,
      summary: summary,
      buckets: buckets,
      sinking_funds: store.getFunds().map(function (f) {
        return {
          id: f.id,
          name: f.name,
          goal_amount: Core.round2(f.goal_amount),
          saved_amount: Core.round2(f.saved_amount),
          monthly_target: Core.round2(f.monthly_target),
          target_date: f.target_date || '',
          icon: f.icon || 'piggy'
        };
      }),
      month_sweep: sweep,
      month_plan: {
        month: month,
        income_mode: summary.income_mode,
        custom_amount: plan.income_mode === 'custom' ? Core.round2(plan.custom_amount) : null,
        savings_amount: Core.round2(plan.savings_amount)
      },
      transactions: txs
    };
  }

  function incomeSave(store, req) {
    var month = normalizeMonth(req.month);
    if (!/^\d{4}-\d{2}$/.test(month)) fail('VALIDATION', 'month must be YYYY-MM');
    var mode = req.income_mode === 'custom' ? 'custom' : 'actual';
    var patch = { income_mode: mode };
    if (mode === 'custom') {
      var amt = Number(req.custom_amount);
      if (!isFinite(amt) || amt < 0) fail('VALIDATION', 'custom_amount must be $0 or more');
      patch.custom_amount = Core.round2(amt);
    }
    savePlan(store, month, patch);
    return budgetGet(store, { month: month });
  }

  function savingsSave(store, req) {
    var month = normalizeMonth(req.month);
    if (!/^\d{4}-\d{2}$/.test(month)) fail('VALIDATION', 'month must be YYYY-MM');
    var amt = Number(req.savings_amount);
    if (!isFinite(amt) || amt < 0) fail('VALIDATION', 'savings_amount must be $0 or more');
    savePlan(store, month, { savings_amount: Core.round2(amt) });
    return budgetGet(store, { month: month });
  }

  function targetSave(store, req) {
    var category = String(req.category || '');
    if (Core.SPENDING_CATEGORIES.indexOf(category) === -1) fail('VALIDATION', 'Unknown category');
    var amt = Number(req.target_amount);
    if (!isFinite(amt) || amt < 0) fail('VALIDATION', 'target_amount must be $0 or more');
    var scope = req.scope === 'month' ? 'month' : 'default';
    var monthKey = scope === 'month' ? normalizeMonth(req.month) : 'DEFAULT';
    if (scope === 'month' && !/^\d{4}-\d{2}$/.test(monthKey)) fail('VALIDATION', 'month must be YYYY-MM');
    var rows = store.getTargets().slice();
    var found = false;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].category === category && String(rows[i].month) === monthKey) {
        rows[i] = Object.assign({}, rows[i], { target_amount: Core.round2(amt), updated_at: nowIso() });
        found = true;
        break;
      }
    }
    if (!found) {
      var def = rows.filter(function (r) { return r.category === category && String(r.month) === 'DEFAULT'; })[0] || {};
      rows.push({
        month: monthKey,
        category: category,
        target_amount: Core.round2(amt),
        sort_order: def.sort_order || 99,
        color: def.color || '#475569',
        icon: def.icon || '',
        updated_at: nowIso()
      });
    }
    store.setTargets(rows);
    return { saved: true, category: category, target_amount: Core.round2(amt), scope: scope, month: monthKey };
  }

  function txAdd(store, req) {
    var amount = Number(req.amount);
    if (!isFinite(amount) || amount <= 0) fail('VALIDATION', 'amount must be greater than $0');
    var date = normalizeDate(req.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail('VALIDATION', 'date must be YYYY-MM-DD');
    var income = req.type === 'income' || String(req.category || '').toLowerCase() === 'income';
    var row = {
      tx_id: newId('tx'),
      date: date,
      month: monthFromDate(date),
      description: String(req.description || (income ? 'Income' : req.category) || '').slice(0, 100),
      amount: Core.round2(amount),
      category: income ? 'Income' : String(req.category || ''),
      source: 'manual',
      dedupe_key: '',
      excluded: false,
      exclude_reason: '',
      created_at: nowIso(),
      updated_at: nowIso()
    };
    if (!income && Core.SPENDING_CATEGORIES.indexOf(row.category) === -1) fail('VALIDATION', 'Unknown category');
    var txs = store.getTransactions().slice();
    txs.push(row);
    store.setTransactions(txs);
    return txOut(row);
  }

  function findTxIndex(store, id) {
    var txs = store.getTransactions();
    for (var i = 0; i < txs.length; i++) {
      if (String(txs[i].tx_id) === String(id)) return i;
    }
    return -1;
  }

  function txUpdate(store, req) {
    var idx = findTxIndex(store, req.tx_id);
    if (idx < 0) fail('NOT_FOUND', 'Transaction not found');
    var txs = store.getTransactions().slice();
    var row = Object.assign({}, txs[idx]);
    if (req.category) {
      var income = req.category === 'Income' || Core.isIncomeTx(row);
      if (!income && Core.SPENDING_CATEGORIES.indexOf(req.category) === -1) fail('VALIDATION', 'Unknown category');
      if (!Core.isIncomeTx(row)) row.category = req.category;
    }
    if (typeof req.excluded === 'boolean') {
      row.excluded = req.excluded;
      row.exclude_reason = req.excluded ? (req.exclude_reason || 'manual') : '';
    }
    row.updated_at = nowIso();
    txs[idx] = row;
    store.setTransactions(txs);
    var ruleSaved = false;
    if (req.remember_merchant && req.merchant_pattern && req.category) {
      var rules = parseJson(store.getSetting('category_rules_json'), []);
      rules.push({ pattern: String(req.merchant_pattern), category: req.category });
      store.setSetting('category_rules_json', JSON.stringify(rules));
      ruleSaved = true;
    }
    return { tx: txOut(row), rule_saved: ruleSaved };
  }

  function txDelete(store, req) {
    var idx = findTxIndex(store, req.tx_id);
    if (idx < 0) fail('NOT_FOUND', 'Transaction not found');
    var txs = store.getTransactions().slice();
    txs.splice(idx, 1);
    store.setTransactions(txs);
    return { deleted: true };
  }

  function txSplit(store, req) {
    var idx = findTxIndex(store, req.id || req.tx_id);
    if (idx < 0) fail('NOT_FOUND', 'Transaction not found');
    var txs = store.getTransactions().slice();
    var row = txs[idx];
    if (Core.isIncomeTx(row)) fail('VALIDATION', 'Income cannot be split');
    var total = Core.round2(row.amount);
    var part1 = Core.round2(req.part1_amount);
    if (!(part1 > 0) || part1 >= total) fail('VALIDATION', 'Invalid split amount');
    if (Core.SPENDING_CATEGORIES.indexOf(req.part1_category) === -1 || Core.SPENDING_CATEGORIES.indexOf(req.part2_category) === -1) {
      fail('VALIDATION', 'Unknown category');
    }
    var first = Object.assign({}, row, {
      amount: part1,
      category: req.part1_category,
      dedupe_key: 'split:' + row.tx_id + ':1',
      updated_at: nowIso()
    });
    var second = Object.assign({}, row, {
      tx_id: newId('tx'),
      amount: Core.round2(total - part1),
      category: req.part2_category,
      dedupe_key: 'split:' + row.tx_id + ':2',
      created_at: nowIso(),
      updated_at: nowIso()
    });
    txs[idx] = first;
    txs.push(second);
    store.setTransactions(txs);
    return { first: txOut(first), second: txOut(second) };
  }

  function matchRule(rules, desc) {
    var text = String(desc || '');
    for (var i = 0; i < (rules || []).length; i++) {
      try {
        if (new RegExp(rules[i].pattern, 'i').test(text)) return rules[i];
      } catch (e) {}
    }
    return null;
  }

  function parseCsv(text) {
    var lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(function (l) { return l.trim(); });
    if (!lines.length) return { format: 'unknown', rows: [] };
    var header = lines[0].toLowerCase();
    var format = 'unknown';
    if (header.indexOf('transaction date') !== -1 && header.indexOf('debit') !== -1) format = 'Capital One';
    else if (header.indexOf('fold') !== -1 || (header.indexOf('date') !== -1 && header.indexOf('desc') !== -1 && header.indexOf('amount') !== -1)) format = 'Fold Checking';
    else if (header.indexOf('date') !== -1 && header.indexOf('amount') !== -1) format = 'Fold Card';
    var rows = [];
    for (var i = 1; i < lines.length; i++) {
      var cols = splitCsvLine(lines[i]);
      if (format === 'Capital One') {
        var debit = Number(String(cols[3] || '').replace(/[$,]/g, '')) || 0;
        var credit = Number(String(cols[4] || '').replace(/[$,]/g, '')) || 0;
        rows.push({ date: cols[0], description: cols[2] || cols[1], amount: debit || credit, inflow: credit > 0 && debit === 0 });
      } else {
        var amount = Number(String(cols[2] || '').replace(/[$,]/g, ''));
        rows.push({ date: cols[0], description: cols[1], amount: Math.abs(amount), inflow: amount > 0 });
      }
    }
    return { format: format, rows: rows };
  }

  function splitCsvLine(line) {
    var out = [];
    var cur = '';
    var q = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (ch === '"') {
        if (q && line[i + 1] === '"') { cur += '"'; i++; }
        else q = !q;
      } else if (ch === ',' && !q) {
        out.push(cur);
        cur = '';
      } else cur += ch;
    }
    out.push(cur);
    return out;
  }

  function csvImport(store, req) {
    var files = req.files || [];
    if (!files.length) fail('VALIDATION', 'files required');
    var catRules = parseJson(store.getSetting('category_rules_json'), []);
    var incRules = parseJson(store.getSetting('income_rules_json'), []);
    var existing = {};
    store.getTransactions().forEach(function (tx) {
      if (tx.dedupe_key) existing[tx.dedupe_key] = true;
    });
    var importedExpenses = 0;
    var importedIncome = 0;
    var duplicates = 0;
    var excluded = 0;
    var ignored = 0;
    var months = {};
    var detected = '';
    var txs = store.getTransactions().slice();

    files.forEach(function (text) {
      var parsed = parseCsv(text);
      if (parsed.format !== 'unknown') detected = parsed.format;
      parsed.rows.forEach(function (raw) {
        var date = normalizeDate(raw.date);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isFinite(raw.amount) || raw.amount <= 0) {
          ignored++;
          return;
        }
        var desc = String(raw.description || '').trim();
        var key = [date, desc.toLowerCase(), Core.round2(raw.amount).toFixed(2)].join('|');
        if (existing[key]) { duplicates++; return; }
        var incomeRule = matchRule(incRules, desc);
        var catRule = matchRule(catRules, desc);
        var isIncome = !!incomeRule || (raw.inflow && /payroll|paycheck|direct dep|salary|interest/i.test(desc));
        var isExcluded = !!(catRule && catRule.exclude);
        if (!isIncome && raw.inflow && !isExcluded) {
          ignored++;
          return;
        }
        var category = isIncome ? 'Income' : ((catRule && catRule.category) || 'Giving & Misc');
        if (isExcluded) {
          category = 'Excluded';
          excluded++;
        }
        var row = {
          tx_id: newId('tx'),
          date: date,
          month: monthFromDate(date),
          description: desc,
          amount: Core.round2(raw.amount),
          category: category,
          source: parsed.format,
          dedupe_key: key,
          excluded: isExcluded,
          exclude_reason: isExcluded ? (catRule.exclude_reason || 'rule') : '',
          created_at: nowIso(),
          updated_at: nowIso()
        };
        txs.push(row);
        existing[key] = true;
        months[row.month] = true;
        if (isIncome && !isExcluded) importedIncome++;
        else if (!isExcluded) importedExpenses++;
      });
    });

    store.setTransactions(txs);
    return {
      imported: importedExpenses,
      imported_expenses: importedExpenses,
      imported_income: importedIncome,
      duplicates_skipped: duplicates,
      excluded: excluded,
      ignored_payments_credits: ignored,
      detected_format: detected || 'unknown',
      months_affected: Object.keys(months).sort()
    };
  }

  function fundSave(store, req) {
    var name = String(req.name || '').trim();
    if (!name) fail('VALIDATION', 'name required');
    var funds = store.getFunds().slice();
    var fund = {
      id: req.id || newId('fund'),
      name: name,
      goal_amount: Core.round2(req.goal_amount),
      saved_amount: Core.round2(req.saved_amount),
      monthly_target: Core.round2(req.monthly_target),
      target_date: req.target_date || '',
      icon: req.icon || 'piggy',
      updated_at: nowIso()
    };
    var found = false;
    for (var i = 0; i < funds.length; i++) {
      if (funds[i].id === fund.id) { funds[i] = fund; found = true; break; }
    }
    if (!found) funds.push(fund);
    store.setFunds(funds);
    return { fund: fund };
  }

  function fundAdjust(store, req) {
    var funds = store.getFunds().slice();
    var found = null;
    for (var i = 0; i < funds.length; i++) {
      if (funds[i].id === req.id) {
        var next = Core.round2(Number(funds[i].saved_amount || 0) + Number(req.delta || 0));
        if (next < 0) fail('VALIDATION', 'Fund cannot go below $0');
        funds[i] = Object.assign({}, funds[i], { saved_amount: next, updated_at: nowIso() });
        found = funds[i];
        break;
      }
    }
    if (!found) fail('NOT_FOUND', 'Fund not found');
    store.setFunds(funds);
    return { fund: found };
  }

  function fundDelete(store, req) {
    var funds = store.getFunds().filter(function (f) { return f.id !== req.id; });
    store.setFunds(funds);
    return { deleted: true };
  }

  function surplusSweep(store, req) {
    var month = normalizeMonth(req.month);
    var allocations = req.allocations || [];
    if (!allocations.length) fail('VALIDATION', 'allocations required');
    var total = 0;
    allocations.forEach(function (a) {
      var amt = Number(a.amount);
      if (!isFinite(amt) || amt <= 0) fail('VALIDATION', 'Invalid sweep amount');
      fundAdjust(store, { id: a.fund_id, delta: amt });
      total += amt;
    });
    var list = parseJson(store.getSetting('swept_months_json'), []);
    list.push({ month: month, total: Core.round2(total), at: nowIso() });
    store.setSetting('swept_months_json', JSON.stringify(list));
    return { total: Core.round2(total), month: month };
  }

  function dispatch(store, action, req) {
    switch (action) {
      case 'budget.get': return budgetGet(store, req);
      case 'income.save': return incomeSave(store, req);
      case 'savings.save': return savingsSave(store, req);
      case 'target.save': return targetSave(store, req);
      case 'tx.add': return txAdd(store, req);
      case 'tx.update': return txUpdate(store, req);
      case 'tx.delete': return txDelete(store, req);
      case 'tx.split': return txSplit(store, req);
      case 'csv.import': return csvImport(store, req);
      case 'fund.save': return fundSave(store, req);
      case 'fund.adjust': return fundAdjust(store, req);
      case 'fund.delete': return fundDelete(store, req);
      case 'surplus.sweep': return surplusSweep(store, req);
      default: fail('VALIDATION', 'Unknown action: ' + action);
    }
  }

  return {
    dispatch: dispatch,
    normalizeMonth: normalizeMonth,
    normalizeDate: normalizeDate,
    budgetGet: budgetGet
  };
})();

if (typeof module === 'object' && module.exports) module.exports = BudgetHandlers;
