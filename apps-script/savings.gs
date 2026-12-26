/**
 * Family Budget — savings-account linking for sinking funds.
 *
 * Allowed accounts (no other M1 accounts):
 *   m1_hysa        M1 High-Yield Savings
 *   schwab_family  Schwab Family Saving
 *   navy_federal   Navy Federal savings
 *
 * Tabs created on first use (never delete existing tabs):
 *   SavingsBalances  — daily Plaid sync writes actual balances here. The app
 *                      only reads this tab. Missing or blank balances stay missing.
 *   SavingsAccounts  — per-account minimum balance kept aside by the household.
 *   FundTxLinks      — user categorization of a transaction as a sinking-fund
 *                      transfer. Daily sync must not overwrite this tab.
 *
 * Assigning money already in savings changes fund saved_amount only.
 * Monthly deposits and categorized bank transfers deduct the source month
 * and stay pending until a matching bank transaction is linked.
 */

var SAVINGS_ACCOUNT_CATALOG_ = [
  { account_id: 'm1_hysa', name: 'M1 High-Yield Savings' },
  { account_id: 'schwab_family', name: 'Schwab Family Saving' },
  { account_id: 'navy_federal', name: 'Navy Federal savings' }
];

var SAVINGS_BALANCE_HEADERS_ = ['account_id', 'account_name', 'balance', 'last_updated'];
var SAVINGS_ACCOUNT_HEADERS_ = ['account_id', 'account_name', 'minimum_balance', 'updated_at'];
var FUND_TX_LINK_HEADERS_ = [
  'tx_id', 'fund_id', 'role', 'pair_tx_id', 'move_id', 'applied',
  'previous_category', 'previous_excluded', 'previous_reason', 'updated_at'
];
var FUND_MOVE_HEADERS_V2_ = ['id', 'month', 'fund_id', 'amount', 'kind', 'created_at', 'tx_id', 'status', 'pair_tx_id', 'account_id'];
var SINKING_HEADERS_V2_ = ['id', 'name', 'goal_amount', 'saved_amount', 'monthly_target', 'target_date', 'icon', 'updated_at', 'account_id'];

function savingsAccountById_(id) {
  var key = String(id || '').trim();
  for (var i = 0; i < SAVINGS_ACCOUNT_CATALOG_.length; i++) {
    if (SAVINGS_ACCOUNT_CATALOG_[i].account_id === key) return SAVINGS_ACCOUNT_CATALOG_[i];
  }
  return null;
}

function normalizeAccountId_(val) {
  var id = String(val || '').trim();
  if (!id) return '';
  if (!savingsAccountById_(id)) {
    throw makeError_('VALIDATION', 'Savings account must be M1 High-Yield Savings, Schwab Family Saving, or Navy Federal savings');
  }
  return id;
}

function ensureSheetWithHeaders_(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    return sheet;
  }
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var existing = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var have = {};
  for (var i = 0; i < existing.length; i++) {
    var h = String(existing[i] || '').trim();
    if (h) have[h] = true;
  }
  var missing = [];
  for (var j = 0; j < headers.length; j++) {
    if (!have[headers[j]]) missing.push(headers[j]);
  }
  if (missing.length) {
    var start = sheet.getLastColumn() + 1;
    if (sheet.getLastRow() === 0) start = 1;
    sheet.getRange(1, start, 1, missing.length).setValues([missing]);
  }
  return sheet;
}

function ensureSinkingAccountColumn_(ss) {
  var sheet = getSinkingSheet_(ss, false);
  if (!sheet) return null;
  return ensureSheetWithHeaders_(ss, 'SinkingFunds', SINKING_HEADERS_V2_);
}

function ensureFundMoveColumns_(ss) {
  var sheet = getFundMovesSheet_(ss, false);
  if (!sheet) return null;
  return ensureSheetWithHeaders_(ss, 'FundMoves', FUND_MOVE_HEADERS_V2_);
}

function parseOptionalBalance_(val) {
  if (val === '' || val === null || val === undefined) return null;
  var n = typeof val === 'number' ? val : parseAmount_(String(val));
  if (!isFinite(n)) return null;
  return roundCents_(n);
}

function formatLastUpdated_(val) {
  if (val === null || val === undefined || val === '') return '';
  if (Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime())) {
    return val.toISOString();
  }
  return String(val).trim();
}

function readSavingsBalances_(ss) {
  var sheet = ss.getSheetByName('SavingsBalances');
  var byId = {};
  if (!sheet) return byId;
  var table = readTable_(sheet);
  for (var i = 0; i < table.rows.length; i++) {
    var row = table.rows[i];
    var id = String(row.account_id || '').trim();
    if (!savingsAccountById_(id)) continue;
    byId[id] = {
      account_id: id,
      balance: parseOptionalBalance_(row.balance),
      last_updated: formatLastUpdated_(row.last_updated)
    };
  }
  return byId;
}

function readSavingsMinimums_(ss) {
  var sheet = ss.getSheetByName('SavingsAccounts');
  var byId = {};
  if (!sheet) return byId;
  var table = readTable_(sheet);
  for (var i = 0; i < table.rows.length; i++) {
    var row = table.rows[i];
    var id = String(row.account_id || '').trim();
    if (!savingsAccountById_(id)) continue;
    byId[id] = {
      account_id: id,
      minimum_balance: parseNonNegative_(row.minimum_balance === '' ? 0 : row.minimum_balance, 'minimum_balance'),
      updated_at: formatLastUpdated_(row.updated_at),
      _row: row._row
    };
  }
  return byId;
}

function writeSavingsMinimum_(ss, accountId, minimum) {
  var sheet = ensureSheetWithHeaders_(ss, 'SavingsAccounts', SAVINGS_ACCOUNT_HEADERS_);
  var catalog = savingsAccountById_(accountId);
  var existing = readSavingsMinimums_(ss)[accountId];
  var now = nowIso_();
  var values = [accountId, catalog.name, roundCents_(minimum), now];
  if (existing) {
    sheet.getRange(existing._row, 1, 1, 4).setValues([values]);
  } else {
    sheet.appendRow(values);
  }
}

function txDirectionFromKey_(dedupeKey) {
  var key = String(dedupeKey || '').trim();
  if (!key) return '';
  var parts = key.split('|');
  if (parts.length < 3) return '';
  var cents = Number(parts[2]);
  if (!isFinite(cents) || cents === 0) return '';
  return cents < 0 ? 'out' : 'in';
}

function readFundTxLinks_(ss) {
  var sheet = ss.getSheetByName('FundTxLinks');
  if (!sheet) return [];
  var table = readTable_(sheet);
  var out = [];
  for (var i = 0; i < table.rows.length; i++) {
    var row = table.rows[i];
    var txId = String(row.tx_id || '').trim();
    if (!txId) continue;
    out.push({
      tx_id: txId,
      fund_id: String(row.fund_id || '').trim(),
      role: String(row.role || 'primary').trim() || 'primary',
      pair_tx_id: String(row.pair_tx_id || '').trim(),
      move_id: String(row.move_id || '').trim(),
      applied: isTruthy_(row.applied),
      previous_category: String(row.previous_category || ''),
      previous_excluded: isExcludedCell_(row.previous_excluded),
      previous_reason: String(row.previous_reason || ''),
      updated_at: formatLastUpdated_(row.updated_at),
      _row: row._row
    });
  }
  return out;
}

function findFundTxLink_(links, txId) {
  for (var i = 0; i < links.length; i++) {
    if (links[i].tx_id === txId) return links[i];
  }
  return null;
}

function writeFundTxLink_(ss, link) {
  var sheet = ensureSheetWithHeaders_(ss, 'FundTxLinks', FUND_TX_LINK_HEADERS_);
  var existing = findFundTxLink_(readFundTxLinks_(ss), link.tx_id);
  var values = [
    link.tx_id,
    link.fund_id,
    link.role || 'primary',
    link.pair_tx_id || '',
    link.move_id || '',
    link.applied ? true : false,
    link.previous_category || '',
    link.previous_excluded ? true : false,
    link.previous_reason || '',
    nowIso_()
  ];
  if (existing) {
    sheet.getRange(existing._row, 1, 1, values.length).setValues([values]);
  } else {
    sheet.appendRow(values);
  }
}

function deleteFundTxLink_(ss, txId) {
  var sheet = ss.getSheetByName('FundTxLinks');
  if (!sheet) return;
  var link = findFundTxLink_(readFundTxLinks_(ss), txId);
  if (link) sheet.deleteRow(link._row);
}

function readFundMovesV2_(ss) {
  var sheet = getFundMovesSheet_(ss, false);
  if (!sheet) return [];
  ensureFundMoveColumns_(ss);
  var table = readTable_(sheet);
  var out = [];
  for (var i = 0; i < table.rows.length; i++) {
    var row = table.rows[i];
    var month = readFundMonth_(row.month);
    if (!month && !row.id) continue;
    out.push({
      id: String(row.id || ''),
      month: month,
      fund_id: String(row.fund_id || ''),
      amount: roundCents_(row.amount),
      kind: String(row.kind || ''),
      created_at: formatLastUpdated_(row.created_at),
      tx_id: String(row.tx_id || ''),
      status: String(row.status || ''),
      pair_tx_id: String(row.pair_tx_id || ''),
      account_id: String(row.account_id || ''),
      _row: row._row
    });
  }
  return out;
}

function writeFundMoveRow_(ss, move) {
  var sheet = ensureFundMoveColumns_(ss) || getFundMovesSheet_(ss, true);
  ensureFundMoveColumns_(ss);
  sheet = getFundMovesSheet_(ss, true);
  var row = move._row || (sheet.getLastRow() + 1);
  sheet.getRange(row, 2, 1, 1).setNumberFormat('@');
  sheet.getRange(row, 1, 1, FUND_MOVE_HEADERS_V2_.length).setValues([[
    move.id,
    move.month,
    move.fund_id,
    roundCents_(move.amount),
    move.kind,
    move.created_at || nowIso_(),
    move.tx_id || '',
    move.status || '',
    move.pair_tx_id || '',
    move.account_id || ''
  ]]);
}

function appendFundMoveV2_(ss, month, fundId, amount, kind, extra) {
  extra = extra || {};
  var move = {
    id: 'fm-' + Utilities.getUuid().replace(/-/g, '').slice(0, 10),
    month: month,
    fund_id: fundId,
    amount: roundCents_(amount),
    kind: kind,
    created_at: nowIso_(),
    tx_id: extra.tx_id || '',
    status: extra.status || '',
    pair_tx_id: extra.pair_tx_id || '',
    account_id: extra.account_id || ''
  };
  writeFundMoveRow_(ss, move);
  return move;
}

function findPendingDeposit_(ss, fundId, amount) {
  var moves = readFundMovesV2_(ss);
  var target = roundCents_(amount);
  for (var i = 0; i < moves.length; i++) {
    var mv = moves[i];
    if (mv.fund_id !== fundId) continue;
    if (mv.kind !== 'deposit' && mv.kind !== 'sweep' && mv.kind !== 'save' && mv.kind !== 'create') continue;
    if (mv.status !== 'pending') continue;
    if (Math.round(Math.abs(mv.amount) * 100) !== Math.round(target * 100)) continue;
    return mv;
  }
  return null;
}

function pendingAmountForFund_(ss, fundId) {
  var moves = readFundMovesV2_(ss);
  var total = 0;
  for (var i = 0; i < moves.length; i++) {
    if (moves[i].fund_id === fundId && moves[i].status === 'pending' && moves[i].amount > 0) {
      total = roundCents_(total + moves[i].amount);
    }
  }
  return total;
}

function markMovePosted_(ss, move, txId, pairTxId) {
  move.status = 'posted';
  move.tx_id = txId || move.tx_id;
  move.pair_tx_id = pairTxId || move.pair_tx_id;
  writeFundMoveRow_(ss, move);
}

function daysBetween_(a, b) {
  var da = Date.parse(String(a || '') + 'T00:00:00Z');
  var db = Date.parse(String(b || '') + 'T00:00:00Z');
  if (!isFinite(da) || !isFinite(db)) return 999;
  return Math.abs(da - db) / 86400000;
}

function findOppositeTransfer_(ss, tx, fundId) {
  var direction = txDirectionFromKey_(tx.dedupe_key);
  if (!direction) return null;
  var want = direction === 'out' ? 'in' : 'out';
  var table = readTable_(getTab_(ss, 'Transactions'));
  var links = readFundTxLinks_(ss);
  var amount = roundCents_(tx.amount);
  var date = formatSheetDate_(tx.date);
  for (var i = 0; i < table.rows.length; i++) {
    var row = table.rows[i];
    var otherId = String(row.tx_id || '');
    if (!otherId || otherId === String(tx.tx_id)) continue;
    if (Math.round(roundCents_(row.amount) * 100) !== Math.round(amount * 100)) continue;
    if (txDirectionFromKey_(row.dedupe_key) !== want) continue;
    if (daysBetween_(date, formatSheetDate_(row.date)) > 5) continue;
    var link = findFundTxLink_(links, otherId);
    if (link && link.fund_id === fundId) {
      return { row: row, link: link };
    }
  }
  return null;
}

function restoreLinkedTransaction_(ss, txId) {
  var link = findFundTxLink_(readFundTxLinks_(ss), txId);
  if (!link) return;
  var sheet = getTab_(ss, 'Transactions');
  var table = readTable_(sheet);
  var found = findTxRow_(table, txId);
  if (found) {
    var date = formatSheetDate_(found.date);
    var month = formatSheetMonth_(found.month) || (date ? date.slice(0, 7) : '');
    writeTransactionRow_(sheet, found._row, [
      txId,
      date,
      month,
      String(found.description || ''),
      roundCents_(found.amount),
      link.previous_category || String(found.category || ''),
      String(found.source || 'manual'),
      String(found.dedupe_key || ''),
      link.previous_excluded,
      link.previous_reason || '',
      String(found.created_at || nowIso_()),
      nowIso_()
    ]);
  }
  deleteFundTxLink_(ss, txId);
}

function reverseAppliedFundLink_(ss, link) {
  if (!link || !link.applied) return;
  var funds = readSinkingFunds_(ss);
  var fund = findFund_(funds, link.fund_id);
  var sheet = getSinkingSheet_(ss, false);
  if (fund && sheet) {
    var move = null;
    var moves = readFundMovesV2_(ss);
    for (var i = 0; i < moves.length; i++) {
      if (moves[i].id === link.move_id) move = moves[i];
    }
    var amount = move ? Math.abs(move.amount) : 0;
    if (!amount) {
      var txTable = readTable_(getTab_(ss, 'Transactions'));
      var tx = findTxRow_(txTable, link.tx_id);
      amount = tx ? roundCents_(tx.amount) : 0;
    }
    fund.saved_amount = Math.max(0, roundCents_(fund.saved_amount - amount));
    fund.updated_at = nowIso_();
    writeFundRow_(sheet, fund._row, fund);
    if (move && move._row) {
      getFundMovesSheet_(ss, false).deleteRow(move._row);
    }
  }
}

function applyFundCategorization_(ss, txRow, fundId) {
  var fund = findFund_(readSinkingFunds_(ss), fundId);
  if (!fund) throw makeError_('NOT_FOUND', 'Sinking fund not found: ' + fundId);
  if (isIncomeCategory_(txRow.category)) {
    throw makeError_('VALIDATION', 'Income rows cannot be moved to a sinking fund');
  }

  var existing = findFundTxLink_(readFundTxLinks_(ss), String(txRow.tx_id));
  if (existing && existing.fund_id === fundId) {
    return { matched: existing.role !== 'primary' || !existing.applied, link: existing, fund: fund };
  }
  if (existing) undoFundCategorization_(ss, String(txRow.tx_id), false);

  var amount = roundCents_(txRow.amount);
  var month = formatSheetMonth_(txRow.month) || formatSheetDate_(txRow.date).slice(0, 7);
  var previous = {
    previous_category: String(txRow.category || ''),
    previous_excluded: isExcludedCell_(txRow.excluded),
    previous_reason: String(txRow.exclude_reason || '')
  };

  var pending = findPendingDeposit_(ss, fundId, amount);
  var opposite = findOppositeTransfer_(ss, txRow, fundId);
  var applied = true;
  var role = 'primary';
  var pairTxId = '';
  var moveId = '';

  if (pending) {
    applied = false;
    role = 'pending_match';
    moveId = pending.id;
    markMovePosted_(ss, pending, String(txRow.tx_id), '');
  } else if (opposite && opposite.link) {
    applied = false;
    role = 'pair';
    pairTxId = String(opposite.row.tx_id);
    moveId = opposite.link.move_id;
    opposite.link.pair_tx_id = String(txRow.tx_id);
    writeFundTxLink_(ss, opposite.link);
    var moves = readFundMovesV2_(ss);
    for (var m = 0; m < moves.length; m++) {
      if (moves[m].id === moveId) {
        moves[m].pair_tx_id = String(txRow.tx_id);
        if (moves[m].status === 'pending') moves[m].status = 'posted';
        writeFundMoveRow_(ss, moves[m]);
      }
    }
  } else {
    assertMonthCanFund_(ss, month, amount);
    var sinking = getSinkingSheet_(ss, false);
    fund.saved_amount = roundCents_(fund.saved_amount + amount);
    fund.updated_at = nowIso_();
    writeFundRow_(sinking, fund._row, fund);
    var move = appendFundMoveV2_(ss, month, fund.id, amount, 'transfer', {
      tx_id: String(txRow.tx_id),
      status: 'posted',
      account_id: fund.account_id || ''
    });
    moveId = move.id;
  }

  writeFundTxLink_(ss, {
    tx_id: String(txRow.tx_id),
    fund_id: fundId,
    role: role,
    pair_tx_id: pairTxId,
    move_id: moveId,
    applied: applied,
    previous_category: previous.previous_category,
    previous_excluded: previous.previous_excluded,
    previous_reason: previous.previous_reason
  });

  return { matched: !applied, role: role, fund: fund, month: month, amount: amount };
}

function undoFundCategorization_(ss, txId, restoreTx) {
  var link = findFundTxLink_(readFundTxLinks_(ss), txId);
  if (!link) return null;
  if (link.applied) reverseAppliedFundLink_(ss, link);
  if (link.role === 'pending_match' && link.move_id) {
    var moves = readFundMovesV2_(ss);
    for (var i = 0; i < moves.length; i++) {
      if (moves[i].id === link.move_id) {
        moves[i].status = 'pending';
        moves[i].tx_id = '';
        writeFundMoveRow_(ss, moves[i]);
      }
    }
  }
  if (link.pair_tx_id) {
    var pair = findFundTxLink_(readFundTxLinks_(ss), link.pair_tx_id);
    if (pair && pair.pair_tx_id === txId) {
      pair.pair_tx_id = '';
      writeFundTxLink_(ss, pair);
    }
  }
  if (restoreTx !== false) restoreLinkedTransaction_(ss, txId);
  else deleteFundTxLink_(ss, txId);
  return link;
}

function overlayFundLinksOnTransactions_(ss) {
  var links = readFundTxLinks_(ss);
  if (!links.length) return;
  var funds = readSinkingFunds_(ss);
  var sheet = getTab_(ss, 'Transactions');
  var table = readTable_(sheet);
  for (var i = 0; i < links.length; i++) {
    var link = links[i];
    var found = findTxRow_(table, link.tx_id);
    if (!found) continue;
    var fund = findFund_(funds, link.fund_id);
    var wantCat = fund ? fund.name : String(found.category || '');
    var cat = String(found.category || '');
    var excluded = isExcludedCell_(found.excluded);
    var reason = String(found.exclude_reason || '');
    if (cat === wantCat && excluded && reason === 'sinking_fund') continue;
    var date = formatSheetDate_(found.date);
    var month = formatSheetMonth_(found.month) || (date ? date.slice(0, 7) : '');
    writeTransactionRow_(sheet, found._row, [
      String(found.tx_id),
      date,
      month,
      String(found.description || ''),
      roundCents_(found.amount),
      wantCat,
      String(found.source || 'manual'),
      String(found.dedupe_key || ''),
      true,
      'sinking_fund',
      String(found.created_at || nowIso_()),
      String(found.updated_at || nowIso_())
    ]);
  }
}

function autoMatchPendingTransfers_(ss) {
  var moves = readFundMovesV2_(ss);
  var pending = [];
  for (var i = 0; i < moves.length; i++) {
    if (moves[i].status === 'pending' && moves[i].amount > 0) pending.push(moves[i]);
  }
  if (!pending.length) return;
  var table = readTable_(getTab_(ss, 'Transactions'));
  var links = readFundTxLinks_(ss);
  var linked = {};
  for (var l = 0; l < links.length; l++) linked[links[l].tx_id] = true;

  for (var p = 0; p < pending.length; p++) {
    var mv = pending[p];
    var createdDate = String(mv.created_at || '').slice(0, 10);
    for (var t = 0; t < table.rows.length; t++) {
      var row = table.rows[t];
      var txId = String(row.tx_id || '');
      if (!txId || linked[txId]) continue;
      if (Math.round(roundCents_(row.amount) * 100) !== Math.round(Math.abs(mv.amount) * 100)) continue;
      var reason = String(row.exclude_reason || '');
      var excluded = isExcludedCell_(row.excluded);
      var looksLikeTransfer = excluded && (reason === 'internal_transfer' || reason === 'savings_investment' || reason === 'internal_transfer');
      if (!looksLikeTransfer) continue;
      var txDate = formatSheetDate_(row.date);
      if (createdDate && txDate && txDate < createdDate) continue;
      applyFundCategorization_(ss, row, mv.fund_id);
      linked[txId] = true;
      break;
    }
  }
}

function accountSnapshot_(ss, accountId, funds, balances, minimums) {
  var catalog = savingsAccountById_(accountId);
  var bal = balances[accountId] || {};
  var minRow = minimums[accountId] || {};
  var minimum = roundCents_(minRow.minimum_balance || 0);
  var balanceMissing = bal.balance === null || bal.balance === undefined;
  var balance = balanceMissing ? null : roundCents_(bal.balance);
  var available = balanceMissing ? null : roundCents_(Math.max(0, balance - minimum));
  var linked = [];
  var allocated = 0;
  var pendingTotal = 0;
  for (var i = 0; i < funds.length; i++) {
    if (String(funds[i].account_id || '') !== accountId) continue;
    var pending = pendingAmountForFund_(ss, funds[i].id);
    pendingTotal = roundCents_(pendingTotal + pending);
    allocated = roundCents_(allocated + Number(funds[i].saved_amount || 0));
    linked.push({
      id: funds[i].id,
      name: funds[i].name,
      icon: funds[i].icon,
      saved_amount: funds[i].saved_amount,
      pending_amount: pending,
      goal_amount: funds[i].goal_amount
    });
  }
  var unassigned = available === null ? null : roundCents_(available - allocated);
  var over = available !== null && allocated - available > 0.001;
  return {
    account_id: accountId,
    name: catalog.name,
    balance: balance,
    balance_missing: balanceMissing,
    last_updated: bal.last_updated || '',
    minimum_balance: minimum,
    available_for_funds: available,
    allocated: allocated,
    unassigned: unassigned,
    over_allocated: over,
    over_amount: over ? roundCents_(allocated - available) : 0,
    pending_total: pendingTotal,
    funds: linked
  };
}

function buildSavingsPayload_(ss) {
  ensureSinkingAccountColumn_(ss);
  var funds = readSinkingFunds_(ss);
  var balances = readSavingsBalances_(ss);
  var minimums = readSavingsMinimums_(ss);
  var accounts = [];
  for (var i = 0; i < SAVINGS_ACCOUNT_CATALOG_.length; i++) {
    accounts.push(accountSnapshot_(ss, SAVINGS_ACCOUNT_CATALOG_[i].account_id, funds, balances, minimums));
  }
  return accounts;
}

function attachSavingsToBudget_(ss, payload) {
  overlayFundLinksOnTransactions_(ss);
  autoMatchPendingTransfers_(ss);
  overlayFundLinksOnTransactions_(ss);

  var funds = readSinkingFunds_(ss).map(function(f) {
    var pub = publicFund_(f);
    pub.account_id = f.account_id || '';
    var acct = savingsAccountById_(f.account_id);
    pub.account_name = acct ? acct.name : '';
    pub.pending_amount = pendingAmountForFund_(ss, f.id);
    return pub;
  });
  payload.sinking_funds = funds;
  payload.savings_accounts = buildSavingsPayload_(ss);

  var links = readFundTxLinks_(ss);
  var linkByTx = {};
  for (var i = 0; i < links.length; i++) linkByTx[links[i].tx_id] = links[i];
  var fundById = {};
  for (var f = 0; f < funds.length; f++) fundById[funds[f].id] = funds[f];

  var table = readTable_(getTab_(ss, 'Transactions'));
  var dirById = {};
  for (var r = 0; r < table.rows.length; r++) {
    dirById[String(table.rows[r].tx_id || '')] = txDirectionFromKey_(table.rows[r].dedupe_key);
  }

  var txs = payload.transactions || [];
  for (var t = 0; t < txs.length; t++) {
    var tx = txs[t];
    tx.direction = dirById[tx.tx_id] || '';
    var link = linkByTx[tx.tx_id];
    if (link) {
      var fund = fundById[link.fund_id];
      tx.fund_id = link.fund_id;
      tx.fund_name = fund ? fund.name : '';
      tx.fund_role = link.role;
      tx.category = fund ? fund.name : tx.category;
      tx.excluded = true;
      tx.exclude_reason = 'sinking_fund';
      tx.type = 'expense';
    } else {
      tx.fund_id = '';
      tx.fund_name = '';
      tx.fund_role = '';
    }
  }
  payload.transactions = txs;
  payload.excluded_count = txs.filter(function(tx) { return tx.excluded === true; }).length;
  return payload;
}

function handleSavingsAccountSave_(ss, req) {
  var accountId = normalizeAccountId_(req.account_id);
  if (!accountId) throw makeError_('VALIDATION', 'account_id is required');
  var minimum = parseNonNegative_(req.minimum_balance, 'minimum_balance');
  writeSavingsMinimum_(ss, accountId, minimum);
  return {
    saved: true,
    account: accountSnapshot_(ss, accountId, readSinkingFunds_(ss), readSavingsBalances_(ss), readSavingsMinimums_(ss)),
    savings_accounts: buildSavingsPayload_(ss)
  };
}

function handleSavingsAllocate_(ss, req) {
  var accountId = normalizeAccountId_(req.account_id);
  if (!accountId) throw makeError_('VALIDATION', 'account_id is required');
  if (req.minimum_balance !== undefined) {
    writeSavingsMinimum_(ss, accountId, parseNonNegative_(req.minimum_balance, 'minimum_balance'));
  }
  var allocations = req.allocations;
  if (!Array.isArray(allocations)) throw makeError_('VALIDATION', 'allocations must be a list');

  ensureSinkingAccountColumn_(ss);
  var sheet = getSinkingSheet_(ss, true);
  var funds = readSinkingFunds_(ss);
  var now = nowIso_();

  for (var i = 0; i < allocations.length; i++) {
    var item = allocations[i] || {};
    var fid = String(item.fund_id || item.id || '').trim();
    if (!fid) throw makeError_('VALIDATION', 'Each allocation needs a fund_id');
    var fund = findFund_(funds, fid);
    if (!fund) throw makeError_('NOT_FOUND', 'Sinking fund not found: ' + fid);
    var amt = parseNonNegative_(item.amount !== undefined ? item.amount : item.saved_amount, 'amount');
    fund.account_id = accountId;
    fund.saved_amount = amt;
    fund.updated_at = now;
    writeFundRow_(sheet, fund._row, fund);
  }

  var snapshot = accountSnapshot_(ss, accountId, readSinkingFunds_(ss), readSavingsBalances_(ss), readSavingsMinimums_(ss));
  return {
    saved: true,
    assigned_existing_savings: true,
    month_unchanged: true,
    account: snapshot,
    warning: snapshot.over_allocated
      ? ('Allocations exceed the ' + formatMoneyPlain_(snapshot.available_for_funds) + ' above the minimum by ' + formatMoneyPlain_(snapshot.over_amount) + '.')
      : '',
    savings_accounts: buildSavingsPayload_(ss),
    sinking_funds: readSinkingFunds_(ss).map(publicFund_)
  };
}

function handleFundLink_(ss, req) {
  var id = String(req.id || req.fund_id || '').trim();
  if (!id) throw makeError_('VALIDATION', 'id is required');
  ensureSinkingAccountColumn_(ss);
  var sheet = getSinkingSheet_(ss, false);
  var fund = sheet ? findFund_(readSinkingFunds_(ss), id) : null;
  if (!fund) throw makeError_('NOT_FOUND', 'Sinking fund not found: ' + id);
  fund.account_id = req.account_id === undefined ? fund.account_id : normalizeAccountId_(req.account_id);
  fund.updated_at = nowIso_();
  writeFundRow_(sheet, fund._row, fund);
  return {
    saved: true,
    fund: publicFund_(fund),
    sinking_funds: readSinkingFunds_(ss).map(publicFund_),
    savings_accounts: buildSavingsPayload_(ss)
  };
}
