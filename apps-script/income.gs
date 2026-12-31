/**
 * Family Budget — per-month income and savings plan (v4)
 * Actions: income.save, savings.save, plan.save
 *
 * MonthIncome columns: month, income_mode, custom_amount, savings_amount, updated_at
 * Month values are literal text such as 2026-12.
 * Daily sync writes Transactions only and must not overwrite a custom income amount.
 *
 * Available to spend = budgeted income − savings set aside − money already spent.
 * Category remaining amounts stay target − spent and are not subtracted again.
 */

var MONTH_INCOME_HEADERS_ = ['month', 'income_mode', 'custom_amount', 'savings_amount', 'updated_at'];

function getMonthIncomeSheet_(ss, createIfMissing) {
  var sheet = ss.getSheetByName('MonthIncome');
  if (!sheet && createIfMissing) {
    sheet = ss.insertSheet('MonthIncome');
    sheet.getRange(1, 1, 1, MONTH_INCOME_HEADERS_.length).setValues([MONTH_INCOME_HEADERS_]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function readMonthPlans_(ss) {
  var sheet = getMonthIncomeSheet_(ss, false);
  if (!sheet) return [];
  var table = readTable_(sheet);
  var out = [];
  for (var i = 0; i < table.rows.length; i++) {
    var row = table.rows[i];
    var month = formatSheetMonth_(row.month);
    if (!/^\d{4}-\d{2}$/.test(month)) continue;
    out.push({
      month: month,
      income_mode: String(row.income_mode || 'actual').trim() === 'custom' ? 'custom' : 'actual',
      custom_amount: row.custom_amount === '' || row.custom_amount === null || row.custom_amount === undefined ? '' : roundCents_(row.custom_amount),
      savings_amount: roundCents_(row.savings_amount),
      updated_at: String(row.updated_at || ''),
      _row: row._row
    });
  }
  return out;
}

function findMonthPlan_(plans, month) {
  for (var i = 0; i < plans.length; i++) {
    if (plans[i].month === month) return plans[i];
  }
  return null;
}

function writeMonthPlan_(ss, plan) {
  var sheet = getMonthIncomeSheet_(ss, true);
  var existing = findMonthPlan_(readMonthPlans_(ss), plan.month);
  var values = [[
    plan.month,
    plan.income_mode,
    plan.income_mode === 'custom' ? plan.custom_amount : '',
    roundCents_(plan.savings_amount),
    plan.updated_at
  ]];
  if (existing) {
    keepMonthText_(sheet, existing._row, 1, 1);
    sheet.getRange(existing._row, 1, 1, 5).setValues(values);
  } else {
    var row = sheet.getLastRow() + 1;
    keepMonthText_(sheet, row, 1, 1);
    sheet.getRange(row, 1, 1, 5).setValues(values);
  }
}

function resolveBudgetedIncome_(plan, received) {
  var mode = plan && plan.income_mode === 'custom' ? 'custom' : 'actual';
  if (mode === 'custom') {
    var custom = roundCents_(plan.custom_amount);
    return {
      income_mode: 'custom',
      budgeted_income: custom,
      received_income: roundCents_(received),
      income_mismatch: Math.round(custom * 100) !== Math.round(Number(received || 0) * 100)
    };
  }
  return {
    income_mode: 'actual',
    budgeted_income: roundCents_(received),
    received_income: roundCents_(received),
    income_mismatch: false
  };
}

function attachMonthIncome_(ss, payload) {
  var month = payload.month;
  var summary = payload.summary || {};
  var received = roundCents_(summary.income_total);
  var spent = roundCents_(summary.total_spent);
  var assignedSpend = roundCents_(summary.total_target);
  var plan = findMonthPlan_(readMonthPlans_(ss), month) || {
    month: month,
    income_mode: 'actual',
    custom_amount: '',
    savings_amount: 0
  };
  var income = resolveBudgetedIncome_(plan, received);
  var planSavings = roundCents_(plan.savings_amount);
  var fundSavings = roundCents_(payload.fund_savings || 0);
  var savings = roundCents_(planSavings + fundSavings);
  var available = roundCents_(income.budgeted_income - savings - spent);
  var leftToAssign = roundCents_(income.budgeted_income - assignedSpend - savings);
  var capacity = roundCents_(income.budgeted_income - savings);
  var assignStatus = 'left';
  if (Math.round(leftToAssign * 100) === 0) assignStatus = 'balanced';
  else if (leftToAssign < 0) assignStatus = 'over';

  // Sweeps use actual remaining cash. Older sweeps that never hit the fund
  // ledger still reduce how much more can be swept, without rewriting history.
  var recordedSweep = roundCents_((payload.month_sweep && payload.month_sweep.total) || 0);
  var ledgerSweep = roundCents_(payload.ledger_sweep_total || 0);
  var legacySweep = Math.max(0, roundCents_(recordedSweep - ledgerSweep));
  var sweepAvailable = Math.max(0, roundCents_(available - legacySweep));

  summary.received_income = income.received_income;
  summary.budgeted_income = income.budgeted_income;
  summary.income_mode = income.income_mode;
  summary.income_mismatch = income.income_mismatch;
  summary.assigned_to_spend = assignedSpend;
  summary.plan_savings = planSavings;
  summary.fund_savings = fundSavings;
  summary.assigned_to_savings = savings;
  summary.left_to_assign = leftToAssign;
  summary.assign_status = assignStatus;
  summary.spend_capacity = capacity;
  summary.left_to_spend = available;
  summary.sweep_available = sweepAvailable;
  summary.pct_spent = capacity > 0 ? Math.round((spent / capacity) * 1000) / 10 : (spent > 0 ? 100 : 0);
  payload.summary = summary;
  payload.month_plan = {
    month: month,
    income_mode: income.income_mode,
    custom_amount: income.income_mode === 'custom' ? income.budgeted_income : null,
    savings_amount: planSavings,
    fund_savings: fundSavings
  };
  return payload;
}

function currentPlanOrDefault_(ss, month) {
  return findMonthPlan_(readMonthPlans_(ss), month) || {
    month: month,
    income_mode: 'actual',
    custom_amount: '',
    savings_amount: 0
  };
}

function handleIncomeSave_(ss, req) {
  var month = normalizeMonth_(req.month);
  if (!month) throw makeError_('VALIDATION', 'month (YYYY-MM) is required');
  var mode = String(req.income_mode || 'actual').trim() === 'custom' ? 'custom' : 'actual';
  var plan = currentPlanOrDefault_(ss, month);
  plan.income_mode = mode;
  if (mode === 'custom') {
    var amt = typeof req.custom_amount === 'number' ? req.custom_amount : parseAmount_(String(req.custom_amount === undefined || req.custom_amount === null ? '' : req.custom_amount));
    if (!isFinite(amt) || amt < 0) throw makeError_('VALIDATION', 'custom_amount must be 0 or greater');
    plan.custom_amount = roundCents_(amt);
  }
  plan.updated_at = nowIso_();
  writeMonthPlan_(ss, plan);
  return handleBudgetGet_(ss, { month: month });
}

function handleSavingsSave_(ss, req) {
  var month = normalizeMonth_(req.month);
  if (!month) throw makeError_('VALIDATION', 'month (YYYY-MM) is required');
  var amt = typeof req.savings_amount === 'number' ? req.savings_amount : parseAmount_(String(req.savings_amount === undefined || req.savings_amount === null ? '' : req.savings_amount));
  if (!isFinite(amt) || amt < 0) throw makeError_('VALIDATION', 'savings_amount must be 0 or greater');
  var plan = currentPlanOrDefault_(ss, month);
  plan.savings_amount = roundCents_(amt);
  plan.updated_at = nowIso_();
  writeMonthPlan_(ss, plan);
  return handleBudgetGet_(ss, { month: month });
}

function writeMonthTargets_(ss, month, allocations) {
  var sheet = getTab_(ss, 'Targets');
  var table = readTable_(sheet);
  var now = nowIso_();
  for (var i = 0; i < allocations.length; i++) {
    var item = allocations[i] || {};
    var category = String(item.category || '').trim();
    if (!category) throw makeError_('VALIDATION', 'Category is required');
    var targetAmount = roundCents_(item.target_amount);
    if (!isFinite(targetAmount) || targetAmount < 0) {
      throw makeError_('VALIDATION', 'target_amount must be 0 or greater');
    }
    var existing = null;
    var defaultMeta = null;
    for (var r = 0; r < table.rows.length; r++) {
      var row = table.rows[r];
      if (String(row.category).trim() !== category) continue;
      var rowMonth = formatSheetMonth_(row.month);
      if (rowMonth === 'DEFAULT') defaultMeta = row;
      if (rowMonth === month && (!existing || targetRowIsNewer_(row, existing))) existing = row;
    }
    var meta = spendingCategoryMeta_(category);
    var sortOrder = meta ? meta.sort_order : (existing ? Number(existing.sort_order || 99) : (defaultMeta ? Number(defaultMeta.sort_order || 99) : table.rows.length + 1));
    var color = existing ? String(existing.color || (meta && meta.color) || '#475569') : (defaultMeta ? String(defaultMeta.color || (meta && meta.color) || '#475569') : ((meta && meta.color) || '#475569'));
    var icon = existing ? String(existing.icon || '') : (defaultMeta ? String(defaultMeta.icon || '') : '');
    var values = [month, category, targetAmount, sortOrder, color, icon, now];
    if (existing) {
      writeTargetRow_(sheet, existing._row, values);
      existing.month = month;
      existing.category = category;
      existing.target_amount = targetAmount;
      existing.sort_order = sortOrder;
      existing.color = color;
      existing.icon = icon;
      existing.updated_at = now;
    } else {
      var newRow = sheet.getLastRow() + 1;
      writeTargetRow_(sheet, newRow, values);
      table.rows.push({
        _row: newRow,
        month: month,
        category: category,
        target_amount: targetAmount,
        sort_order: sortOrder,
        color: color,
        icon: icon,
        updated_at: now
      });
    }
  }
}

function handlePlanSave_(ss, req) {
  var month = normalizeMonth_(req.month);
  if (!month) throw makeError_('VALIDATION', 'month (YYYY-MM) is required');
  var allocations = req.allocations;
  if (!Array.isArray(allocations)) throw makeError_('VALIDATION', 'allocations must be a list');

  writeMonthTargets_(ss, month, allocations);

  if (req.savings_amount !== undefined) {
    var amt = typeof req.savings_amount === 'number' ? req.savings_amount : parseAmount_(String(req.savings_amount === undefined || req.savings_amount === null ? '' : req.savings_amount));
    if (!isFinite(amt) || amt < 0) throw makeError_('VALIDATION', 'savings_amount must be 0 or greater');
    var plan = currentPlanOrDefault_(ss, month);
    plan.savings_amount = roundCents_(amt);
    plan.updated_at = nowIso_();
    writeMonthPlan_(ss, plan);
  }
  if (req.income_mode !== undefined) {
    var mode = String(req.income_mode || 'actual').trim() === 'custom' ? 'custom' : 'actual';
    var incomePlan = currentPlanOrDefault_(ss, month);
    incomePlan.income_mode = mode;
    if (mode === 'custom') {
      var customAmt = typeof req.custom_amount === 'number' ? req.custom_amount : parseAmount_(String(req.custom_amount === undefined || req.custom_amount === null ? '' : req.custom_amount));
      if (!isFinite(customAmt) || customAmt < 0) throw makeError_('VALIDATION', 'custom_amount must be 0 or greater');
      incomePlan.custom_amount = roundCents_(customAmt);
    }
    incomePlan.updated_at = nowIso_();
    writeMonthPlan_(ss, incomePlan);
  }
  return handleBudgetGet_(ss, { month: month });
}
