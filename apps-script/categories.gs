/**
 * Family Budget — spending categories, review moves, refunds, and manual edits.
 *
 * New tabs created on first use (never delete existing tabs):
 *   TxCategoryEdits  — records a household category change so later review
 *                      moves and syncs leave that row alone.
 *   AppliedMoves     — idempotency keys for Review moves Apply.
 *
 * Transactions columns stay unchanged. Refunds keep a positive amount.
 * Direction stays in dedupe_key (inflow cents are positive). A counted
 * refund uses exclude_reason "refund", excluded=false, and a spending
 * category. It reduces that category's spent amount and is not income.
 */

var SPENDING_CATEGORIES_ = [
  { category: 'Groceries', sort_order: 1, color: '#15803d' },
  { category: 'Dining', sort_order: 2, color: '#b45309' },
  { category: 'Gas & Auto', sort_order: 3, color: '#2563eb' },
  { category: 'Bills & Home', sort_order: 4, color: '#7c3aed' },
  { category: 'Shopping & Family', sort_order: 5, color: '#db2777' },
  { category: 'Fun & Trips', sort_order: 6, color: '#0891b2' },
  { category: 'Giving & Misc', sort_order: 7, color: '#be123c' },
  { category: 'Medical', sort_order: 8, color: '#0f766e' },
  { category: 'Utilities', sort_order: 9, color: '#0369a1' },
  { category: 'Insurance', sort_order: 10, color: '#4f46e5' },
  { category: 'Debt', sort_order: 11, color: '#9f1239' },
  { category: 'Subscriptions', sort_order: 12, color: '#6d28d9' },
  { category: 'Clothing', sort_order: 13, color: '#c2410c' },
  { category: 'Gifts & Holidays', sort_order: 14, color: '#be185d' }
];

var NEW_CATEGORY_NAMES_ = [
  'Medical', 'Utilities', 'Insurance', 'Debt', 'Subscriptions', 'Clothing', 'Gifts & Holidays'
];

var TX_CATEGORY_EDIT_HEADERS_ = ['tx_id', 'category', 'updated_at'];
var APPLIED_MOVES_HEADERS_ = ['request_id', 'month', 'result_json', 'created_at'];

var REFUND_REASON_ = 'refund';
var NEEDS_REVIEW_PREFIX_ = 'needs review:';
var EXISTING_REFUND_REASON_ = 'needs review: card refund/credit (positive-only sheet; not subtracted from spending)';

var CASHBACK_DESC_RE_ = /\b(cashback|cash back|reward redemption|rewards?)\b/i;
var REFUND_DESC_RE_ = /\b(refund|reversal|returned merchandise|purchase return|credit voucher|merchandise return)\b/i;
var CARD_FEE_DESC_RE_ = /\b(annual fee|membership fee|card fee|late fee)\b/i;
var GIFT_CARD_DESC_RE_ = /\bgift\s*cards?\b/i;
var VEHICLE_GAS_RE_ = /\b(shell|chevron|exxon|mobil|bp|fuel|gas station|gasoline|circle k|speedway|pilot|love'?s)\b/i;

var NEW_CATEGORY_MATCHERS_ = [
  { category: 'Medical', clear: true, pattern: /\b(dental|dentist|orthodont|medical|doctor|hospital|clinic|urgent care|pharmacy|pediatric|optometr|vision center|cvs pharmacy|walgreens)\b/i },
  { category: 'Utilities', clear: true, pattern: /\b(city utilities|utilities|electric(ity)?|water bill|sewer|trash|garbage|internet|comcast|xfinity|spectrum|verizon fios|gas utility|natural gas|gas bill)\b/i },
  { category: 'Insurance', clear: true, pattern: /\b(insurance|geico|state farm|allstate|progressive|usaa insurance)\b/i },
  { category: 'Debt', clear: true, pattern: /\b(student loan|student loans|navient|nelnet|fedloan|loan payment|debt payment|personal loan)\b/i },
  { category: 'Subscriptions', clear: true, pattern: /\b(netflix|spotify|hulu|disney\+|disney plus|youtube premium|icloud|adobe|github|dropbox|domain renewal|subscription)\b/i },
  { category: 'Clothing', clear: true, pattern: /\b(clothing|shoe store|shoes|nike|old navy|nordstrom|gap|foot locker|uniqlo|h&m|ross dress)\b/i },
  { category: 'Gifts & Holidays', clear: true, pattern: /\b(gift shop|gifts|holiday|christmas|hanukkah|wrapping paper)\b/i }
];

var AMBIGUOUS_MATCHERS_ = [
  { category: 'Subscriptions', pattern: CARD_FEE_DESC_RE_, reason: 'This looks like an annual membership or card fee. It could be a card fee rather than a subscription.' },
  { category: 'Gifts & Holidays', pattern: GIFT_CARD_DESC_RE_, reason: 'Gift cards could be groceries, kids games, or a gift. Choose only if this was a gift or holiday purchase.' }
];

function spendingCategoryMeta_(name) {
  var cat = String(name || '').trim();
  for (var i = 0; i < SPENDING_CATEGORIES_.length; i++) {
    if (SPENDING_CATEGORIES_[i].category === cat) return SPENDING_CATEGORIES_[i];
  }
  return null;
}

function isSpendingCategory_(name) {
  return !!spendingCategoryMeta_(name);
}

function isNewSpendingCategory_(name) {
  return NEW_CATEGORY_NAMES_.indexOf(String(name || '').trim()) !== -1;
}

function isRefundReason_(reason) {
  return String(reason || '').trim().toLowerCase() === REFUND_REASON_;
}

function isNeedsReviewReason_(reason) {
  return String(reason || '').trim().toLowerCase().indexOf(NEEDS_REVIEW_PREFIX_) === 0;
}

function isRefundTx_(tx) {
  if (!tx) return false;
  if (isRefundReason_(tx.exclude_reason) && !isExcludedCell_(tx.excluded)) return true;
  return false;
}

function mergeCanonicalBuckets_(bucketMap, bucketList, defaultsByCat, overridesByCat) {
  for (var i = 0; i < SPENDING_CATEGORIES_.length; i++) {
    var meta = SPENDING_CATEGORIES_[i];
    if (bucketMap[meta.category]) {
      if (!bucketMap[meta.category].sort_order || bucketMap[meta.category].sort_order === 99) {
        bucketMap[meta.category].sort_order = meta.sort_order;
      }
      if (!bucketMap[meta.category].color || bucketMap[meta.category].color === '#475569') {
        bucketMap[meta.category].color = meta.color;
      }
      continue;
    }
    var base = defaultsByCat[meta.category];
    var ov = overridesByCat[meta.category];
    var bucket = {
      category: meta.category,
      target: ov ? ov.target : (base ? base.target : 0),
      has_month_override: !!ov,
      sort_order: (ov && ov.sort_order) ? ov.sort_order : (base ? base.sort_order : meta.sort_order),
      color: (ov && ov.color) ? ov.color : (base && base.color ? base.color : meta.color),
      icon: (ov && ov.icon) ? ov.icon : (base ? base.icon : ''),
      spent: 0,
      tx_count: 0
    };
    bucketMap[meta.category] = bucket;
    bucketList.push(bucket);
  }
}

function signedSpendAmount_(tx) {
  var amt = roundCents_(tx.amount);
  return isRefundTx_(tx) ? -amt : amt;
}

function readCategoryEdits_(ss) {
  var sheet = ss.getSheetByName('TxCategoryEdits');
  if (!sheet) return [];
  var table = readTable_(sheet);
  var out = [];
  for (var i = 0; i < table.rows.length; i++) {
    var txId = String(table.rows[i].tx_id || '').trim();
    if (!txId) continue;
    out.push({
      tx_id: txId,
      category: String(table.rows[i].category || '').trim(),
      updated_at: String(table.rows[i].updated_at || ''),
      _row: table.rows[i]._row
    });
  }
  return out;
}

function findCategoryEdit_(edits, txId) {
  for (var i = 0; i < edits.length; i++) {
    if (edits[i].tx_id === txId) return edits[i];
  }
  return null;
}

function recordCategoryEdit_(ss, txId, category) {
  var sheet = ensureSheetWithHeaders_(ss, 'TxCategoryEdits', TX_CATEGORY_EDIT_HEADERS_);
  var existing = findCategoryEdit_(readCategoryEdits_(ss), txId);
  var values = [txId, String(category || ''), nowIso_()];
  if (existing) sheet.getRange(existing._row, 1, 1, 3).setValues([values]);
  else sheet.appendRow(values);
}

function looksLikeVehicleGas_(desc) {
  return VEHICLE_GAS_RE_.test(String(desc || ''));
}

function matchNewCategory_(desc) {
  var text = String(desc || '');
  if (looksLikeVehicleGas_(text) && !/\b(gas utility|natural gas|gas bill)\b/i.test(text)) {
    return null;
  }
  for (var a = 0; a < AMBIGUOUS_MATCHERS_.length; a++) {
    if (AMBIGUOUS_MATCHERS_[a].pattern.test(text)) {
      return {
        category: AMBIGUOUS_MATCHERS_[a].category,
        clear: false,
        reason: AMBIGUOUS_MATCHERS_[a].reason
      };
    }
  }
  for (var i = 0; i < NEW_CATEGORY_MATCHERS_.length; i++) {
    var rule = NEW_CATEGORY_MATCHERS_[i];
    if (!rule.pattern.test(text)) continue;
    if (rule.category === 'Utilities' && looksLikeVehicleGas_(text)) continue;
    return { category: rule.category, clear: true, reason: '' };
  }
  return null;
}

function looksLikeRefundDesc_(desc) {
  var text = String(desc || '');
  if (CASHBACK_DESC_RE_.test(text)) return false;
  if (CARD_PAYMENT_DESC_RE_.test(text)) return false;
  return REFUND_DESC_RE_.test(text);
}

function looksLikeCashbackDesc_(desc) {
  return CASHBACK_DESC_RE_.test(String(desc || ''));
}

function learnedRuleForDesc_(ss, desc) {
  var rules = readCategoryRulesRaw_(ss);
  var text = String(desc || '');
  for (var i = 0; i < rules.length; i++) {
    var rule = rules[i];
    if (!rule || rule.exclude || !rule.learned || !rule.pattern) continue;
    try {
      if (new RegExp(rule.pattern, 'i').test(text)) return rule;
    } catch (e) {}
  }
  return null;
}

function txWasTouchedAfterImport_(row) {
  var created = sheetTimestamp_(row.created_at);
  var updated = sheetTimestamp_(row.updated_at);
  return !!(created && updated && created !== updated);
}

function shouldSkipMoveSuggestion_(ss, row, edits) {
  var source = String(row.source || '').trim().toLowerCase();
  var cat = String(row.category || '').trim();
  var reason = String(row.exclude_reason || '');
  if (source === 'manual') return true;
  if (isIncomeCategory_(cat)) return true;
  if (isExcludedCell_(row.excluded)) return true;
  if (isRefundReason_(reason)) return true;
  if (reason === 'sinking_fund' || reason === 'user_excluded') return true;
  if (findCategoryEdit_(edits, String(row.tx_id || ''))) return true;
  if (txWasTouchedAfterImport_(row)) return true;
  var learned = learnedRuleForDesc_(ss, row.description);
  if (learned && String(learned.category || '') === cat) return true;
  if (isNewSpendingCategory_(cat)) return true;
  return false;
}

function buildMoveSuggestions_(ss, month) {
  var table = readTable_(getTab_(ss, 'Transactions'));
  var edits = readCategoryEdits_(ss);
  var links = readFundTxLinks_(ss);
  var linked = {};
  for (var l = 0; l < links.length; l++) linked[links[l].tx_id] = true;
  var out = [];
  for (var i = 0; i < table.rows.length; i++) {
    var row = table.rows[i];
    var txDate = formatSheetDate_(row.date);
    var txMonth = formatSheetMonth_(row.month) || (txDate ? txDate.slice(0, 7) : '');
    if (txMonth !== month) continue;
    if (linked[String(row.tx_id || '')]) continue;
    if (shouldSkipMoveSuggestion_(ss, row, edits)) continue;
    var match = matchNewCategory_(row.description);
    if (!match) continue;
    var fromCat = String(row.category || '').trim();
    if (!fromCat || fromCat === match.category) continue;
    out.push({
      tx_id: String(row.tx_id || ''),
      date: txDate,
      description: String(row.description || ''),
      amount: roundCents_(row.amount),
      from_category: fromCat,
      to_category: match.category,
      clear: !!match.clear,
      selected: !!match.clear,
      reason: match.reason || ''
    });
  }
  out.sort(function(a, b) {
    if (a.to_category !== b.to_category) return a.to_category.localeCompare(b.to_category);
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return a.tx_id < b.tx_id ? 1 : -1;
  });
  return out;
}

function currentCategoryTarget_(ss, month, category) {
  var budget = handleBudgetGet_(ss, { month: month });
  var buckets = budget.buckets || [];
  for (var i = 0; i < buckets.length; i++) {
    if (buckets[i].category === category) return roundCents_(buckets[i].target);
  }
  return 0;
}

function previewTargetMoves_(ss, month, suggestions, selectedIds) {
  var selected = {};
  (selectedIds || []).forEach(function(id) { selected[String(id)] = true; });
  var wantFrom = {};
  var wantTo = {};
  var totalMoved = 0;
  for (var i = 0; i < suggestions.length; i++) {
    var s = suggestions[i];
    if (!selected[s.tx_id]) continue;
    wantFrom[s.from_category] = roundCents_((wantFrom[s.from_category] || 0) + s.amount);
    wantTo[s.to_category] = roundCents_((wantTo[s.to_category] || 0) + s.amount);
    totalMoved = roundCents_(totalMoved + s.amount);
  }

  var budget = handleBudgetGet_(ss, { month: month });
  var before = {};
  (budget.buckets || []).forEach(function(b) { before[b.category] = roundCents_(b.target); });

  var after = {};
  Object.keys(before).forEach(function(cat) { after[cat] = before[cat]; });

  var takenFrom = {};
  var takenTotal = 0;
  Object.keys(wantFrom).forEach(function(cat) {
    var available = Math.max(0, roundCents_(after[cat] || 0));
    var take = Math.min(available, wantFrom[cat]);
    takenFrom[cat] = take;
    takenTotal = roundCents_(takenTotal + take);
    after[cat] = roundCents_(available - take);
  });

  var requestedTo = 0;
  Object.keys(wantTo).forEach(function(cat) { requestedTo = roundCents_(requestedTo + wantTo[cat]); });
  var destCats = Object.keys(wantTo);
  var assigned = 0;
  destCats.forEach(function(cat, idx) {
    var add = 0;
    if (takenTotal > 0 && requestedTo > 0) {
      add = idx === destCats.length - 1 ? roundCents_(takenTotal - assigned) : roundCents_(takenTotal * (wantTo[cat] / requestedTo));
    }
    if (add < 0) add = 0;
    after[cat] = roundCents_((after[cat] || 0) + add);
    assigned = roundCents_(assigned + add);
  });

  var rows = [];
  var cats = {};
  Object.keys(wantFrom).forEach(function(c) { cats[c] = true; });
  Object.keys(wantTo).forEach(function(c) { cats[c] = true; });
  Object.keys(cats).forEach(function(cat) {
    rows.push({
      category: cat,
      before: roundCents_(before[cat] || 0),
      after: Math.max(0, roundCents_(after[cat] || 0))
    });
  });
  rows.sort(function(a, b) { return a.category.localeCompare(b.category); });

  var beforeTotal = 0;
  var afterTotal = 0;
  Object.keys(before).forEach(function(cat) { beforeTotal = roundCents_(beforeTotal + before[cat]); });
  Object.keys(after).forEach(function(cat) {
    if (before[cat] === undefined) beforeTotal = roundCents_(beforeTotal + 0);
    afterTotal = roundCents_(afterTotal + Math.max(0, after[cat] || 0));
  });
  Object.keys(before).forEach(function(cat) {
    if (after[cat] === undefined) afterTotal = roundCents_(afterTotal + before[cat]);
  });

  return {
    move_targets: true,
    rows: rows,
    before_total: beforeTotal,
    after_total: afterTotal,
    selected_amount: totalMoved,
    moved_target_amount: takenTotal
  };
}

function readAppliedMove_(ss, requestId) {
  var sheet = ss.getSheetByName('AppliedMoves');
  if (!sheet || !requestId) return null;
  var table = readTable_(sheet);
  for (var i = 0; i < table.rows.length; i++) {
    if (String(table.rows[i].request_id || '') === requestId) {
      try { return JSON.parse(String(table.rows[i].result_json || '{}')); } catch (e) { return { reused: true }; }
    }
  }
  return null;
}

function writeAppliedMove_(ss, requestId, month, result) {
  if (!requestId) return;
  var sheet = ensureSheetWithHeaders_(ss, 'AppliedMoves', APPLIED_MOVES_HEADERS_);
  sheet.appendRow([requestId, month, JSON.stringify(result), nowIso_()]);
}

function applyTargetMoves_(ss, month, preview) {
  var rows = preview.rows || [];
  for (var i = 0; i < rows.length; i++) {
    handleTargetSave_(ss, {
      category: rows[i].category,
      target_amount: rows[i].after,
      scope: 'month',
      month: month
    });
  }
}

function handleMovesPreview_(ss, req) {
  var month = normalizeMonth_(req.month) || currentMonthMt_();
  var suggestions = buildMoveSuggestions_(ss, month);
  var selectedIds = Array.isArray(req.tx_ids) ? req.tx_ids : suggestions.filter(function(s) { return s.selected; }).map(function(s) { return s.tx_id; });
  var moveTargets = req.move_targets === undefined ? true : isTruthy_(req.move_targets);
  var preview = previewTargetMoves_(ss, month, suggestions, selectedIds);
  preview.move_targets = moveTargets;
  if (!moveTargets) {
    preview.rows = preview.rows.map(function(r) { return { category: r.category, before: r.before, after: r.before }; });
    preview.after_total = preview.before_total;
    preview.moved_target_amount = 0;
  }
  return {
    month: month,
    suggestions: suggestions,
    selected_ids: selectedIds,
    preview: preview
  };
}

function handleMovesApply_(ss, req) {
  var month = normalizeMonth_(req.month);
  if (!month) throw makeError_('VALIDATION', 'month (YYYY-MM) is required');
  var requestId = String(req.request_id || '').trim();
  var prior = readAppliedMove_(ss, requestId);
  if (prior && prior.budget) {
    prior.reused = true;
    return prior;
  }

  var txIds = Array.isArray(req.tx_ids) ? req.tx_ids.map(function(id) { return String(id || '').trim(); }).filter(Boolean) : [];
  var moveTargets = req.move_targets === undefined ? true : isTruthy_(req.move_targets);
  var suggestions = buildMoveSuggestions_(ss, month);
  var byId = {};
  suggestions.forEach(function(s) { byId[s.tx_id] = s; });

  var selected = [];
  for (var i = 0; i < txIds.length; i++) {
    if (byId[txIds[i]]) selected.push(byId[txIds[i]]);
  }

  var preview = previewTargetMoves_(ss, month, suggestions, selected.map(function(s) { return s.tx_id; }));
  var sheet = getTab_(ss, 'Transactions');
  var table = readTable_(sheet);
  var moved = [];
  var now = nowIso_();

  for (var s = 0; s < selected.length; s++) {
    var found = findTxRow_(table, selected[s].tx_id);
    if (!found) continue;
    if (isExcludedCell_(found.excluded) || isIncomeCategory_(found.category)) continue;
    if (String(found.category || '') === selected[s].to_category) continue;
    var date = formatSheetDate_(found.date);
    var txMonth = formatSheetMonth_(found.month) || date.slice(0, 7);
    writeTransactionRow_(sheet, found._row, [
      String(found.tx_id),
      date,
      txMonth,
      String(found.description || ''),
      roundCents_(found.amount),
      selected[s].to_category,
      String(found.source || ''),
      String(found.dedupe_key || ''),
      false,
      String(found.exclude_reason || ''),
      String(found.created_at || now),
      now
    ]);
    moved.push(selected[s].tx_id);
  }

  if (moveTargets && moved.length) applyTargetMoves_(ss, month, preview);

  var budget = handleBudgetGet_(ss, { month: month });
  var result = {
    applied: true,
    reused: false,
    month: month,
    moved_count: moved.length,
    moved_ids: moved,
    move_targets: moveTargets,
    preview: preview,
    budget: budget
  };
  writeAppliedMove_(ss, requestId, month, result);
  return result;
}

function classifyImportedSpend_(ss, desc, compiledRules) {
  var matched = classifyDescription_(desc, compiledRules);
  if (matched.exclude) return matched;
  var learned = learnedRuleForDesc_(ss, desc);
  if (learned) {
    return { category: String(learned.category || matched.category), exclude: false, exclude_reason: '' };
  }
  var neu = matchNewCategory_(desc);
  if (neu && neu.clear) {
    return { category: neu.category, exclude: false, exclude_reason: '' };
  }
  return matched;
}

function refundCategoryForDesc_(ss, desc, compiledRules) {
  var classified = classifyImportedSpend_(ss, desc, compiledRules);
  if (classified && classified.category && isSpendingCategory_(classified.category)) return classified.category;
  var neu = matchNewCategory_(desc);
  if (neu && neu.category) return neu.category;
  return 'Giving & Misc';
}

function attachCategoryReview_(ss, payload) {
  var month = payload.month;
  var txs = payload.transactions || [];
  var needsReview = 0;
  var excluded = 0;
  for (var i = 0; i < txs.length; i++) {
    if (isRefundTx_(txs[i])) {
      txs[i].type = 'refund';
    }
    if (txs[i].excluded === true) {
      excluded++;
      if (isNeedsReviewReason_(txs[i].exclude_reason)) needsReview++;
    }
  }
  payload.transactions = txs;
  payload.excluded_count = excluded;
  payload.needs_review_count = needsReview;
  payload.move_suggestions = buildMoveSuggestions_(ss, month);
  payload.move_suggestion_count = payload.move_suggestions.length;
  return payload;
}

function handleTxRefund_(ss, req) {
  req = req || {};
  req.mark_refund = true;
  req.excluded = false;
  return handleTxUpdate_(ss, req);
}
