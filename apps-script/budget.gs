/**
 * Family Budget (Simple) — Core Budget & Transaction Actions
 * Actions: budget.get, tx.add, tx.update, tx.delete, target.save,
 *          rule.add, fund.save, fund.adjust, fund.delete (v2),
 *          tx.split, surplus.sweep (v3), FundMoves ledger (v5)
 *
 * v3 conventions (existing Transactions columns, 100% backward compatible):
 *   - Income rows: category "Income", excluded = false. Never counted as spending.
 *   - Excluded / reimbursed rows: excluded = true (row kept, so CSV dedupe still works).
 *   - Split rows: Part 1 keeps the original row + original dedupe_key; Part 2 is a new
 *     row whose dedupe_key = <original dedupe_key> + ":split2" (or "split:<tx_id>:2" for
 *     manual rows), so re-importing the same CSV still skips the original hash.
 *   - Surplus sweeps recorded in Settings.swept_months_json.
 *   - Fund deposits, sweeps, saved-amount edits, returns, and deletes write
 *     FundMoves rows. Month cells stay literal text such as 2026-12.
 *     Positive amounts take money from that month; negative amounts return it.
 *     Spending from a fund does not write a budget move.
 */

function handleBudgetGet_(ss, req) {
  var month = normalizeMonth_(req.month) || currentMonthMt_();
  var settings = readSettingsMap_(ss);
  var currency = settings.currency || 'USD';

  // 1. Resolve Targets (DEFAULT overlaid with month-specific overrides)
  var targetTable = readTable_(getTab_(ss, 'Targets'));
  var defaultsByCat = {};
  var overridesByCat = {};
  var defaultOrder = [];

  var overrideRowsByCat = {};
  for (var i = 0; i < targetTable.rows.length; i++) {
    var row = targetTable.rows[i];
    var m = formatSheetMonth_(row.month);
    var cat = String(row.category || '').trim();
    if (!cat) continue;
    var entry = {
      category: cat,
      target: roundCents_(row.target_amount),
      sort_order: Number(row.sort_order || 99),
      color: String(row.color || '#475569'),
      icon: String(row.icon || '')
    };
    if (m === 'DEFAULT') {
      defaultsByCat[cat] = entry;
      defaultOrder.push(cat);
    } else if (m === month) {
      var prevOverride = overrideRowsByCat[cat];
      if (!prevOverride || targetRowIsNewer_(row, prevOverride)) {
        overridesByCat[cat] = entry;
        overrideRowsByCat[cat] = row;
      }
    }
  }

  var bucketMap = {};
  var bucketList = [];
  var allCats = defaultOrder.slice();
  Object.keys(overridesByCat).forEach(function(c) {
    if (allCats.indexOf(c) === -1) allCats.push(c);
  });

  for (var j = 0; j < allCats.length; j++) {
    var catName = allCats[j];
    var meta = spendingCategoryMeta_(catName);
    var base = defaultsByCat[catName] || { category: catName, target: 0, sort_order: meta ? meta.sort_order : 99, color: meta ? meta.color : '#475569', icon: '' };
    var ov = overridesByCat[catName];
    var bucket = {
      category: catName,
      target: ov ? ov.target : base.target,
      has_month_override: !!ov,
      sort_order: ov && ov.sort_order ? ov.sort_order : base.sort_order,
      color: (ov && ov.color) ? ov.color : base.color,
      icon: (ov && ov.icon) ? ov.icon : base.icon,
      spent: 0,
      tx_count: 0
    };
    bucketMap[catName] = bucket;
    bucketList.push(bucket);
  }
  mergeCanonicalBuckets_(bucketMap, bucketList, defaultsByCat, overridesByCat);

  // 2. Read Transactions for selected month + collect available months
  var monthSet = {};
  monthSet[currentMonthMt_()] = true;
  monthSet[month] = true;

  overlayFundLinksOnTransactions_(ss);
  var txTable = readTable_(getTab_(ss, 'Transactions'));

  var monthTxs = [];
  var excludedCount = 0;
  var incomeTotal = 0;
  var incomeCount = 0;
  var fundLinks = readFundTxLinks_(ss);
  var fundLinkByTx = {};
  for (var fl = 0; fl < fundLinks.length; fl++) fundLinkByTx[fundLinks[fl].tx_id] = fundLinks[fl];

  for (var k = 0; k < txTable.rows.length; k++) {
    var tr = txTable.rows[k];
    var txDate = formatSheetDate_(tr.date);
    var txMonth = formatSheetMonth_(tr.month) || (txDate ? txDate.slice(0, 7) : '');
    if (txMonth && /^\d{4}-\d{2}$/.test(txMonth)) {
      monthSet[txMonth] = true;
    }
    if (txMonth !== month) continue;

    var isExcluded = isExcludedCell_(tr.excluded);
    var amt = roundCents_(tr.amount);
    var txCat = String(tr.category || 'Giving & Misc').trim() || 'Giving & Misc';
    var isIncome = isIncomeCategory_(txCat);
    var excludeReason = String(tr.exclude_reason || '');
    var isRefund = !isExcluded && isRefundReason_(excludeReason);
    var dedupeKey = String(tr.dedupe_key || '');
    var txObj = {
      tx_id: String(tr.tx_id || ''),
      date: txDate,
      month: txMonth,
      description: String(tr.description || ''),
      amount: amt,
      category: txCat,
      source: String(tr.source || 'manual'),
      excluded: isExcluded,
      exclude_reason: excludeReason,
      type: isIncome ? 'income' : (isRefund ? 'refund' : 'expense'),
      is_split: dedupeKey.indexOf(':split') !== -1 || dedupeKey.indexOf('split:') === 0,
      direction: txDirectionFromKey_(dedupeKey),
      fund_id: fundLinkByTx[String(tr.tx_id || '')] ? fundLinkByTx[String(tr.tx_id || '')].fund_id : '',
      created_at: String(tr.created_at || ''),
      updated_at: String(tr.updated_at || '')
    };
    monthTxs.push(txObj);

    if (isExcluded) {
      excludedCount++;
      continue;
    }
    if (isIncome) {
      incomeTotal = roundCents_(incomeTotal + amt);
      incomeCount++;
      continue;
    }

    if (!bucketMap[txCat]) {
      var extraMeta = spendingCategoryMeta_(txCat);
      var extra = {
        category: txCat,
        target: 0,
        has_month_override: false,
        sort_order: extraMeta ? extraMeta.sort_order : 99,
        color: extraMeta ? extraMeta.color : '#64748b',
        icon: '',
        spent: 0,
        tx_count: 0
      };
      bucketMap[txCat] = extra;
      bucketList.push(extra);
    }
    bucketMap[txCat].spent = roundCents_(bucketMap[txCat].spent + (isRefund ? -amt : amt));
    bucketMap[txCat].tx_count += 1;
  }

  // Sort buckets by sort_order, compute left & pct
  bucketList.sort(function(a, b) {
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
    return a.category.localeCompare(b.category);
  });

  var totalTarget = 0;
  var totalSpent = 0;
  for (var b = 0; b < bucketList.length; b++) {
    var bk = bucketList[b];
    bk.left = roundCents_(bk.target - bk.spent);
    bk.pct = bk.target > 0 ? Math.round((bk.spent / bk.target) * 1000) / 10 : (bk.spent > 0 ? 100 : 0);
    totalTarget = roundCents_(totalTarget + bk.target);
    totalSpent = roundCents_(totalSpent + bk.spent);
  }

  // Sort transactions newest-first by date, then created_at desc
  monthTxs.sort(function(a, b) {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    if (a.created_at !== b.created_at) return a.created_at < b.created_at ? 1 : -1;
    return a.tx_id < b.tx_id ? 1 : -1;
  });

  var availableMonths = Object.keys(monthSet).sort();

  var unspentBudget = Math.max(0, roundCents_(totalTarget - totalSpent));
  var netSurplus = roundCents_(incomeTotal - totalSpent);
  var monthSweep = summarizeSweeps_(readSweeps_(ss), month);
  var fundSavings = monthFundBudgetTotal_(ss, month);

  var payload = {
    month: month,
    currency: currency,
    fund_savings: fundSavings,
    ledger_sweep_total: monthFundKindTotal_(ss, month, 'sweep'),
    summary: {
      total_target: totalTarget,
      total_spent: totalSpent,
      left_to_spend: roundCents_(totalTarget - totalSpent),
      pct_spent: totalTarget > 0 ? Math.round((totalSpent / totalTarget) * 1000) / 10 : (totalSpent > 0 ? 100 : 0),
      income_total: incomeTotal,
      income_count: incomeCount,
      spent_total: totalSpent,
      net_surplus: netSurplus,
      unspent_budget: unspentBudget,
      sweep_available: 0
    },
    income_total: incomeTotal,
    spent_total: totalSpent,
    net_surplus: netSurplus,
    unspent_budget: unspentBudget,
    month_sweep: monthSweep,
    swept_months: sweptMonthKeys_(readSweeps_(ss)),
    buckets: bucketList,
    transactions: monthTxs,
    excluded_count: excludedCount,
    available_months: availableMonths,
    sinking_funds: readSinkingFunds_(ss).map(publicFund_),
    today: todayMt_()
  };
  payload = attachMonthIncome_(ss, payload);
  payload = attachSavingsToBudget_(ss, payload);
  return attachCategoryReview_(ss, payload);
}

function handleTxAdd_(ss, req) {
  var amt = roundCents_(req.amount);
  if (!isFinite(amt) || amt <= 0) {
    throw makeError_('VALIDATION', 'Amount must be greater than 0');
  }
  var category = String(req.category || '').trim();
  var wantsIncome = String(req.type || req.kind || '').trim().toLowerCase() === 'income' || isIncomeCategory_(category);
  if (wantsIncome) category = INCOME_CATEGORY_NAME_;
  if (!category) {
    throw makeError_('VALIDATION', 'Category is required');
  }
  var date = normalizeDate_(req.date) || todayMt_();
  var month = date.slice(0, 7);
  var description = String(req.description || '').trim() || category;
  var now = nowIso_();
  var txId = 'tx_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);

  var sheet = getTab_(ss, 'Transactions');
  writeTransactionRow_(sheet, sheet.getLastRow() + 1, [
    txId, date, month, description, amt, category, 'manual', '', false, '', now, now
  ]);

  return {
    transaction: {
      tx_id: txId,
      date: date,
      month: month,
      description: description,
      amount: amt,
      category: category,
      source: 'manual',
      excluded: false,
      type: wantsIncome ? 'income' : 'expense',
      created_at: now,
      updated_at: now
    }
  };
}

function handleTxUpdate_(ss, req) {
  var txId = String(req.tx_id || '').trim();
  if (!txId) throw makeError_('VALIDATION', 'tx_id is required');

  var sheet = getTab_(ss, 'Transactions');
  var table = readTable_(sheet);
  var found = null;
  for (var i = 0; i < table.rows.length; i++) {
    if (String(table.rows[i].tx_id) === txId) {
      found = table.rows[i];
      break;
    }
  }
  if (!found) throw makeError_('NOT_FOUND', 'Transaction not found: ' + txId);

  var date = req.date !== undefined ? (normalizeDate_(req.date) || formatSheetDate_(found.date)) : formatSheetDate_(found.date);
  var month = date.slice(0, 7);
  var description = req.description !== undefined ? (String(req.description).trim() || String(found.description)) : String(found.description);
  var amount = req.amount !== undefined ? roundCents_(req.amount) : roundCents_(found.amount);
  if (!isFinite(amount) || amount <= 0) {
    throw makeError_('VALIDATION', 'Amount must be greater than 0');
  }
  var requestedFundId = req.fund_id !== undefined ? String(req.fund_id || '').trim() : null;
  var existingLink = findFundTxLink_(readFundTxLinks_(ss), txId);
  var category = req.category !== undefined ? String(req.category).trim() : String(found.category);
  var requestedType = String(req.type || '').trim().toLowerCase();
  if (requestedType === 'income') category = INCOME_CATEGORY_NAME_;
  if (requestedType === 'expense' && isIncomeCategory_(category)) {
    category = req.category !== undefined ? String(req.category).trim() : '';
    if (!category || isIncomeCategory_(category) || category.toLowerCase() === 'excluded') {
      throw makeError_('VALIDATION', 'Choose a spending category for this expense');
    }
  }
  if (isIncomeCategory_(category)) category = INCOME_CATEGORY_NAME_;
  if (!category && !requestedFundId) throw makeError_('VALIDATION', 'Category cannot be empty');

  var wasExcluded = isExcludedCell_(found.excluded);
  var excluded = req.excluded !== undefined ? isTruthy_(req.excluded) : wasExcluded;
  var excludeReason = req.exclude_reason !== undefined ? String(req.exclude_reason) : String(found.exclude_reason || '');
  var markingRefund = isTruthy_(req.mark_refund) || isTruthy_(req.refund);
  if (markingRefund) {
    assertCanMarkRefund_(found, category);
    excluded = false;
    excludeReason = REFUND_REASON_;
    if (!category || category.toLowerCase() === 'excluded' || isIncomeCategory_(category)) {
      throw makeError_('VALIDATION', 'Choose a spending category for this refund');
    }
  } else if (req.excluded !== undefined) {
    if (excluded && !wasExcluded && req.exclude_reason === undefined) excludeReason = 'user_excluded';
    if (!excluded) {
      excludeReason = '';
      // Restoring an import-excluded inflow/transfer that has no real category.
      if (category.toLowerCase() === 'excluded') category = 'Giving & Misc';
    }
  } else if (isRefundReason_(excludeReason) && req.category !== undefined) {
    excluded = false;
  }

  if (requestedFundId) {
    var linkedFund = findFund_(readSinkingFunds_(ss), requestedFundId);
    if (!linkedFund) throw makeError_('NOT_FOUND', 'Sinking fund not found: ' + requestedFundId);
    if (!req.match_action) {
      var preview = previewFundMatch_(ss, found, requestedFundId);
      if (preview.needs_match_choice) {
        return {
          needs_match_choice: true,
          message: preview.message,
          candidates: preview.candidates,
          transaction: txRowToPublic_(found)
        };
      }
    }
    category = linkedFund.name;
    excluded = true;
    excludeReason = 'sinking_fund';
  } else if (existingLink && (req.category !== undefined || req.excluded !== undefined || req.fund_id !== undefined)) {
    var previousLink = existingLink;
    undoFundCategorization_(ss, txId, false);
    if (req.category === undefined) {
      category = previousLink.previous_category || String(found.category || 'Giving & Misc');
    }
    if (req.excluded === undefined) {
      excluded = previousLink.previous_excluded;
      excludeReason = previousLink.previous_reason || '';
    }
  }
  var now = nowIso_();

  writeTransactionRow_(sheet, found._row, [
    txId,
    date,
    month,
    description,
    amount,
    category,
    String(found.source || 'manual'),
    String(found.dedupe_key || ''),
    excluded,
    excludeReason,
    String(found.created_at || now),
    now
  ]);

  var result = {
    transaction: {
      tx_id: txId,
      date: date,
      month: month,
      description: description,
      amount: amount,
      category: category,
      source: String(found.source || 'manual'),
      excluded: excluded,
      exclude_reason: excludeReason,
      type: isIncomeCategory_(category) ? 'income' : (isRefundReason_(excludeReason) && !excluded ? 'refund' : 'expense'),
      fund_id: requestedFundId || '',
      created_at: String(found.created_at || now),
      updated_at: now
    }
  };

  if (!requestedFundId && req.category !== undefined && String(found.category || '') !== category) {
    recordCategoryEdit_(ss, txId, category);
  } else if (markingRefund) {
    recordCategoryEdit_(ss, txId, category);
  }

  if (requestedFundId) {
    var applied = applyFundCategorization_(ss, {
      tx_id: txId,
      date: date,
      month: month,
      amount: amount,
      category: String(found.category || ''),
      excluded: wasExcluded,
      exclude_reason: String(found.exclude_reason || ''),
      dedupe_key: String(found.dedupe_key || '')
    }, requestedFundId, {
      action: req.match_action,
      move_id: req.match_move_id,
      tx_id: req.match_tx_id
    });
    if (applied && applied.needs_match_choice) return applied;
    result.fund_categorized = true;
    result.fund_matched = !!applied.matched;
    result.fund_id = requestedFundId;
    result.transaction.fund_id = requestedFundId;
    result.transaction.excluded = true;
    result.transaction.exclude_reason = 'sinking_fund';
  }

  if (isTruthy_(req.remember_merchant)) {
    if (requestedFundId) throw makeError_('VALIDATION', 'Cannot remember a merchant as a sinking fund');
    var patternSource = String(req.merchant_pattern || '').trim() || description;
    var saved = saveMerchantRule_(ss, patternSource, category);
    result.rule_saved = true;
    result.merchant_pattern = saved.pattern;
    result.rule_category = category;
  }
  return result;
}

function handleTxDelete_(ss, req) {
  var txId = String(req.tx_id || '').trim();
  if (!txId) throw makeError_('VALIDATION', 'tx_id is required');

  var sheet = getTab_(ss, 'Transactions');
  var table = readTable_(sheet);
  for (var i = 0; i < table.rows.length; i++) {
    if (String(table.rows[i].tx_id) === txId) {
      undoFundCategorization_(ss, txId, false);
      sheet.deleteRow(table.rows[i]._row);
      return { deleted: true, tx_id: txId };
    }
  }
  throw makeError_('NOT_FOUND', 'Transaction not found: ' + txId);
}

function handleTargetSave_(ss, req) {
  var category = String(req.category || '').trim();
  if (!category) throw makeError_('VALIDATION', 'Category is required');
  var targetAmount = roundCents_(req.target_amount);
  if (!isFinite(targetAmount) || targetAmount < 0) {
    throw makeError_('VALIDATION', 'target_amount must be 0 or greater');
  }
  var scope = String(req.scope || 'default').toLowerCase();
  var monthKey = scope === 'month' ? (normalizeMonth_(req.month) || currentMonthMt_()) : 'DEFAULT';

  var sheet = getTab_(ss, 'Targets');
  var table = readTable_(sheet);
  var existing = null;
  var defaultMeta = null;

  for (var i = 0; i < table.rows.length; i++) {
    var r = table.rows[i];
    if (String(r.category).trim() === category) {
      var rowMonth = formatSheetMonth_(r.month);
      if (rowMonth === 'DEFAULT') defaultMeta = r;
      if (rowMonth === monthKey && (!existing || targetRowIsNewer_(r, existing))) existing = r;
    }
  }

  var now = nowIso_();
  var meta = spendingCategoryMeta_(category);
  var sortOrder = meta ? meta.sort_order : (existing ? Number(existing.sort_order || 99) : (defaultMeta ? Number(defaultMeta.sort_order || 99) : table.rows.length + 1));
  var color = existing ? String(existing.color || (meta && meta.color) || '#475569') : (defaultMeta ? String(defaultMeta.color || (meta && meta.color) || '#475569') : ((meta && meta.color) || '#475569'));
  var icon = existing ? String(existing.icon || '') : (defaultMeta ? String(defaultMeta.icon || '') : '');
  var values = [monthKey, category, targetAmount, sortOrder, color, icon, now];

  if (existing) {
    writeTargetRow_(sheet, existing._row, values);
  } else {
    writeTargetRow_(sheet, sheet.getLastRow() + 1, values);
  }

  return {
    saved: true,
    scope: scope,
    month: monthKey,
    category: category,
    target_amount: targetAmount
  };
}

function normalizeMonth_(val) {
  var s = formatSheetMonth_(val);
  return /^\d{4}-\d{2}$/.test(s) ? s : '';
}

function targetRowIsNewer_(candidate, current) {
  var candidateAt = sheetTimestamp_(candidate && candidate.updated_at);
  var currentAt = sheetTimestamp_(current && current.updated_at);
  if (candidateAt !== currentAt) return candidateAt > currentAt;
  return Number(candidate && candidate._row || 0) >= Number(current && current._row || 0);
}

function writeTargetRow_(sheet, rowIndex, values) {
  keepMonthText_(sheet, rowIndex, 1, 1);
  sheet.getRange(rowIndex, 1, 1, 7).setValues([values]);
}

function writeTransactionRow_(sheet, rowIndex, values) {
  keepMonthText_(sheet, rowIndex, 3, 1);
  sheet.getRange(rowIndex, 1, 1, 12).setValues([values]);
}

function normalizeDate_(val) {
  var s = String(val || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  var m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) {
    var yr = m[3].length === 2 ? '20' + m[3] : m[3];
    var mo = ('0' + m[1]).slice(-2);
    var dy = ('0' + m[2]).slice(-2);
    return yr + '-' + mo + '-' + dy;
  }
  return '';
}

// ── v2: Merchant rules ("Remember this merchant") ───────────────────────────

function isTruthy_(v) {
  if (v === true) return true;
  var s = String(v === undefined || v === null ? '' : v).trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes';
}

function escapeRegexLiteral_(text) {
  return String(text || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Turns a user merchant keyword into a safe, case-insensitive literal regex
 * (csv.gs evaluates rules with new RegExp(pattern, 'i'), so escaping makes it a substring match).
 */
function merchantPatternFromKeyword_(keyword) {
  var kw = String(keyword || '').replace(/s+/g, ' ').trim();
  if (!kw) throw makeError_('VALIDATION', 'Merchant pattern is required');
  if (kw.length > 80) kw = kw.slice(0, 80).trim();
  return escapeRegexLiteral_(kw);
}

function readCategoryRulesRaw_(ss) {
  if (REQUEST_CACHE_ && REQUEST_CACHE_.rules) return REQUEST_CACHE_.rules;
  var settings = readSettingsMap_(ss);
  var raw = settings.category_rules_json;
  if (!raw) {
    if (REQUEST_CACHE_) REQUEST_CACHE_.rules = [];
    return [];
  }
  try {
    var parsed = JSON.parse(raw);
    var rules = Array.isArray(parsed) ? parsed : [];
    if (REQUEST_CACHE_) REQUEST_CACHE_.rules = rules;
    return rules;
  } catch (e) {
    throw makeError_('CONFIG', 'Settings category_rules_json is not valid JSON; fix it in the Sheet before saving rules');
  }
}

function writeCategoryRulesRaw_(ss, rules) {
  var sheet = getTab_(ss, 'Settings');
  var table = readTable_(sheet);
  var json = JSON.stringify(rules);
  var now = nowIso_();
  for (var i = 0; i < table.rows.length; i++) {
    if (String(table.rows[i].key || '').trim() === 'category_rules_json') {
      sheet.getRange(table.rows[i]._row, 2, 1, 2).setValues([[json, now]]);
      return;
    }
  }
  sheet.appendRow(['category_rules_json', json, now]);
}

/**
 * Saves a learned merchant rule. Learned rules are inserted right after the leading
 * exclusion rules (so card payoffs / transfers / reimbursements still win) and before
 * all generic category rules (so the user's choice takes priority).
 * An identical existing non-exclusion pattern is updated (category changed) and moved
 * to the learned position instead of being duplicated.
 */
function saveMerchantRule_(ss, keyword, category) {
  var cat = String(category || '').trim();
  if (!cat) throw makeError_('VALIDATION', 'Category is required');
  if (cat.toLowerCase() === 'excluded') throw makeError_('VALIDATION', 'Cannot remember a merchant as Excluded');
  if (isIncomeCategory_(cat)) throw makeError_('VALIDATION', 'Cannot remember a merchant as Income');
  var pattern = merchantPatternFromKeyword_(keyword);
  var rules = readCategoryRulesRaw_(ss);

  var existingIdx = -1;
  for (var i = 0; i < rules.length; i++) {
    if (rules[i] && String(rules[i].pattern) === pattern && !rules[i].exclude) {
      existingIdx = i;
      break;
    }
  }
  var rule;
  if (existingIdx !== -1) {
    rule = rules[existingIdx];
    rules.splice(existingIdx, 1);
  } else {
    rule = {};
  }
  rule.pattern = pattern;
  rule.category = cat;
  rule.learned = true;

  var insertAt = 0;
  while (insertAt < rules.length && rules[insertAt] && rules[insertAt].exclude) insertAt++;
  rules.splice(insertAt, 0, rule);
  writeCategoryRulesRaw_(ss, rules);
  return { pattern: pattern, category: cat, updated_existing: existingIdx !== -1 };
}

function handleRuleAdd_(ss, req) {
  var keyword = String(req.pattern || req.merchant_pattern || '').trim();
  var category = String(req.category || '').trim();
  var saved = saveMerchantRule_(ss, keyword, category);
  return {
    rule_saved: true,
    merchant_pattern: saved.pattern,
    pattern: saved.pattern,
    category: saved.category,
    updated_existing: saved.updated_existing
  };
}

// ── v2: Sinking Funds ───────────────────────────────────────────────────────

var SINKING_HEADERS_ = ['id', 'name', 'goal_amount', 'saved_amount', 'monthly_target', 'target_date', 'icon', 'updated_at', 'account_id'];

function getSinkingSheet_(ss, createIfMissing) {
  var sheet = ss.getSheetByName('SinkingFunds');
  if (!sheet && createIfMissing) {
    sheet = ss.insertSheet('SinkingFunds');
    sheet.getRange(1, 1, 1, SINKING_HEADERS_.length).setValues([SINKING_HEADERS_]);
  }
  return sheet;
}

function fundNumber_(v) {
  if (v === '' || v === null || v === undefined) return 0;
  var n = typeof v === 'number' ? v : parseAmount_(String(v));
  return isFinite(n) ? roundCents_(n) : 0;
}

function linkedSavingsAccountId_(val) {
  var id = String(val || '').trim();
  if (!id) return '';
  return savingsAccountById_(id) ? id : '';
}

function fundRowToObj_(r) {
  var targetDate = r.target_date;
  if (isSheetDate_(targetDate) || typeof targetDate === 'number') {
    targetDate = formatSheetDate_(targetDate);
  }
  targetDate = String(targetDate || '').trim();
  var goal = fundNumber_(r.goal_amount);
  var saved = Math.max(0, fundNumber_(r.saved_amount));
  return {
    id: String(r.id || '').trim(),
    name: String(r.name || '').trim(),
    goal_amount: goal,
    saved_amount: saved,
    monthly_target: fundNumber_(r.monthly_target),
    target_date: targetDate,
    icon: String(r.icon || '').trim(),
    account_id: linkedSavingsAccountId_(r.account_id),
    updated_at: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at || ''),
    pct: goal > 0 ? Math.min(100, Math.round((saved / goal) * 1000) / 10) : 0
  };
}

function readSinkingFunds_(ss) {
  var sheet = getSinkingSheet_(ss, false);
  if (!sheet) return [];
  var table = readTable_(sheet);
  var out = [];
  for (var i = 0; i < table.rows.length; i++) {
    var obj = fundRowToObj_(table.rows[i]);
    if (!obj.id && !obj.name) continue; // skip empty rows
    obj._row = table.rows[i]._row;
    out.push(obj);
  }
  return out;
}

function publicFund_(f) {
  var o = {};
  for (var k in f) {
    if (k !== '_row' && Object.prototype.hasOwnProperty.call(f, k)) o[k] = f[k];
  }
  return o;
}

function findFund_(funds, id) {
  for (var i = 0; i < funds.length; i++) {
    if (funds[i].id === id) return funds[i];
  }
  return null;
}

function parseNonNegative_(val, fieldName) {
  if (val === '' || val === undefined || val === null) return 0;
  var n = typeof val === 'number' ? val : parseAmount_(String(val));
  if (!isFinite(n) || n < 0) throw makeError_('VALIDATION', fieldName + ' must be 0 or greater');
  return roundCents_(n);
}

function normalizeTargetDate_(val) {
  var s = String(val || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}$/.test(s)) return s;
  var d = normalizeDate_(s);
  if (!d) throw makeError_('VALIDATION', 'target_date must be YYYY-MM-DD or empty');
  return d;
}

function writeFundRow_(sheet, rowIndex, f) {
  if (sheet.getLastColumn() < 9) {
    sheet.getRange(1, 9, 1, 1).setValues([['account_id']]);
  }
  sheet.getRange(rowIndex, 1, 1, 9).setValues([[
    f.id, f.name, f.goal_amount, f.saved_amount, f.monthly_target, f.target_date, f.icon, f.updated_at, f.account_id || ''
  ]]);
}

function handleFundSave_(ss, req) {
  var month = requireFundMonth_(req);
  var sheet = getSinkingSheet_(ss, true);
  ensureSinkingAccountColumn_(ss);
  sheet = getSinkingSheet_(ss, true);
  var funds = readSinkingFunds_(ss);
  var id = String(req.id || '').trim();
  var existing = id ? findFund_(funds, id) : null;
  var now = nowIso_();

  var name = req.name !== undefined ? String(req.name || '').trim() : (existing ? existing.name : '');
  if (!name) throw makeError_('VALIDATION', 'Fund name is required');
  if (name.length > 60) name = name.slice(0, 60);

  var previousSaved = existing ? existing.saved_amount : 0;
  var alreadyInSavings = !existing && (isTruthy_(req.already_in_savings) || isTruthy_(req.from_savings));
  var fund = {
    id: existing ? existing.id : 'sf-' + Utilities.getUuid().replace(/-/g, '').slice(0, 8),
    name: name,
    goal_amount: req.goal_amount !== undefined ? parseNonNegative_(req.goal_amount, 'goal_amount') : (existing ? existing.goal_amount : 0),
    saved_amount: req.saved_amount !== undefined ? parseNonNegative_(req.saved_amount, 'saved_amount') : previousSaved,
    monthly_target: req.monthly_target !== undefined ? parseNonNegative_(req.monthly_target, 'monthly_target') : (existing ? existing.monthly_target : 0),
    target_date: req.target_date !== undefined ? normalizeTargetDate_(req.target_date) : (existing ? existing.target_date : ''),
    icon: req.icon !== undefined ? String(req.icon || '').trim().slice(0, 20) : (existing ? existing.icon : 'piggy'),
    account_id: req.account_id !== undefined ? normalizeAccountId_(req.account_id) : (existing ? (existing.account_id || '') : ''),
    updated_at: now
  };
  if (!fund.icon) fund.icon = 'piggy';

  var delta = roundCents_(fund.saved_amount - previousSaved);
  if (delta > 0 && !alreadyInSavings) assertMonthCanFund_(ss, month, delta);

  if (existing) {
    writeFundRow_(sheet, existing._row, fund);
  } else {
    writeFundRow_(sheet, sheet.getLastRow() + 1, fund);
  }
  if (delta < 0) {
    recordFundSavedDecrease_(ss, month, fund, roundCents_(-delta), existing ? 'save' : 'create');
  } else if (delta !== 0 && !alreadyInSavings) {
    appendFundMove_(ss, month, fund.id, delta, existing ? 'save' : 'create');
  }
  fund.pct = fund.goal_amount > 0 ? Math.min(100, Math.round((fund.saved_amount / fund.goal_amount) * 1000) / 10) : 0;
  return {
    saved: true,
    created: !existing,
    already_in_savings: alreadyInSavings && fund.saved_amount > 0,
    fund: fund,
    sinking_funds: readSinkingFunds_(ss).map(publicFund_),
    month: month
  };
}

function resolveFundAdjustKind_(req, delta) {
  var kind = String(req.kind || req.mode || '').trim().toLowerCase();
  if (kind === 'deposit' || kind === 'spend' || kind === 'return') return kind;
  if (delta > 0) return 'deposit';
  if (delta < 0) return 'spend';
  return '';
}

function handleFundAdjust_(ss, req) {
  var id = String(req.id || '').trim();
  if (!id) throw makeError_('VALIDATION', 'id is required');
  var rawAmount = req.amount !== undefined ? req.amount : req.delta;
  var parsed = typeof rawAmount === 'number' ? rawAmount : parseAmount_(String(rawAmount === undefined || rawAmount === null ? '' : rawAmount));
  if (!isFinite(parsed) || parsed === 0) throw makeError_('VALIDATION', 'amount must be a non-zero number');
  var kind = resolveFundAdjustKind_(req, parsed);
  var amount = roundCents_(Math.abs(parsed));
  if (!(amount > 0) || !kind) throw makeError_('VALIDATION', 'amount must be greater than 0');

  var sheet = getSinkingSheet_(ss, false);
  if (!sheet) throw makeError_('NOT_FOUND', 'Sinking fund not found: ' + id);
  var fund = findFund_(readSinkingFunds_(ss), id);
  if (!fund) throw makeError_('NOT_FOUND', 'Sinking fund not found: ' + id);

  var month = '';
  if (kind === 'deposit' || kind === 'return') month = requireFundMonth_(req);

  if (kind === 'deposit') {
    assertMonthCanFund_(ss, month, amount);
    fund.saved_amount = roundCents_(fund.saved_amount + amount);
    if (fund.account_id) {
      appendFundMoveV2_(ss, month, fund.id, amount, 'deposit', {
        status: 'pending',
        account_id: fund.account_id
      });
    } else {
      appendFundMove_(ss, month, fund.id, amount, 'deposit');
    }
  } else if (kind === 'return') {
    if (amount - fund.saved_amount > 0.001) {
      throw makeError_('VALIDATION', fund.name + ' has only ' + formatMoneyPlain_(fund.saved_amount) + ' saved.');
    }
    fund.saved_amount = roundCents_(fund.saved_amount - amount);
    recordFundSavedDecrease_(ss, month, fund, amount, 'return');
  } else {
    if (amount - fund.saved_amount > 0.001) {
      throw makeError_('VALIDATION', fund.name + ' has only ' + formatMoneyPlain_(fund.saved_amount) + ' saved.');
    }
    fund.saved_amount = roundCents_(fund.saved_amount - amount);
  }

  fund.updated_at = nowIso_();
  writeFundRow_(sheet, fund._row, fund);
  fund.pct = fund.goal_amount > 0 ? Math.min(100, Math.round((fund.saved_amount / fund.goal_amount) * 1000) / 10) : 0;
  return {
    adjusted: true,
    kind: kind,
    month: month,
    delta: kind === 'deposit' ? amount : -amount,
    fund: publicFund_(fund),
    sinking_funds: readSinkingFunds_(ss).map(publicFund_)
  };
}

function handleFundDelete_(ss, req) {
  var month = requireFundMonth_(req);
  var id = String(req.id || '').trim();
  if (!id) throw makeError_('VALIDATION', 'id is required');
  var sheet = getSinkingSheet_(ss, false);
  var fund = sheet ? findFund_(readSinkingFunds_(ss), id) : null;
  if (!fund) throw makeError_('NOT_FOUND', 'Sinking fund not found: ' + id);
  var saved = roundCents_(fund.saved_amount);
  var monthNet = roundCents_(Math.max(0, fundMonthBudgetNet_(ss, fund.id, month)));
  var returned = roundCents_(Math.min(saved, monthNet));
  var historical = roundCents_(Math.max(0, saved - returned));
  releasePendingFundAmount_(ss, fund.id, saved, month);
  var monthNetAfterPending = roundCents_(Math.max(0, fundMonthBudgetNet_(ss, fund.id, month)));
  var returnedAfterPending = roundCents_(Math.min(saved, monthNetAfterPending));
  if (returnedAfterPending > 0) appendFundMove_(ss, month, fund.id, -returnedAfterPending, 'delete');
  sheet.deleteRow(fund._row);
  return {
    deleted: true,
    id: id,
    returned: returned,
    historical: historical,
    month: month,
    sinking_funds: readSinkingFunds_(ss).map(publicFund_)
  };
}

function fundMonthBudgetNet_(ss, fundId, month) {
  var moves = readFundMoves_(ss);
  var total = 0;
  for (var i = 0; i < moves.length; i++) {
    if (moves[i].fund_id !== fundId || moves[i].month !== month) continue;
    if (moves[i].kind === 'assign') continue;
    total = roundCents_(total + moves[i].amount);
  }
  return total;
}

function recordFundSavedDecrease_(ss, month, fund, amount, kind) {
  var remaining = roundCents_(amount);
  if (!(remaining > 0)) return 0;
  var released = 0;
  if (fund) {
    released = releasePendingFundAmount_(ss, fund.id, remaining, month);
    remaining = roundCents_(remaining - released);
  }
  if (remaining > 0) appendFundMove_(ss, month, fund.id, -remaining, kind);
  return released;
}

// ── FundMoves ledger: month budget <-> sinking funds ───────────────────────

var FUND_MOVE_HEADERS_ = ['id', 'month', 'fund_id', 'amount', 'kind', 'created_at'];

function getFundMovesSheet_(ss, createIfMissing) {
  var sheet = ss.getSheetByName('FundMoves');
  if (!sheet && createIfMissing) {
    sheet = ss.insertSheet('FundMoves');
    sheet.getRange(1, 1, 1, FUND_MOVE_HEADERS_.length).setValues([FUND_MOVE_HEADERS_]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function readFundMonth_(val) {
  var month = formatSheetMonth_(val);
  return /^\d{4}-\d{2}$/.test(month) ? month : '';
}

function requireFundMonth_(req) {
  var month = normalizeMonth_(req && req.month);
  if (!month) throw makeError_('VALIDATION', 'month (YYYY-MM) is required so the money comes from the month you are viewing');
  return month;
}

function formatMoneyPlain_(n) {
  var v = roundCents_(n);
  var sign = v < 0 ? '-' : '';
  var parts = Math.abs(v).toFixed(2).split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return sign + '$' + parts[0] + '.' + parts[1];
}

function assertCanMarkRefund_(row, category) {
  var reason = String(row.exclude_reason || '').trim().toLowerCase();
  var desc = String(row.description || '');
  var direction = txDirectionFromKey_(row.dedupe_key);
  if (reason === 'user_excluded') {
    throw makeError_('VALIDATION', 'This transaction was excluded by you. Restore it first if it should count.');
  }
  if (reason === 'card_payoff' || reason === 'internal_transfer' || reason === 'savings_investment' || reason === 'sinking_fund' || reason === 'loan_disbursement') {
    throw makeError_('VALIDATION', 'Card payments, transfers, savings moves, and loan deposits are not refunds');
  }
  if (isIncomeCategory_(row.category) || isIncomeCategory_(category)) {
    throw makeError_('VALIDATION', 'Income is not a refund');
  }
  if (looksLikeCashbackDesc_(desc)) {
    throw makeError_('VALIDATION', 'Cashback and rewards are not purchase refunds');
  }
  if (direction === 'out') {
    throw makeError_('VALIDATION', 'Only an incoming credit can be marked as a refund');
  }
  if (!canMarkRefundRow_({
    tx_id: row.tx_id,
    description: row.description,
    amount: row.amount,
    category: row.category,
    excluded: row.excluded,
    exclude_reason: row.exclude_reason,
    dedupe_key: row.dedupe_key,
    direction: direction
  })) {
    throw makeError_('VALIDATION', 'Only a genuine incoming purchase refund can be marked as a refund');
  }
  if (!category || !isSpendingCategory_(category)) {
    throw makeError_('VALIDATION', 'Choose a spending category for this refund');
  }
}

function monthAvailableToSpend_(ss, month) {
  return roundCents_(handleBudgetGet_(ss, { month: month }).summary.left_to_spend);
}

function assertMonthCanFund_(ss, month, amount) {
  var available = monthAvailableToSpend_(ss, month);
  if (roundCents_(amount) - available > 0.001) {
    throw makeError_(
      'VALIDATION',
      month + ' has ' + formatMoneyPlain_(available) + ' available to spend. This would take ' + formatMoneyPlain_(amount) + ' from that month.'
    );
  }
}

function appendFundMove_(ss, month, fundId, amount, kind) {
  var sheet = getFundMovesSheet_(ss, true);
  var row = sheet.getLastRow() + 1;
  var id = 'fm-' + Utilities.getUuid().replace(/-/g, '').slice(0, 10);
  sheet.getRange(row, 2, 1, 1).setNumberFormat('@');
  sheet.getRange(row, 1, 1, 6).setValues([[
    id, month, fundId, roundCents_(amount), kind, nowIso_()
  ]]);
}

function readFundMoves_(ss) {
  var sheet = getFundMovesSheet_(ss, false);
  if (!sheet) return [];
  var table = readTable_(sheet);
  var out = [];
  for (var i = 0; i < table.rows.length; i++) {
    var row = table.rows[i];
    var month = readFundMonth_(row.month);
    if (!month) continue;
    out.push({
      id: String(row.id || ''),
      month: month,
      fund_id: String(row.fund_id || ''),
      amount: roundCents_(row.amount),
      kind: String(row.kind || ''),
      created_at: String(row.created_at || '')
    });
  }
  return out;
}

function monthFundBudgetTotal_(ss, month) {
  var moves = readFundMoves_(ss);
  var total = 0;
  for (var i = 0; i < moves.length; i++) {
    if (moves[i].month !== month) continue;
    if (moves[i].kind === 'assign') continue;
    total = roundCents_(total + moves[i].amount);
  }
  return total;
}

function monthFundKindTotal_(ss, month, kind) {
  var moves = readFundMoves_(ss);
  var total = 0;
  for (var i = 0; i < moves.length; i++) {
    if (moves[i].month === month && moves[i].kind === kind) total = roundCents_(total + moves[i].amount);
  }
  return total;
}

// ── v3: Income / excluded helpers ───────────────────────────────────────────

var INCOME_CATEGORY_NAME_ = 'Income';

function isIncomeCategory_(cat) {
  return String(cat || '').trim().toLowerCase() === 'income';
}

// Blank cells on older rows count as not excluded.
function isExcludedCell_(v) {
  if (v === true) return true;
  var s = String(v === undefined || v === null ? '' : v).trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes';
}

function findTxRow_(table, txId) {
  for (var i = 0; i < table.rows.length; i++) {
    if (String(table.rows[i].tx_id) === txId) return table.rows[i];
  }
  return null;
}

function txRowToPublic_(r) {
  var cat = String(r.category || '').trim();
  var key = String(r.dedupe_key || '');
  var date = formatSheetDate_(r.date);
  return {
    tx_id: String(r.tx_id || ''),
    date: date,
    month: formatSheetMonth_(r.month) || (date ? date.slice(0, 7) : ''),
    description: String(r.description || ''),
    amount: roundCents_(r.amount),
    category: cat,
    source: String(r.source || 'manual'),
    excluded: isExcludedCell_(r.excluded),
    exclude_reason: String(r.exclude_reason || ''),
    type: isIncomeCategory_(cat) ? 'income' : 'expense',
    is_split: key.indexOf(':split') !== -1 || key.indexOf('split:') === 0
  };
}

// ── v3: Split across 2 categories ────────────────────────────────────────────

function handleTxSplit_(ss, req) {
  var txId = String(req.id || req.tx_id || '').trim();
  if (!txId) throw makeError_('VALIDATION', 'id is required');
  var cat1 = String(req.part1_category || '').trim();
  var cat2 = String(req.part2_category || '').trim();
  if (!cat1 || !cat2) throw makeError_('VALIDATION', 'part1_category and part2_category are required');
  if (isIncomeCategory_(cat1) || isIncomeCategory_(cat2) || cat1.toLowerCase() === 'excluded' || cat2.toLowerCase() === 'excluded') {
    throw makeError_('VALIDATION', 'Split categories must be spending categories');
  }

  var sheet = getTab_(ss, 'Transactions');
  var table = readTable_(sheet);
  var found = findTxRow_(table, txId);
  if (!found) throw makeError_('NOT_FOUND', 'Transaction not found: ' + txId);
  if (isIncomeCategory_(found.category)) throw makeError_('VALIDATION', 'Income rows cannot be split');

  var original = roundCents_(found.amount);
  var isRefund = !isExcludedCell_(found.excluded) && isRefundReason_(found.exclude_reason);
  var sign = original < 0 ? -1 : 1;
  var absOriginal = roundCents_(Math.abs(original));
  if (!(absOriginal > 0)) throw makeError_('VALIDATION', 'Only a non-zero transaction can be split');
  var rawPart1 = typeof req.part1_amount === 'number' ? req.part1_amount : parseAmount_(String(req.part1_amount === undefined || req.part1_amount === null ? '' : req.part1_amount));
  if (!isFinite(rawPart1)) throw makeError_('VALIDATION', 'part1_amount must be a number');
  var part1Abs = roundCents_(Math.abs(rawPart1));
  if (!(part1Abs > 0) || !(part1Abs < absOriginal)) {
    throw makeError_('VALIDATION', 'part1_amount must be greater than 0 and less than the original amount');
  }
  var part2Abs = roundCents_(absOriginal - part1Abs);
  var part1 = roundCents_(sign * part1Abs);
  var part2 = roundCents_(sign * part2Abs);
  if (Math.round(part1Abs * 100) + Math.round(part2Abs * 100) !== Math.round(absOriginal * 100) || !(part2Abs > 0)) {
    throw makeError_('VALIDATION', 'Split amounts must add up to the original amount');
  }
  if (Math.round((part1 + part2) * 100) !== Math.round(original * 100)) {
    throw makeError_('VALIDATION', 'Split amounts must add up to the original amount');
  }

  var origKey = String(found.dedupe_key || '').trim();
  var baseKey = origKey || ('split:' + txId);
  var existingKeys = {};
  for (var i = 0; i < table.rows.length; i++) {
    var k = String(table.rows[i].dedupe_key || '').trim();
    if (k) existingKeys[k] = true;
  }
  var part2Key = '';
  for (var n = 2; n < 1000; n++) {
    var candidate = baseKey + ':split' + n;
    if (!existingKeys[candidate]) { part2Key = candidate; break; }
  }
  // Part 1 keeps the original dedupe_key untouched (blank stays blank for manual rows).
  var part1Key = origKey;

  var date = formatSheetDate_(found.date);
  var month = formatSheetMonth_(found.month) || date.slice(0, 7);
  var desc = String(found.description || '');
  var source = String(found.source || 'manual');
  var now = nowIso_();
  var desc1 = req.part1_note !== undefined && String(req.part1_note).trim() ? String(req.part1_note).trim() : desc;
  var desc2 = req.part2_note !== undefined && String(req.part2_note).trim() ? String(req.part2_note).trim() : desc;
  var txId2 = 'tx_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);

  var excludeReason = isRefund ? REFUND_REASON_ : '';
  var splitType = isRefund ? 'refund' : 'expense';
  writeTransactionRow_(sheet, found._row, [
    txId, date, month, desc1, part1, cat1, source, part1Key, false, excludeReason, String(found.created_at || now), now
  ]);
  writeTransactionRow_(sheet, sheet.getLastRow() + 1, [
    txId2, date, month, desc2, part2, cat2, source, part2Key, false, excludeReason, now, now
  ]);

  var part1Obj = { tx_id: txId, date: date, month: month, description: desc1, amount: part1, category: cat1, source: source, excluded: false, exclude_reason: excludeReason, type: splitType, is_split: true };
  var part2Obj = { tx_id: txId2, date: date, month: month, description: desc2, amount: part2, category: cat2, source: source, excluded: false, exclude_reason: excludeReason, type: splitType, is_split: true };
  return {
    split: true,
    original_amount: original,
    part1: part1Obj,
    part2: part2Obj,
    transactions: [part1Obj, part2Obj]
  };
}

// ── v3: Month-end surplus sweep ─────────────────────────────────────────────

function readSweeps_(ss) {
  var settings = readSettingsMap_(ss);
  var raw = settings.swept_months_json;
  if (!raw) return [];
  try {
    var parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function writeSweeps_(ss, sweeps) {
  var sheet = getTab_(ss, 'Settings');
  var table = readTable_(sheet);
  var json = JSON.stringify(sweeps);
  var now = nowIso_();
  for (var i = 0; i < table.rows.length; i++) {
    if (String(table.rows[i].key || '').trim() === 'swept_months_json') {
      sheet.getRange(table.rows[i]._row, 2, 1, 2).setValues([[json, now]]);
      return;
    }
  }
  sheet.appendRow(['swept_months_json', json, now]);
}

function summarizeSweeps_(sweeps, month) {
  var total = 0;
  var count = 0;
  var last = '';
  var allocations = [];
  for (var i = 0; i < sweeps.length; i++) {
    var sw = sweeps[i];
    if (!sw || String(sw.month) !== month) continue;
    count++;
    total = roundCents_(total + Number(sw.total || 0));
    last = String(sw.swept_at || last);
    var allocs = Array.isArray(sw.allocations) ? sw.allocations : [];
    for (var a = 0; a < allocs.length; a++) allocations.push(allocs[a]);
  }
  return { month: month, swept: count > 0, total: total, count: count, last_swept_at: last, allocations: allocations };
}

function sweptMonthKeys_(sweeps) {
  var seen = {};
  var out = [];
  for (var i = 0; i < sweeps.length; i++) {
    var m = sweeps[i] && String(sweeps[i].month || '');
    if (m && !seen[m]) { seen[m] = true; out.push(m); }
  }
  return out.sort();
}

function handleSurplusSweep_(ss, req) {
  var month = normalizeMonth_(req.month);
  if (!month) throw makeError_('VALIDATION', 'month (YYYY-MM) is required');
  var allocations = req.allocations;
  if (!Array.isArray(allocations) || !allocations.length) {
    throw makeError_('VALIDATION', 'allocations must be a non-empty list of { fund_id, amount }');
  }
  var sheet = getSinkingSheet_(ss, false);
  if (!sheet) throw makeError_('NOT_FOUND', 'SinkingFunds tab not found');
  var funds = readSinkingFunds_(ss);

  // Validate everything before writing anything.
  var merged = [];
  var byId = {};
  for (var i = 0; i < allocations.length; i++) {
    var a = allocations[i] || {};
    var fid = String(a.fund_id || a.id || '').trim();
    if (!fid) throw makeError_('VALIDATION', 'Each allocation needs a fund_id');
    var amt = typeof a.amount === 'number' ? a.amount : parseAmount_(String(a.amount === undefined || a.amount === null ? '' : a.amount));
    if (!isFinite(amt) || !(roundCents_(amt) > 0)) throw makeError_('VALIDATION', 'Each allocation amount must be greater than 0');
    if (!findFund_(funds, fid)) throw makeError_('NOT_FOUND', 'Sinking fund not found: ' + fid);
    if (byId[fid] !== undefined) {
      merged[byId[fid]].amount = roundCents_(merged[byId[fid]].amount + amt);
    } else {
      byId[fid] = merged.length;
      merged.push({ fund_id: fid, amount: roundCents_(amt) });
    }
  }

  var now = nowIso_();
  var total = 0;
  for (var m = 0; m < merged.length; m++) {
    total = roundCents_(total + merged[m].amount);
  }

  var budget = handleBudgetGet_(ss, { month: month });
  var sweepAvailable = roundCents_(budget.summary.sweep_available);
  if (total - sweepAvailable > 0.001) {
    throw makeError_(
      'VALIDATION',
      month + ' has ' + formatMoneyPlain_(sweepAvailable) + ' available to sweep. This sweep would take ' + formatMoneyPlain_(total) + ' from that month.'
    );
  }

  for (var w = 0; w < merged.length; w++) {
    var fund = findFund_(funds, merged[w].fund_id);
    fund.saved_amount = roundCents_(Math.max(0, fund.saved_amount) + merged[w].amount);
    fund.updated_at = now;
    writeFundRow_(sheet, fund._row, fund);
    if (fund.account_id) {
      appendFundMoveV2_(ss, month, fund.id, merged[w].amount, 'sweep', {
        status: 'pending',
        account_id: fund.account_id
      });
    } else {
      appendFundMove_(ss, month, fund.id, merged[w].amount, 'sweep');
    }
  }

  var sweeps = readSweeps_(ss);
  sweeps.push({ month: month, total: total, allocations: merged, swept_at: now });
  writeSweeps_(ss, sweeps);

  return {
    swept: true,
    month: month,
    total: total,
    allocations: merged,
    sinking_funds: readSinkingFunds_(ss).map(publicFund_),
    month_sweep: summarizeSweeps_(sweeps, month)
  };
}
