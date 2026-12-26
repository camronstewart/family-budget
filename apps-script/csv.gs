/**
 * Family Budget (Simple) — Multi-format CSV Importer (v3: + Fold Checking income detection)
 * Action: csv.import
 *
 * Accepts:
 *   - req.csv_text (string) or req.files (string[] of CSV texts) or req.rows ([{date, desc, amount}])
 * Auto-detected formats:
 *   - "Fold Checking": date,desc,amount (expenses negative, inflows positive) — v1 behavior unchanged
 *   - "Capital One":   Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit
 *                      (Debit > 0 = expense; payments/credits ignored)
 *   - "Fold Card":     Date / Transaction Date + Merchant / Description / Name + Amount or Debit(/Credit)
 *                      + optional Type / Status / Category (payments/credits/refunds/pending/transfers ignored;
 *                      handles negative-expense and positive-debit amount conventions)
 * Features:
 *   - RFC 4180 CSV parsing (handles quoted fields, commas, $, negative outflows, positive inflows)
 *   - Deterministic dedupe_key: date|normalized_desc|cents|occurrence_index
 *     (100% idempotent re-imports while preserving two real identical same-day purchases)
 *   - Private categorization & exclusion rules loaded from Settings.category_rules_json
 *     (generic non-PII fallback rules only if Settings is empty)
 *   - v3: Fold Checking positive inflows that match Settings.income_rules_json (private
 *     paycheck/income patterns) are imported as Income rows (category "Income",
 *     excluded = false). Exclusion rules (card payoffs, savings moves, internal
 *     transfers, reimbursed homeschool) always win, so those inflows stay excluded.
 *     Other unmatched inflows stay excluded as "income_or_credit" (v2 behavior).
 */

var FALLBACK_CATEGORY_RULES_ = [
  { pattern: '^Credit Card Payment$', exclude: true, exclude_reason: 'card_payoff', category: 'Excluded' },
  { pattern: 'Transfer|Brokerage', exclude: true, exclude_reason: 'internal_transfer', category: 'Excluded' },
  { pattern: 'Grocery|Market|Supercenter|Costco|Walmart|Kroger', category: 'Groceries' },
  { pattern: 'Restaurant|Cafe|Coffee|Pizza|Burger|Grill|Chipotle', category: 'Dining' },
  { pattern: 'Fuel|Gas|Shell|Chevron|Exxon|Auto', category: 'Gas & Auto' },
  { pattern: 'Rent|Mortgage', category: 'Bills & Home' },
  { pattern: 'Dental|Dentist|Doctor|Hospital|Clinic|Pharmacy|Medical', category: 'Medical' },
  { pattern: 'Utility|Electric|Water Bill|Sewer|Internet|Gas Utility|Natural Gas|Enbridge|Spanish Fork|Spanish Fk', category: 'Utilities' },
  { pattern: 'Insurance|Lif Ins|Life Ins|Ins Paymt', category: 'Insurance' },
  { pattern: 'Student Loan|Student Ln|Dept Education|Loan Payment', category: 'Debt' },
  { pattern: 'Netflix|Spotify|Hulu|Subscription|YouTubeTV|Porkbun|Grok', category: 'Subscriptions' },
  { pattern: '\\b(Clothing|Shoe Store|Nike|Old Navy|Anthropologie|XeroShoes|Carters|Macys)\\b', category: 'Clothing' },
  { pattern: 'Gift Shop|Holiday|Christmas Gift', category: 'Gifts & Holidays' },
  { pattern: 'Amazon|Target|Store', category: 'Shopping & Family' },
  { pattern: 'Hotel|Airline|Flight|Cinema|Movie|Park|Zoo', category: 'Fun & Trips' },
  { pattern: '.', category: 'Giving & Misc' }
];

// Generic, non-PII income fallback used only when Settings.income_rules_json is empty.
var FALLBACK_INCOME_RULES_ = [
  { pattern: 'payroll|direct dep|paycheck|salary' }
];

var CARD_PAYMENT_DESC_RE_ = /\b(payment|pymt|pmt|autopay|thank you)\b/i;
var CARD_CREDIT_DESC_RE_ = /\b(refund|credit|reversal|cashback|cash back|reward redemption)\b/i;
var CARD_SKIP_STATUS_RE_ = /pending|declined|failed|cancel/i;
var CARD_SKIP_TYPE_RE_ = /payment|credit|refund|reversal|transfer|deposit|load|cashback|reward/i;

function handleCsvImport_(ss, req) {
  var csvTexts = [];
  if (Array.isArray(req.files) && req.files.length) {
    csvTexts = req.files.map(function(t) { return String(t || ''); }).filter(Boolean);
  } else if (req.csv_text) {
    csvTexts = [String(req.csv_text)];
  }

  var rawRows = [];
  var detectedFormats = [];
  var ignoredNonExpense = 0;
  if (csvTexts.length) {
    for (var f = 0; f < csvTexts.length; f++) {
      var parsedFile = parseAnyCsv_(csvTexts[f]);
      if (detectedFormats.indexOf(parsedFile.format) === -1) detectedFormats.push(parsedFile.format);
      ignoredNonExpense += parsedFile.ignored;
      for (var p = 0; p < parsedFile.rows.length; p++) rawRows.push(parsedFile.rows[p]);
    }
  } else if (Array.isArray(req.rows)) {
    detectedFormats.push('Fold Checking');
    for (var r = 0; r < req.rows.length; r++) {
      var item = req.rows[r] || {};
      var d = normalizeDate_(item.date);
      var amt = parseAmount_(item.amount);
      if (d && isFinite(amt)) {
        rawRows.push({ date: d, desc: String(item.desc || item.description || '').trim(), rawAmount: amt, source: 'fold_csv' });
      }
    }
  } else {
    throw makeError_('VALIDATION', 'Provide csv_text, files, or rows');
  }

  var rules = loadCategoryRules_(ss);
  var incomeRules = loadIncomeRules_(ss);
  var txSheet = getTab_(ss, 'Transactions');
  var existingTable = readTable_(txSheet);
  var existingKeys = {};
  for (var i = 0; i < existingTable.rows.length; i++) {
    var k = String(existingTable.rows[i].dedupe_key || '').trim();
    if (k) existingKeys[k] = true;
  }

  // Count occurrences per file/batch for deterministic occurrence_index
  var occurrenceCounts = {};
  var toAppend = [];
  var imported = 0;
  var importedIncome = 0;
  var duplicatesSkipped = 0;
  var excluded = 0;
  var excludedByReason = {};
  var byCategory = {};
  var monthsMap = {};
  var now = nowIso_();

  for (var idx = 0; idx < rawRows.length; idx++) {
    var row = rawRows[idx];
    var normDesc = normalizeDesc_(row.desc);
    var cents = Math.round(row.rawAmount * 100);
    var baseKey = row.date + '|' + normDesc + '|' + cents;
    occurrenceCounts[baseKey] = (occurrenceCounts[baseKey] || 0) + 1;
    var dedupeKey = baseKey + '|' + occurrenceCounts[baseKey];

    if (existingKeys[dedupeKey]) {
      duplicatesSkipped++;
      continue;
    }
    existingKeys[dedupeKey] = true;

    var month = row.date.slice(0, 7);
    var isExcluded = false;
    var excludeReason = '';
    var category = 'Giving & Misc';
    var storedAmount = 0;
    var isIncome = false;

    var isRefund = false;
    if (row.rawAmount > 0) {
      // Positive inflow: paycheck / income credit vs transfer / savings move / refund / reimbursement
      storedAmount = roundCents_(row.rawAmount);
      var inflowMatch = classifyDescription_(row.desc, rules);
      var blockedByExclusion = inflowMatch.exclude && inflowMatch.exclude_reason !== 'income_or_credit';
      var fromChecking = !row.source || row.source === 'fold_csv';
      if (blockedByExclusion) {
        isExcluded = true;
        excludeReason = inflowMatch.exclude_reason || 'excluded';
        category = 'Excluded';
      } else if (fromChecking && matchesIncomeRule_(row.desc, incomeRules)) {
        isIncome = true;
        category = INCOME_CATEGORY_;
      } else if (looksLikeCashbackDesc_(row.desc) || CARD_PAYMENT_DESC_RE_.test(row.desc)) {
        isExcluded = true;
        excludeReason = looksLikeCashbackDesc_(row.desc) ? 'income_or_credit' : 'card_payoff';
        category = 'Excluded';
      } else if (row.refund === true || looksLikeRefundDesc_(row.desc)) {
        isRefund = true;
        category = refundCategoryForDesc_(ss, row.desc, rules);
        excludeReason = REFUND_REASON_;
      } else {
        isExcluded = true;
        excludeReason = 'income_or_credit';
        category = 'Excluded';
      }
    } else if (row.rawAmount === 0) {
      isExcluded = true;
      excludeReason = 'zero_amount';
      category = 'Excluded';
      storedAmount = 0;
    } else {
      storedAmount = roundCents_(Math.abs(row.rawAmount));
      var matched = classifyImportedSpend_(ss, row.desc, rules);
      category = matched.category;
      isExcluded = !!matched.exclude;
      excludeReason = matched.exclude_reason || '';
    }

    var txId = 'tx_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
    toAppend.push([
      txId,
      row.date,
      month,
      row.desc || category,
      storedAmount,
      category,
      row.source || 'fold_csv',
      dedupeKey,
      isExcluded,
      excludeReason,
      now,
      now
    ]);

    monthsMap[month] = true;
    if (isIncome) {
      importedIncome++;
    } else if (isRefund) {
      imported++;
      byCategory[category] = (byCategory[category] || 0) + 1;
    } else if (isExcluded) {
      excluded++;
      excludedByReason[excludeReason || 'excluded'] = (excludedByReason[excludeReason || 'excluded'] || 0) + 1;
    } else {
      imported++;
      byCategory[category] = (byCategory[category] || 0) + 1;
    }
  }

  if (toAppend.length > 0) {
    var startRow = txSheet.getLastRow() + 1;
    keepMonthText_(txSheet, startRow, 3, toAppend.length);
    txSheet.getRange(startRow, 1, toAppend.length, 12).setValues(toAppend);
  }

  return {
    detected_format: detectedFormats.length === 1 ? detectedFormats[0] : detectedFormats.join(' + '),
    detected_formats: detectedFormats,
    total_rows_read: rawRows.length,
    imported: imported,
    imported_expenses: imported,
    imported_income: importedIncome,
    duplicates_skipped: duplicatesSkipped,
    excluded: excluded,
    skipped_duplicates: duplicatesSkipped,
    skipped_excluded: excluded + ignoredNonExpense,
    ignored_payments_credits: ignoredNonExpense,
    excluded_by_reason: excludedByReason,
    months_affected: Object.keys(monthsMap).sort(),
    by_category: byCategory
  };
}

var INCOME_CATEGORY_ = 'Income';

function loadIncomeRules_(ss) {
  var settings = readSettingsMap_(ss);
  var raw = settings.income_rules_json;
  var parsed = null;
  if (raw) {
    try { parsed = JSON.parse(raw); } catch (e) { parsed = null; }
  }
  var list = (Array.isArray(parsed) && parsed.length) ? parsed : FALLBACK_INCOME_RULES_;
  var compiled = [];
  for (var i = 0; i < list.length; i++) {
    var item = list[i];
    var pattern = (typeof item === 'string') ? item : (item && item.pattern);
    if (!pattern) continue;
    try {
      compiled.push(new RegExp(pattern, 'i'));
    } catch (e) {
      // Skip malformed regex rule safely
    }
  }
  return compiled;
}

function matchesIncomeRule_(desc, compiledIncomeRules) {
  var text = String(desc || '');
  for (var i = 0; i < compiledIncomeRules.length; i++) {
    if (compiledIncomeRules[i].test(text)) return true;
  }
  return false;
}

function compileRuleList_(list) {
  var compiled = [];
  for (var i = 0; i < list.length; i++) {
    var item = list[i];
    if (!item || !item.pattern) continue;
    try {
      compiled.push({
        regex: new RegExp(item.pattern, 'i'),
        category: String(item.category || 'Giving & Misc'),
        exclude: !!item.exclude,
        exclude_reason: String(item.exclude_reason || ''),
        learned: !!item.learned
      });
    } catch (e) {
      // Skip malformed regex rule safely
    }
  }
  return compiled;
}

function builtinNewCategoryRules_() {
  return [
    { pattern: 'Dental|Dentist|Doctor|Hospital|Clinic|Pharmacy|Medical|Urgent Care', category: 'Medical' },
    { pattern: 'City Utilities|Utility|Electric|Water Bill|Sewer|Internet|Gas Utility|Natural Gas|Gas Bill|Enbridge|Spanish Fork|Spanish Fk', category: 'Utilities' },
    { pattern: 'Insurance|Lif Ins|Life Ins|Ins Paymt|Ins Payment', category: 'Insurance' },
    { pattern: 'Student Loan|Student Ln|Dept Education|Loan Payment|Debt Payment', category: 'Debt' },
    { pattern: 'Netflix|Spotify|Hulu|Disney|Subscription|Domain|YouTubeTV|YouTube TV|Porkbun|Grok|XAI', category: 'Subscriptions' },
    { pattern: '\\b(Clothing|Shoe Store|Nike|Old Navy|Nordstrom|Anthropologie|XeroShoes|SHOPXEROSHOES|Carters|Macys|QforQuinn|Salt and Hart)\\b', category: 'Clothing' },
    { pattern: 'Gift Shop|Holiday Gift|Christmas Gift|Gifts', category: 'Gifts & Holidays' }
  ];
}

function loadCategoryRules_(ss) {
  var settings = readSettingsMap_(ss);
  var raw = settings.category_rules_json;
  var parsed = null;
  if (raw) {
    try { parsed = JSON.parse(raw); } catch (e) { parsed = null; }
  }
  var userList = (Array.isArray(parsed) && parsed.length) ? parsed : [];
  var exclusions = [];
  var learned = [];
  var rest = [];
  var source = userList.length ? userList : FALLBACK_CATEGORY_RULES_;
  for (var i = 0; i < source.length; i++) {
    var item = source[i];
    if (!item) continue;
    if (item.exclude) exclusions.push(item);
    else if (item.learned) learned.push(item);
    else rest.push(item);
  }
  if (!userList.length) {
    return compileRuleList_(exclusions.concat(builtinNewCategoryRules_()).concat(rest));
  }
  // Keep household exclusion and learned merchant rules first. Built-in
  // new-category matches then win over older generic category rules.
  return compileRuleList_(exclusions.concat(learned).concat(builtinNewCategoryRules_()).concat(rest));
}

function classifyDescription_(desc, compiledRules) {
  var text = String(desc || '');
  for (var i = 0; i < compiledRules.length; i++) {
    if (compiledRules[i].regex.test(text)) {
      return compiledRules[i];
    }
  }
  return { category: 'Giving & Misc', exclude: false, exclude_reason: '' };
}

// ── Format detection ────────────────────────────────────────────────────────

function normalizeHeader_(h) {
  return String(h || '').replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[_\s]+/g, ' ');
}

function findHeaderRow_(matrix) {
  var limit = Math.min(matrix.length, 10);
  for (var i = 0; i < limit; i++) {
    var hdr = matrix[i].map(normalizeHeader_);
    var hasDate = hdr.some(function(h) { return h === 'date' || h.indexOf('date') !== -1; });
    var hasMoney = hdr.some(function(h) { return h === 'amount' || h === 'debit' || h === 'credit' || h.indexOf('amount') !== -1; });
    if (hasDate && hasMoney) return { index: i, headers: hdr };
  }
  return null;
}

function colIndex_(headers, names) {
  for (var n = 0; n < names.length; n++) {
    var idx = headers.indexOf(names[n]);
    if (idx !== -1) return idx;
  }
  return -1;
}

function detectCsvFormat_(headers, matrix, headerIndex) {
  if (!headers) return 'fold_checking';
  var hasDebit = headers.indexOf('debit') !== -1;
  var hasCredit = headers.indexOf('credit') !== -1;
  var hasCardNo = headers.some(function(h) { return h === 'card no.' || h === 'card no' || h === 'card number' || h === 'card'; });
  var hasMerchant = headers.some(function(h) { return h === 'merchant' || h === 'merchant name'; });
  var hasCategory = headers.indexOf('category') !== -1;
  // Capital One export: Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit
  if (hasDebit && hasCredit && !hasMerchant && (hasCardNo || hasCategory || headers.indexOf('posted date') !== -1)) return 'capital_one';
  if (hasCardNo && (hasDebit || hasCredit)) return 'capital_one';

  var hasDescShort = headers.indexOf('desc') !== -1;
  var hasAmount = headers.indexOf('amount') !== -1;
  var hasDateShort = headers.indexOf('date') !== -1;
  var cardHints = headers.some(function(h) {
    return h === 'merchant' || h === 'merchant name' || h === 'type' || h === 'transaction type' ||
      h === 'status' || h === 'category' || h === 'name' || h === 'transaction date' || h === 'posted date' ||
      h === 'post date' || h.indexOf('card') !== -1;
  });
  var hasDescLong = headers.indexOf('description') !== -1;
  if ((hasDescShort || hasDescLong) && hasAmount && hasDateShort && !cardHints && !hasDebit && !hasCredit) {
    // Ambiguous "Date,Description,Amount": signed amounts (any negative) = checking-style export;
    // all-positive amounts with a long "Description" header = card-style export.
    if (hasDescLong && !hasDescShort && matrix && !matrixHasNegativeAmount_(matrix, headerIndex, headers)) return 'fold_card';
    return 'fold_checking';
  }
  if (hasDebit || cardHints || hasDescLong) return 'fold_card';
  return 'fold_checking';
}

function matrixHasNegativeAmount_(matrix, headerIndex, headers) {
  var amtCol = headers.indexOf('amount');
  if (amtCol === -1) return false;
  for (var i = headerIndex + 1; i < matrix.length; i++) {
    var v = parseAmount_(cell_(matrix[i], amtCol));
    if (isFinite(v) && v < 0) return true;
  }
  return false;
}

function formatLabel_(fmt) {
  if (fmt === 'capital_one') return 'Capital One';
  if (fmt === 'fold_card') return 'Fold Card';
  return 'Fold Checking';
}

function parseAnyCsv_(csvText) {
  var matrix = parseRfc4180Csv_(csvText);
  var header = findHeaderRow_(matrix);
  var fmt = detectCsvFormat_(header ? header.headers : null, matrix, header ? header.index : 0);
  if (fmt === 'capital_one') {
    var co = parseCapitalOneCsv_(matrix, header);
    return { format: formatLabel_(fmt), rows: co.rows, ignored: co.ignored };
  }
  if (fmt === 'fold_card') {
    var fc = parseFoldCardCsv_(matrix, header);
    return { format: formatLabel_(fmt), rows: fc.rows, ignored: fc.ignored };
  }
  var rows = parseFoldCsv_(csvText);
  for (var i = 0; i < rows.length; i++) rows[i].source = 'fold_csv';
  return { format: formatLabel_('fold_checking'), rows: rows, ignored: 0 };
}

function cell_(cols, idx) {
  if (idx === -1 || !cols || idx >= cols.length) return '';
  return String(cols[idx] === undefined || cols[idx] === null ? '' : cols[idx]).trim();
}

function parseCapitalOneCsv_(matrix, header) {
  var h = header.headers;
  var dateCol = colIndex_(h, ['transaction date', 'trans date', 'date']);
  if (dateCol === -1) dateCol = colIndex_(h, ['posted date', 'post date']);
  var descCol = colIndex_(h, ['description', 'merchant', 'desc', 'name']);
  var debitCol = colIndex_(h, ['debit']);
  var creditCol = colIndex_(h, ['credit']);
  var rows = [];
  var ignored = 0;

  for (var i = header.index + 1; i < matrix.length; i++) {
    var cols = matrix[i];
    var date = normalizeDate_(cell_(cols, dateCol));
    var desc = cell_(cols, descCol);
    if (!date) continue;
    var debitRaw = cell_(cols, debitCol);
    var creditRaw = cell_(cols, creditCol);
    var debit = debitRaw ? parseAmount_(debitRaw) : 0;
    var credit = creditRaw ? parseAmount_(creditRaw) : 0;
    if (!isFinite(debit)) debit = 0;
    if (!isFinite(credit)) credit = 0;

    var isPayment = CARD_PAYMENT_DESC_RE_.test(desc);
    var isCredit = (creditRaw !== '' && Math.abs(credit) > 0) && Math.abs(debit) === 0;
    if (isPayment) {
      ignored++;
      continue;
    }
    if (isCredit) {
      if (looksLikeCashbackDesc_(desc) || !looksLikeRefundDesc_(desc)) {
        ignored++;
        continue;
      }
      rows.push({ date: date, desc: desc, rawAmount: Math.abs(credit), source: 'capone_csv', refund: true });
      continue;
    }
    if (Math.abs(debit) === 0) {
      ignored++;
      continue;
    }
    rows.push({ date: date, desc: desc, rawAmount: -Math.abs(debit), source: 'capone_csv' });
  }
  return { rows: rows, ignored: ignored };
}

function parseFoldCardCsv_(matrix, header) {
  var h = header.headers;
  var dateCol = colIndex_(h, ['transaction date', 'date', 'trans date', 'posted date', 'post date']);
  var descCol = colIndex_(h, ['merchant', 'merchant name', 'description', 'name', 'desc', 'payee']);
  var amtCol = colIndex_(h, ['amount', 'transaction amount', 'amount (usd)']);
  var debitCol = colIndex_(h, ['debit']);
  var creditCol = colIndex_(h, ['credit']);
  var typeCol = colIndex_(h, ['type', 'transaction type']);
  var statusCol = colIndex_(h, ['status', 'transaction status']);
  var rows = [];
  var ignored = 0;

  // First pass: collect candidate rows to infer the amount sign convention
  var candidates = [];
  var anyNegative = false;
  for (var i = header.index + 1; i < matrix.length; i++) {
    var cols = matrix[i];
    var date = normalizeDate_(cell_(cols, dateCol));
    if (!date) continue;
    var desc = cell_(cols, descCol);
    var type = cell_(cols, typeCol);
    var status = cell_(cols, statusCol);
    var amount = NaN;
    var fromDebitCredit = false;
    if (amtCol !== -1 && cell_(cols, amtCol) !== '') {
      amount = parseAmount_(cell_(cols, amtCol));
    } else if (debitCol !== -1 || creditCol !== -1) {
      fromDebitCredit = true;
      var debit = cell_(cols, debitCol) ? parseAmount_(cell_(cols, debitCol)) : 0;
      var credit = cell_(cols, creditCol) ? parseAmount_(cell_(cols, creditCol)) : 0;
      if (!isFinite(debit)) debit = 0;
      if (!isFinite(credit)) credit = 0;
      amount = Math.abs(debit) > 0 ? Math.abs(debit) : -Math.abs(credit);
    }
    if (!isFinite(amount)) continue;
    if (!fromDebitCredit && amount < 0) anyNegative = true;
    candidates.push({ date: date, desc: desc, type: type, status: status, amount: amount, fromDebitCredit: fromDebitCredit });
  }

  for (var c = 0; c < candidates.length; c++) {
    var row = candidates[c];
    if (row.status && CARD_SKIP_STATUS_RE_.test(row.status)) { ignored++; continue; }
    if (CARD_PAYMENT_DESC_RE_.test(row.desc)) { ignored++; continue; }
    if (looksLikeCashbackDesc_(row.desc)) { ignored++; continue; }

    var typeIsRefund = row.type && /refund|reversal|credit/i.test(row.type) && !/payment|cashback|reward/i.test(row.type);
    var expense = 0;
    if (row.fromDebitCredit) {
      // Debit/Credit columns: positive debit = expense, credit = payment/refund
      expense = row.amount;
    } else if (anyNegative) {
      // Signed convention: negative = expense, positive = payment/credit/refund
      expense = -row.amount;
    } else {
      // Positive-debit convention: positive = expense
      expense = row.amount;
      if (CARD_CREDIT_DESC_RE_.test(row.desc) && !looksLikeRefundDesc_(row.desc) && !typeIsRefund) { ignored++; continue; }
    }
    if (expense <= 0) {
      if (looksLikeRefundDesc_(row.desc) || typeIsRefund) {
        rows.push({ date: row.date, desc: row.desc, rawAmount: Math.abs(row.amount || expense), source: 'fold_card_csv', refund: true });
        continue;
      }
      ignored++;
      continue;
    }
    if (row.type && CARD_SKIP_TYPE_RE_.test(row.type) && !typeIsRefund) { ignored++; continue; }
    rows.push({ date: row.date, desc: row.desc, rawAmount: -Math.abs(expense), source: 'fold_card_csv' });
  }
  return { rows: rows, ignored: ignored };
}

function parseFoldCsv_(csvText) {
  var matrix = parseRfc4180Csv_(csvText);
  if (!matrix.length) return [];

  // Detect header row (e.g., date,desc,amount or Date,Description,Amount)
  var startIdx = 0;
  var dateCol = 0;
  var descCol = 1;
  var amtCol = 2;

  var first = matrix[0].map(function(c) { return String(c || '').trim().toLowerCase(); });
  if (first.indexOf('date') !== -1 && (first.indexOf('amount') !== -1 || first.indexOf('desc') !== -1 || first.indexOf('description') !== -1)) {
    startIdx = 1;
    dateCol = first.indexOf('date');
    descCol = first.indexOf('desc') !== -1 ? first.indexOf('desc') : first.indexOf('description');
    amtCol = first.indexOf('amount');
    if (descCol === -1) descCol = 1;
    if (amtCol === -1) amtCol = 2;
  }

  var rows = [];
  for (var i = startIdx; i < matrix.length; i++) {
    var cols = matrix[i];
    if (!cols || cols.length < 3) continue;
    var date = normalizeDate_(cols[dateCol]);
    var desc = String(cols[descCol] || '').trim();
    var rawAmount = parseAmount_(cols[amtCol]);
    if (!date || !isFinite(rawAmount)) continue;
    rows.push({ date: date, desc: desc, rawAmount: rawAmount });
  }
  return rows;
}

function parseRfc4180Csv_(text) {
  var s = String(text || '').replace(/^\uFEFF/, '');
  var rows = [];
  var row = [];
  var field = '';
  var inQuotes = false;

  for (var i = 0; i < s.length; i++) {
    var ch = s.charAt(i);
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < s.length && s.charAt(i + 1) === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r') {
        if (i + 1 < s.length && s.charAt(i + 1) === '\n') i++;
        row.push(field);
        if (row.some(function(v) { return v.trim() !== ''; })) rows.push(row);
        row = [];
        field = '';
      } else if (ch === '\n') {
        row.push(field);
        if (row.some(function(v) { return v.trim() !== ''; })) rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  row.push(field);
  if (row.some(function(v) { return v.trim() !== ''; })) rows.push(row);
  return rows;
}

function parseAmount_(val) {
  if (typeof val === 'number') return val;
  var s = String(val || '').trim();
  if (!s) return NaN;
  var neg = false;
  if (s.charAt(0) === '(' && s.charAt(s.length - 1) === ')') {
    neg = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[$,\s]/g, '');
  var n = Number(s);
  if (!isFinite(n)) return NaN;
  return neg ? -Math.abs(n) : n;
}

function normalizeDesc_(desc) {
  return String(desc || '').trim().toLowerCase().replace(/\s+/g, ' ');
}
