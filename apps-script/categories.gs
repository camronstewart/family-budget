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
var VEHICLE_GAS_RE_ = /\b(shell|chevron|exxon|mobil|bp|fuel|gas station|gasoline|circle k|speedway|pilot|maverik|sinclair|love'?s)\b/i;
var GROCERY_DESC_RE_ = /\b(grocery|groceries|supermarket|kroger|smiths|harmons|costco|walmart|wal mart|trader joe|whole foods|aldi|winco)\b/i;
var UNCLEAR_INFLOW_RE_ = /\b(micro.?deposit|acctverify|account verify|verification|trial deposit|prenote)\b/i;

var NEW_CATEGORY_MATCHERS_ = [
  { category: 'Medical', clear: true, pattern: /\b(dental|dentist|orthodont|medical|doctor|hospital|clinic|urgent care|pharmacy|pediatric|optometr|vision center|cvs pharmacy|walgreens)\b/i },
  { category: 'Utilities', clear: true, pattern: /\b(city utilities|utilities|electric|electricity|water bill|sewer|trash|garbage|internet|comcast|xfinity|spectrum|verizon fios|gas utility|natural gas|gas bill|enbridge|dominion energy|rocky mountain power|questar|spanish fork|spanish fk)\b/i },
  { category: 'Insurance', clear: true, pattern: /\b(insurance|geico|state farm|allstate|progressive|usaa insurance|lif ins|life ins|ins paymt|ins payment|ins pymt)\b/i },
  { category: 'Debt', clear: true, pattern: /\b(student loan|student loans|student ln|dept education|dept of education|navient|nelnet|fedloan|loan payment|debt payment|personal loan)\b/i },
  { category: 'Subscriptions', clear: true, pattern: /\b(netflix|spotify|hulu|disney\+|disney plus|youtube premium|youtube tv|youtubetv|icloud|adobe|github|dropbox|domain renewal|subscription|porkbun|grok|xai)\b/i },
  { category: 'Clothing', clear: true, pattern: /\b(clothing|shoe store|shoes|nike|old navy|nordstrom|gap|foot locker|uniqlo|h&m|ross dress|anthropologie|xero\s*shoes|shopxeroshoes|carters|carter'?s|carter s|macys|macy'?s|macy s|qforquinn|salt and hart)\b/i },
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
      bucketMap[meta.category].sort_order = meta.sort_order;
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

function normalizeMerchantText_(desc) {
  return String(desc || '')
    .toLowerCase()
    .replace(/[_*#./,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function looksLikeVehicleGas_(desc) {
  var text = normalizeMerchantText_(desc);
  if (/\b(enbridge|gas utility|natural gas|gas bill)\b/i.test(text)) return false;
  return VEHICLE_GAS_RE_.test(text);
}

function looksLikeGrocery_(desc) {
  return GROCERY_DESC_RE_.test(normalizeMerchantText_(desc));
}

function matchNewCategory_(desc) {
  var raw = String(desc || '');
  var text = normalizeMerchantText_(raw);
  if (looksLikeVehicleGas_(raw)) return null;
  for (var a = 0; a < AMBIGUOUS_MATCHERS_.length; a++) {
    if (AMBIGUOUS_MATCHERS_[a].pattern.test(raw) || AMBIGUOUS_MATCHERS_[a].pattern.test(text)) {
      return {
        category: AMBIGUOUS_MATCHERS_[a].category,
        clear: false,
        reason: AMBIGUOUS_MATCHERS_[a].reason
      };
    }
  }
  for (var i = 0; i < NEW_CATEGORY_MATCHERS_.length; i++) {
    var rule = NEW_CATEGORY_MATCHERS_[i];
    if (!rule.pattern.test(raw) && !rule.pattern.test(text)) continue;
    if (rule.category === 'Utilities' && looksLikeVehicleGas_(raw)) continue;
    if (rule.category === 'Clothing' && looksLikeGrocery_(raw) && !/\b(macys|macy s|carters|anthropologie)\b/i.test(text)) continue;
    if (rule.category === 'Insurance' && /\bins\b/i.test(text) && !/\b(ins|insurance|geico|allstate|progressive)\b/i.test(text)) continue;
    return { category: rule.category, clear: true, reason: '' };
  }
  if (/\bins\b/i.test(text) && /\b(lif|life|paymt|payment|pymt|premium)\b/i.test(text)) {
    return { category: 'Insurance', clear: true, reason: '' };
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

var LEGACY_FALLBACK_CATEGORY_RULES_ = [
  { pattern: '^Credit Card Payment$', exclude: true, exclude_reason: 'card_payoff', category: 'Excluded' },
  { pattern: 'Transfer|Brokerage', exclude: true, exclude_reason: 'internal_transfer', category: 'Excluded' },
  { pattern: 'Grocery|Market|Supercenter|Costco|Walmart|Kroger', category: 'Groceries' },
  { pattern: 'Restaurant|Cafe|Coffee|Pizza|Burger|Grill|Chipotle', category: 'Dining' },
  { pattern: 'Fuel|Gas|Shell|Chevron|Exxon|Auto', category: 'Gas & Auto' },
  { pattern: 'Rent|Mortgage|Utility|Electric|Water|Insurance|Internet', category: 'Bills & Home' },
  { pattern: 'Amazon|Target|Clothing|Pharmacy|Store', category: 'Shopping & Family' },
  { pattern: 'Hotel|Airline|Flight|Cinema|Movie|Park|Zoo', category: 'Fun & Trips' },
  { pattern: '.', category: 'Giving & Misc' }
];

function loadLegacyCategoryRules_(ss) {
  var settings = readSettingsMap_(ss);
  var raw = settings.category_rules_json;
  var parsed = null;
  if (raw) {
    try { parsed = JSON.parse(raw); } catch (e) { parsed = null; }
  }
  var list = (Array.isArray(parsed) && parsed.length) ? parsed : LEGACY_FALLBACK_CATEGORY_RULES_;
  return compileRuleList_(list);
}

function originalAutoCategory_(ss, desc) {
  var matched = classifyDescription_(desc, loadLegacyCategoryRules_(ss));
  if (matched && matched.exclude) return '';
  return String((matched && matched.category) || '');
}

function userChoseCategory_(ss, row, edits) {
  var cat = String(row.category || '').trim();
  if (findCategoryEdit_(edits, String(row.tx_id || ''))) return true;
  var learned = learnedRuleForDesc_(ss, row.description);
  if (learned && String(learned.category || '') === cat) return true;
  return false;
}

function isAmbiguousMoveMatch_(desc) {
  var match = matchNewCategory_(desc);
  return !!(match && !match.clear);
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
  if (userChoseCategory_(ss, row, edits)) return true;
  // Pre-release sheets did not record category edits. A later timestamp is
  // treated as a possible hand edit, except for ambiguous gift cards and fees
  // that still need an unchecked review suggestion.
  if (txWasTouchedAfterImport_(row) && !isAmbiguousMoveMatch_(row.description)) return true;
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
    var ai = NEW_CATEGORY_NAMES_.indexOf(a.to_category);
    var bi = NEW_CATEGORY_NAMES_.indexOf(b.to_category);
    if (ai !== bi) return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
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

function currentTargetMap_(ss, month) {
  var budget = handleBudgetGet_(ss, { month: month });
  var before = {};
  (budget.buckets || []).forEach(function(b) { before[b.category] = roundCents_(b.target); });
  return before;
}

function previewTargetMoves_(ss, month, suggestions, selectedIds, beforeOverride) {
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

  var before = beforeOverride || currentTargetMap_(ss, month);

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

function parseAppliedMoveRow_(row) {
  var parsed = {};
  try { parsed = JSON.parse(String(row.result_json || '{}')); } catch (e) { parsed = { reused: true }; }
  parsed._row = row._row;
  parsed.request_id = parsed.request_id || String(row.request_id || '');
  parsed.month = parsed.month || String(row.month || '');
  return parsed;
}

function findAppliedMoveRow_(ss, requestId) {
  var sheet = ss.getSheetByName('AppliedMoves');
  if (!sheet || !requestId) return null;
  var table = readTable_(sheet);
  for (var i = 0; i < table.rows.length; i++) {
    if (String(table.rows[i].request_id || '') === requestId) {
      return parseAppliedMoveRow_(table.rows[i]);
    }
  }
  return null;
}

function findPendingMoveForMonth_(ss, month) {
  var sheet = ss.getSheetByName('AppliedMoves');
  if (!sheet || !month) return null;
  var table = readTable_(sheet);
  var pending = null;
  for (var i = 0; i < table.rows.length; i++) {
    var rowMonth = formatSheetMonth_(table.rows[i].month) || String(table.rows[i].month || '');
    if (rowMonth !== month) continue;
    var parsed = parseAppliedMoveRow_(table.rows[i]);
    if (parsed.status === 'pending') pending = parsed;
  }
  return pending;
}

function writeAppliedMove_(ss, requestId, month, result) {
  if (!requestId) return;
  var sheet = ensureSheetWithHeaders_(ss, 'AppliedMoves', APPLIED_MOVES_HEADERS_);
  var existing = findAppliedMoveRow_(ss, requestId);
  var payload = {};
  Object.keys(result || {}).forEach(function(k) {
    if (k !== '_row') payload[k] = result[k];
  });
  var values = [requestId, month, JSON.stringify(payload), nowIso_()];
  if (existing && existing._row) sheet.getRange(existing._row, 1, 1, 4).setValues([values]);
  else sheet.appendRow(values);
}

function applyTargetMoves_(ss, month, preview, beforeTargets) {
  var rows = preview.rows || [];
  var current = currentTargetMap_(ss, month);
  for (var i = 0; i < rows.length; i++) {
    var cat = rows[i].category;
    var before = roundCents_(beforeTargets && beforeTargets[cat] !== undefined ? beforeTargets[cat] : rows[i].before);
    var after = roundCents_(rows[i].after);
    var nowTarget = roundCents_(current[cat] || 0);
    if (nowTarget === after) continue;
    if (nowTarget !== before) continue;
    handleTargetSave_(ss, {
      category: cat,
      target_amount: after,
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

function txUpdatedOnOrAfter_(row, startedAt) {
  var updated = sheetTimestamp_(row.updated_at);
  return !!(updated && startedAt && updated >= startedAt);
}

function categoryEditOnOrAfter_(edits, txId, startedAt) {
  var edit = findCategoryEdit_(edits, txId);
  if (!edit) return false;
  var updated = sheetTimestamp_(edit.updated_at);
  return !!(updated && startedAt && updated >= startedAt);
}

function appliedTxMap_(journal) {
  var map = {};
  (journal.applied_tx_ids || []).forEach(function(id) { map[String(id)] = true; });
  return map;
}

function rememberAppliedTx_(ss, journal, txId) {
  journal.applied_tx_ids = journal.applied_tx_ids || [];
  if (journal.applied_tx_ids.indexOf(txId) === -1) journal.applied_tx_ids.push(txId);
  writeAppliedMove_(ss, journal.request_id, journal.month, journal);
}

function applyPlannedMoves_(ss, journal) {
  var planned = journal.planned_moves || [];
  var startedAt = journal.started_at || '';
  var sheet = getTab_(ss, 'Transactions');
  var table = readTable_(sheet);
  var edits = readCategoryEdits_(ss);
  var applied = appliedTxMap_(journal);
  var moved = [];
  var now = nowIso_();
  for (var s = 0; s < planned.length; s++) {
    var found = findTxRow_(table, planned[s].tx_id);
    if (!found) continue;
    if (isExcludedCell_(found.excluded) || isIncomeCategory_(found.category)) continue;
    var currentCat = String(found.category || '').trim();
    var txId = String(planned[s].tx_id);
    if (currentCat === planned[s].to_category) {
      rememberAppliedTx_(ss, journal, txId);
      moved.push(txId);
      continue;
    }
    if (applied[txId]) continue;
    if (currentCat !== planned[s].from_category) continue;
    if (txUpdatedOnOrAfter_(found, startedAt)) continue;
    if (categoryEditOnOrAfter_(edits, txId, startedAt)) continue;
    var date = formatSheetDate_(found.date);
    var txMonth = formatSheetMonth_(found.month) || date.slice(0, 7);
    writeTransactionRow_(sheet, found._row, [
      String(found.tx_id),
      date,
      txMonth,
      String(found.description || ''),
      roundCents_(found.amount),
      planned[s].to_category,
      String(found.source || ''),
      String(found.dedupe_key || ''),
      false,
      String(found.exclude_reason || ''),
      String(found.created_at || now),
      now
    ]);
    rememberAppliedTx_(ss, journal, txId);
    applied[txId] = true;
    moved.push(txId);
  }
  return moved;
}

function plannedMovesNowAtDestination_(ss, planned) {
  var table = readTable_(getTab_(ss, 'Transactions'));
  var moved = [];
  for (var i = 0; i < planned.length; i++) {
    var found = findTxRow_(table, planned[i].tx_id);
    if (found && String(found.category || '').trim() === planned[i].to_category) {
      moved.push(planned[i]);
    }
  }
  return moved;
}

function finishMovesApply_(ss, journal) {
  var planned = journal.planned_moves || [];
  var startedAt = journal.started_at || '';
  applyPlannedMoves_(ss, journal);
  var movedPlans = plannedMovesNowAtDestination_(ss, planned);
  var moved = movedPlans.map(function(p) { return p.tx_id; });
  var preview = journal.preview;
  if (journal.move_targets) {
    preview = previewTargetMoves_(
      ss,
      journal.month,
      movedPlans,
      moved,
      journal.before_targets || null
    );
    applyTargetMoves_(ss, journal.month, preview, journal.before_targets || null);
  }
  var result = {
    applied: true,
    reused: false,
    status: 'complete',
    month: journal.month,
    request_id: journal.request_id,
    started_at: startedAt,
    moved_count: moved.length,
    moved_ids: moved,
    move_targets: !!journal.move_targets,
    preview: preview,
    planned_moves: planned,
    applied_tx_ids: journal.applied_tx_ids || [],
    before_targets: journal.before_targets || null
  };
  writeAppliedMove_(ss, journal.request_id, journal.month, result);
  result.budget = handleBudgetGet_(ss, { month: journal.month });
  writeAppliedMove_(ss, journal.request_id, journal.month, result);
  return result;
}

function resumePendingMovesApply_(ss, pending) {
  var resumed = finishMovesApply_(ss, pending);
  resumed.reused = true;
  return resumed;
}

function publicPendingMove_(ss, pending) {
  if (!pending) return null;
  var planned = pending.planned_moves || [];
  var table = readTable_(getTab_(ss, 'Transactions'));
  var moves = [];
  var remaining = 0;
  for (var i = 0; i < planned.length; i++) {
    var found = findTxRow_(table, planned[i].tx_id);
    var done = !!(found && String(found.category || '').trim() === planned[i].to_category);
    if (!done) remaining++;
    moves.push({
      tx_id: String(planned[i].tx_id || ''),
      description: found ? String(found.description || '') : '',
      amount: found ? roundCents_(found.amount) : roundCents_(planned[i].amount),
      from_category: String(planned[i].from_category || ''),
      to_category: String(planned[i].to_category || ''),
      done: done
    });
  }
  return {
    month: pending.month,
    move_targets: !!pending.move_targets,
    planned_count: planned.length,
    remaining_count: remaining,
    moves: moves
  };
}

function handleMovesApply_(ss, req) {
  var month = normalizeMonth_(req.month);
  if (!month) throw makeError_('VALIDATION', 'month (YYYY-MM) is required');
  var requestId = String(req.request_id || '').trim();
  if (!requestId) requestId = 'mv-' + Utilities.getUuid();

  var pendingMonth = findPendingMoveForMonth_(ss, month);
  if (isTruthy_(req.finish_pending)) {
    if (!pendingMonth) throw makeError_('VALIDATION', 'No unfinished category move for this month');
    return resumePendingMovesApply_(ss, pendingMonth);
  }
  if (pendingMonth) {
    if (String(pendingMonth.request_id || '') === requestId) {
      return resumePendingMovesApply_(ss, pendingMonth);
    }
    throw makeError_('PENDING_MOVE', 'Finish the unfinished category move first.');
  }

  var prior = findAppliedMoveRow_(ss, requestId);
  if (prior && prior.status === 'complete' && prior.budget) {
    prior.reused = true;
    return prior;
  }
  if (prior && prior.status === 'pending') {
    return resumePendingMovesApply_(ss, prior);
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

  var beforeTargets = currentTargetMap_(ss, month);
  var preview = previewTargetMoves_(ss, month, suggestions, selected.map(function(s) { return s.tx_id; }), beforeTargets);
  var planned = selected.map(function(s) {
    return { tx_id: s.tx_id, from_category: s.from_category, to_category: s.to_category, amount: s.amount };
  });
  var journal = {
    request_id: requestId,
    status: 'pending',
    month: month,
    started_at: nowIso_(),
    move_targets: moveTargets,
    preview: preview,
    planned_moves: planned,
    applied_tx_ids: [],
    before_targets: beforeTargets
  };
  writeAppliedMove_(ss, requestId, month, journal);
  return finishMovesApply_(ss, journal);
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

function isExistingCardRefundReason_(reason) {
  var text = String(reason || '').trim().toLowerCase();
  return text.indexOf('needs review:') === 0 && text.indexOf('card refund/credit') !== -1;
}

function isIncomingCreditRow_(row) {
  var direction = String(row.direction || '') || txDirectionFromKey_(row.dedupe_key || row.dedupeKey);
  if (direction === 'out') return false;
  if (direction === 'in') return true;
  return false;
}

function looksLikeUnclearInflow_(desc) {
  var text = String(desc || '');
  if (UNCLEAR_INFLOW_RE_.test(text)) return true;
  if (typeof CARD_PAYMENT_DESC_RE_ !== 'undefined' && CARD_PAYMENT_DESC_RE_.test(text) && !looksLikeRefundDesc_(text)) return true;
  return false;
}

function canMarkRefundRow_(row) {
  if (!row) return false;
  if (isIncomeCategory_(row.category)) return false;
  if (!isExcludedCell_(row.excluded) && row.excluded !== true) return false;
  var reason = String(row.exclude_reason || '').trim().toLowerCase();
  if (reason === 'user_excluded' || reason === 'card_payoff' || reason === 'internal_transfer' || reason === 'savings_investment' || reason === 'sinking_fund' || reason === 'loan_disbursement') {
    return false;
  }
  if (looksLikeCashbackDesc_(row.description)) return false;
  if (!isIncomingCreditRow_(row)) return false;
  if (looksLikeUnclearInflow_(row.description) && !isExistingCardRefundReason_(row.exclude_reason) && !looksLikeRefundDesc_(row.description)) {
    return false;
  }
  if (isExistingCardRefundReason_(row.exclude_reason)) return true;
  if (looksLikeRefundDesc_(row.description)) return true;
  return false;
}

var MERCHANT_STOPWORDS_ = {
  sample: true, the: true, and: true, inc: true, llc: true, corp: true, company: true,
  store: true, shop: true, market: true, online: true, purchase: true, payment: true,
  deposit: true, check: true, card: true, debit: true, visa: true, thank: true,
  from: true, with: true, this: true, that: true, pos: true, www: true, com: true
};

function merchantTokens_(desc) {
  return normalizeMerchantText_(desc)
    .replace(/\b(refund|reversal|credit|return|returned|purchase|merchandise)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(function(tok) {
      return tok.length >= 3 && !MERCHANT_STOPWORDS_[tok] && !/^\d+$/.test(tok);
    });
}

function suggestedRefundCategory_(ss, row) {
  var tokens = merchantTokens_(row.description);
  if (!tokens.length) return '';
  var table = readTable_(getTab_(ss, 'Transactions'));
  var best = '';
  var bestScore = 0;
  var refundAmt = roundCents_(row.amount);
  for (var i = 0; i < table.rows.length; i++) {
    var other = table.rows[i];
    if (String(other.tx_id || '') === String(row.tx_id || '')) continue;
    if (isExcludedCell_(other.excluded) || isIncomeCategory_(other.category)) continue;
    if (txDirectionFromKey_(other.dedupe_key) === 'in') continue;
    var otherTokens = merchantTokens_(other.description);
    var overlap = 0;
    for (var t = 0; t < tokens.length; t++) {
      if (otherTokens.indexOf(tokens[t]) !== -1) overlap++;
    }
    if (!overlap) continue;
    var score = overlap * 10;
    if (Math.abs(roundCents_(other.amount) - refundAmt) < 0.001) score += 5;
    if (score > bestScore && isSpendingCategory_(other.category)) {
      bestScore = score;
      best = String(other.category || '');
    }
  }
  return best;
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
    txs[i].refund_eligible = canMarkRefundRow_(txs[i]);
    txs[i].suggested_refund_category = txs[i].refund_eligible ? suggestedRefundCategory_(ss, txs[i]) : '';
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
  payload.pending_move = publicPendingMove_(ss, findPendingMoveForMonth_(ss, month));
  return payload;
}

function handleTxRefund_(ss, req) {
  req = req || {};
  req.mark_refund = true;
  req.excluded = false;
  return handleTxUpdate_(ss, req);
}
