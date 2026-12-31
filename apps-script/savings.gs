/**
 * Family Budget — savings-account linking for sinking funds.
 *
 * Allowed accounts:
 *   schwab_family  Schwab Family Saving      Plaid-synced
 *   navy_federal   Navy Federal savings      Plaid-synced
 *   fold_reserve   Fold Reserve              manual (household edits the balance)
 *
 * Tabs created on first use (never delete existing tabs):
 *   SavingsBalances  — daily Plaid sync writes Plaid account balances here.
 *                      Fold Reserve is written only by the app. Missing or
 *                      blank balances stay missing. Daily sync upserts Plaid
 *                      rows only, so a Fold Reserve row is left untouched.
 *   SavingsAccounts  — per-account minimum balance kept aside by the household.
 *   FundTxLinks      — user categorization of a transaction as a sinking-fund
 *                      transfer. Daily sync must not overwrite this tab.
 *
 * Assigning money already in savings changes fund saved_amount only.
 * Monthly deposits and categorized bank transfers deduct the source month
 * and stay pending until a matching bank transaction is linked, or until
 * the household taps Transferred on a Fold Reserve fund. An unlinked
 * completed Fold Reserve deposit can still match a later transfer so the
 * month and fund are not counted twice.
 */

var SAVINGS_ACCOUNT_CATALOG_ = [
  { account_id: 'schwab_family', name: 'Schwab Family Saving', is_manual: false, source: 'plaid' },
  { account_id: 'navy_federal', name: 'Navy Federal savings', is_manual: false, source: 'plaid' },
  { account_id: 'fold_reserve', name: 'Fold Reserve', is_manual: true, source: 'manual' }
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

function isManualSavingsAccount_(id) {
  var catalog = savingsAccountById_(id);
  return !!(catalog && catalog.is_manual);
}

function normalizeAccountId_(val) {
  var id = String(val || '').trim();
  if (!id) return '';
  if (!savingsAccountById_(id)) {
    throw makeError_('VALIDATION', 'Savings account must be Schwab Family Saving, Navy Federal savings, or Fold Reserve');
  }
  return id;
}

function ensureSheetWithHeaders_(ss, name, headers) {
  if (REQUEST_CACHE_ && REQUEST_CACHE_.ensured[name]) {
    var cachedSheet = ss.getSheetByName(name);
    if (cachedSheet) return cachedSheet;
  }
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    if (REQUEST_CACHE_) REQUEST_CACHE_.ensured[name] = true;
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
  if (REQUEST_CACHE_) REQUEST_CACHE_.ensured[name] = true;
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

function writeSavingsBalance_(ss, accountId, balance) {
  var sheet = ensureSheetWithHeaders_(ss, 'SavingsBalances', SAVINGS_BALANCE_HEADERS_);
  var catalog = savingsAccountById_(accountId);
  var table = readTable_(sheet);
  var rowIndex = 0;
  for (var i = 0; i < table.rows.length; i++) {
    if (String(table.rows[i].account_id || '').trim() === accountId) {
      rowIndex = table.rows[i]._row;
      break;
    }
  }
  var values = [accountId, catalog.name, roundCents_(balance), nowIso_()];
  if (rowIndex) {
    sheet.getRange(rowIndex, 1, 1, 4).setValues([values]);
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

function releasePendingFundAmount_(ss, fundId, amount, preferredMonth) {
  var remaining = roundCents_(amount);
  if (!(remaining > 0) || !fundId) return 0;
  var pending = [];
  var moves = readFundMovesV2_(ss);
  for (var i = 0; i < moves.length; i++) {
    var mv = moves[i];
    if (mv.fund_id !== fundId) continue;
    if (mv.status !== 'pending') continue;
    if (!(mv.amount > 0)) continue;
    pending.push(mv);
  }
  pending.sort(function(a, b) {
    var aPref = preferredMonth && a.month === preferredMonth ? 0 : 1;
    var bPref = preferredMonth && b.month === preferredMonth ? 0 : 1;
    if (aPref !== bPref) return aPref - bPref;
    return String(b.created_at || '').localeCompare(String(a.created_at || ''));
  });
  var released = 0;
  for (var p = 0; p < pending.length && remaining > 0.001; p++) {
    var take = roundCents_(Math.min(pending[p].amount, remaining));
    pending[p].amount = roundCents_(pending[p].amount - take);
    if (!(pending[p].amount > 0)) {
      pending[p].amount = 0;
      pending[p].status = 'cancelled';
    }
    writeFundMoveRow_(ss, pending[p]);
    remaining = roundCents_(remaining - take);
    released = roundCents_(released + take);
  }
  return released;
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

function sameAmount_(a, b) {
  return Math.round(roundCents_(a) * 100) === Math.round(roundCents_(b) * 100);
}

function isUnlinkedCompletedManualMove_(mv) {
  if (!mv || mv.status !== 'completed') return false;
  if (String(mv.tx_id || '').trim()) return false;
  if (!(mv.amount > 0)) return false;
  return isManualSavingsAccount_(mv.account_id);
}

function isMoveMatchCandidate_(candidate) {
  return !!(candidate && (candidate.kind === 'pending' || candidate.kind === 'completed'));
}

function listMatchCandidates_(ss, txRow, fundId) {
  var amount = roundCents_(txRow.amount);
  var direction = txDirectionFromKey_(txRow.dedupe_key);
  var candidates = [];
  var moves = readFundMovesV2_(ss);
  for (var i = 0; i < moves.length; i++) {
    var mv = moves[i];
    if (mv.fund_id !== fundId || !(mv.amount > 0)) continue;
    if (!sameAmount_(mv.amount, amount)) continue;
    if (mv.status === 'pending' && !String(mv.tx_id || '').trim()) {
      candidates.push({
        kind: 'pending',
        move_id: mv.id,
        amount: Math.abs(mv.amount),
        label: 'Manual deposit of ' + formatMoneyPlain_(Math.abs(mv.amount)) + ' already counted'
      });
      continue;
    }
    if (isUnlinkedCompletedManualMove_(mv)) {
      candidates.push({
        kind: 'completed',
        move_id: mv.id,
        amount: Math.abs(mv.amount),
        label: 'Fold Reserve deposit of ' + formatMoneyPlain_(Math.abs(mv.amount)) + ' already counted'
      });
    }
  }

  var table = readTable_(getTab_(ss, 'Transactions'));
  var links = readFundTxLinks_(ss);
  var txById = {};
  for (var t = 0; t < table.rows.length; t++) txById[String(table.rows[t].tx_id || '')] = table.rows[t];

  for (var l = 0; l < links.length; l++) {
    var link = links[l];
    if (link.fund_id !== fundId || link.tx_id === String(txRow.tx_id)) continue;
    if (link.pair_tx_id) continue;
    var other = txById[link.tx_id];
    if (!other || !sameAmount_(other.amount, amount)) continue;
    var otherDir = txDirectionFromKey_(other.dedupe_key);
    var opposite = direction && otherDir && direction !== otherDir;
    var unknown = !direction || !otherDir;
    if (!opposite && !unknown) continue;
    candidates.push({
      kind: 'transfer',
      tx_id: link.tx_id,
      move_id: link.move_id,
      amount: roundCents_(other.amount),
      description: String(other.description || ''),
      date: formatSheetDate_(other.date),
      label: (unknown ? 'Possible same transfer' : 'Other side of a transfer') + ': ' + String(other.description || link.tx_id)
    });
  }
  return candidates;
}

function findOppositeTransfer_(ss, tx, fundId) {
  var candidates = listMatchCandidates_(ss, tx, fundId);
  for (var i = 0; i < candidates.length; i++) {
    if (candidates[i].kind === 'transfer') {
      var table = readTable_(getTab_(ss, 'Transactions'));
      var row = findTxRow_(table, candidates[i].tx_id);
      var link = findFundTxLink_(readFundTxLinks_(ss), candidates[i].tx_id);
      if (row && link) return { row: row, link: link };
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

function previewFundMatch_(ss, txRow, fundId) {
  var candidates = listMatchCandidates_(ss, txRow, fundId);
  if (!candidates.length) return { needs_match_choice: false, candidates: [] };
  return {
    needs_match_choice: true,
    candidates: candidates,
    message: 'This ' + formatMoneyPlain_(txRow.amount) + ' may already be counted. Link it to the existing deposit or transfer, or count it separately.'
  };
}

function applyFundCategorization_(ss, txRow, fundId, choice) {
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

  var action = choice && choice.action ? String(choice.action) : '';
  var candidates = listMatchCandidates_(ss, txRow, fundId);
  if (candidates.length && action !== 'link' && action !== 'separate') {
    return previewFundMatch_(ss, txRow, fundId);
  }

  var applied = true;
  var role = 'primary';
  var pairTxId = '';
  var moveId = '';

  if (action === 'link') {
    var pending = null;
    var pairCandidate = null;
    for (var c = 0; c < candidates.length; c++) {
      if (choice.move_id && candidates[c].move_id === choice.move_id && isMoveMatchCandidate_(candidates[c])) pending = candidates[c];
      if (choice.tx_id && candidates[c].tx_id === choice.tx_id) pairCandidate = candidates[c];
    }
    if (!pending && !pairCandidate) {
      if (isMoveMatchCandidate_(candidates[0])) pending = candidates[0];
      else pairCandidate = candidates[0];
    }
    if (pending) {
      var movesPending = readFundMovesV2_(ss);
      var pendingMove = null;
      for (var p = 0; p < movesPending.length; p++) {
        if (movesPending[p].id === pending.move_id) pendingMove = movesPending[p];
      }
      if (!pendingMove) throw makeError_('NOT_FOUND', 'Pending deposit not found');
      if (String(pendingMove.tx_id || '').trim()) {
        throw makeError_('VALIDATION', 'That deposit is already linked to a transfer');
      }
      applied = false;
      moveId = pendingMove.id;
      if (pendingMove.status === 'completed' && isUnlinkedCompletedManualMove_(pendingMove)) {
        role = 'completed_match';
        pendingMove.tx_id = String(txRow.tx_id);
        writeFundMoveRow_(ss, pendingMove);
      } else if (pendingMove.status === 'pending') {
        role = 'pending_match';
        markMovePosted_(ss, pendingMove, String(txRow.tx_id), '');
      } else {
        throw makeError_('NOT_FOUND', 'Pending deposit not found');
      }
    } else if (pairCandidate) {
      var pairLink = findFundTxLink_(readFundTxLinks_(ss), pairCandidate.tx_id);
      if (!pairLink) throw makeError_('NOT_FOUND', 'Matching transfer not found');
      applied = false;
      role = 'pair';
      pairTxId = pairCandidate.tx_id;
      moveId = pairLink.move_id;
      pairLink.pair_tx_id = String(txRow.tx_id);
      writeFundTxLink_(ss, pairLink);
      var moves = readFundMovesV2_(ss);
      for (var m = 0; m < moves.length; m++) {
        if (moves[m].id === moveId) {
          moves[m].pair_tx_id = String(txRow.tx_id);
          if (moves[m].status === 'pending') moves[m].status = 'posted';
          writeFundMoveRow_(ss, moves[m]);
        }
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
  var pairId = link.pair_tx_id;
  if (link.applied) reverseAppliedFundLink_(ss, link);
  if ((link.role === 'pending_match' || link.role === 'completed_match') && link.move_id) {
    var moves = readFundMovesV2_(ss);
    for (var i = 0; i < moves.length; i++) {
      if (moves[i].id === link.move_id) {
        moves[i].status = link.role === 'completed_match' ? 'completed' : 'pending';
        moves[i].tx_id = '';
        writeFundMoveRow_(ss, moves[i]);
      }
    }
  }
  if (pairId) {
    var pair = findFundTxLink_(readFundTxLinks_(ss), pairId);
    if (pair && pair.pair_tx_id === txId) {
      if (link.applied) {
        restoreLinkedTransaction_(ss, pairId);
      } else {
        pair.pair_tx_id = '';
        writeFundTxLink_(ss, pair);
      }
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
  // The household categorizes transfers. Do not attach a pending deposit
  // to a bank row just because the amount is equal.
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
  var settledAllocated = roundCents_(allocated - pendingTotal);
  var unassigned = available === null ? null : roundCents_(available - settledAllocated);
  var over = available !== null && settledAllocated - available > 0.001;
  var belowMinimum = !balanceMissing && roundCents_(balance - minimum) < -0.001;
  var postAllocation = balanceMissing ? null : roundCents_(balance - settledAllocated);
  var postAllocationBelowMinimum = postAllocation !== null && roundCents_(postAllocation - minimum) < -0.001;
  return {
    account_id: accountId,
    name: catalog.name,
    is_manual: !!catalog.is_manual,
    source: catalog.source || (catalog.is_manual ? 'manual' : 'plaid'),
    balance: balance,
    balance_missing: balanceMissing,
    last_updated: bal.last_updated || '',
    minimum_balance: minimum,
    available_for_funds: available,
    allocated: allocated,
    unassigned: unassigned,
    over_allocated: over,
    over_amount: over ? roundCents_(settledAllocated - available) : 0,
    below_minimum: belowMinimum || postAllocationBelowMinimum,
    below_minimum_amount: belowMinimum
      ? roundCents_(minimum - balance)
      : (postAllocationBelowMinimum ? roundCents_(minimum - postAllocation) : 0),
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
  var pendingByFund = {};
  var pendingMoves = readFundMovesV2_(ss);
  for (var pm = 0; pm < pendingMoves.length; pm++) {
    var pendingMove = pendingMoves[pm];
    if (pendingMove.status !== 'pending' || !(pendingMove.amount > 0)) continue;
    pendingByFund[pendingMove.fund_id] = roundCents_((pendingByFund[pendingMove.fund_id] || 0) + pendingMove.amount);
  }

  var funds = readSinkingFunds_(ss).map(function(f) {
    var pub = publicFund_(f);
    pub.account_id = f.account_id || '';
    var acct = savingsAccountById_(f.account_id);
    pub.account_name = acct ? acct.name : '';
    pub.account_is_manual = !!(acct && acct.is_manual);
    pub.pending_amount = pendingByFund[f.id] || 0;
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
  if (req.balance !== undefined) {
    throw makeError_('VALIDATION', 'Use savings.balance.save to edit a Fold Reserve balance. Bank-synced accounts cannot be edited here.');
  }
  var minimum = parseNonNegative_(req.minimum_balance, 'minimum_balance');
  writeSavingsMinimum_(ss, accountId, minimum);
  return {
    saved: true,
    account: accountSnapshot_(ss, accountId, readSinkingFunds_(ss), readSavingsBalances_(ss), readSavingsMinimums_(ss)),
    savings_accounts: buildSavingsPayload_(ss)
  };
}

function handleSavingsBalanceSave_(ss, req) {
  var accountId = normalizeAccountId_(req.account_id);
  if (!accountId) throw makeError_('VALIDATION', 'account_id is required');
  var catalog = savingsAccountById_(accountId);
  if (!catalog.is_manual) {
    throw makeError_('VALIDATION', catalog.name + ' stays synced from the bank. Only Fold Reserve can have its balance edited here.');
  }
  if (req.balance === undefined || req.balance === null || req.balance === '') {
    throw makeError_('VALIDATION', 'balance is required');
  }
  var balance = parseNonNegative_(req.balance, 'balance');
  writeSavingsBalance_(ss, accountId, balance);
  if (req.minimum_balance !== undefined) {
    writeSavingsMinimum_(ss, accountId, parseNonNegative_(req.minimum_balance, 'minimum_balance'));
  }
  return {
    saved: true,
    account: accountSnapshot_(ss, accountId, readSinkingFunds_(ss), readSavingsBalances_(ss), readSavingsMinimums_(ss)),
    savings_accounts: buildSavingsPayload_(ss)
  };
}

function pendingMovesForFund_(ss, fundId) {
  var moves = readFundMovesV2_(ss);
  var out = [];
  for (var i = 0; i < moves.length; i++) {
    var mv = moves[i];
    if (mv.fund_id !== fundId) continue;
    if (mv.status !== 'pending') continue;
    if (!(mv.amount > 0)) continue;
    out.push(mv);
  }
  return out;
}

function handleFundTransferComplete_(ss, req) {
  var fundId = String(req.fund_id || req.id || '').trim();
  if (!fundId) throw makeError_('VALIDATION', 'fund_id is required');
  ensureSinkingAccountColumn_(ss);
  var fund = findFund_(readSinkingFunds_(ss), fundId);
  if (!fund) throw makeError_('NOT_FOUND', 'Sinking fund not found: ' + fundId);
  if (!fund.account_id) {
    throw makeError_('VALIDATION', 'This fund is not linked to a savings account');
  }
  if (!isManualSavingsAccount_(fund.account_id)) {
    throw makeError_('VALIDATION', 'Bank-synced funds stay pending until the transfer appears. Tap Transferred only for Fold Reserve.');
  }

  var pending = pendingMovesForFund_(ss, fundId);
  var moveId = String(req.move_id || '').trim();
  if (moveId) {
    pending = pending.filter(function(mv) { return mv.id === moveId; });
  }
  if (!pending.length) throw makeError_('NOT_FOUND', 'No pending Fold Reserve transfer for this fund');

  var total = 0;
  for (var i = 0; i < pending.length; i++) {
    pending[i].status = 'completed';
    writeFundMoveRow_(ss, pending[i]);
    total = roundCents_(total + pending[i].amount);
  }

  var updateBalance = req.update_balance === true || req.update_balance === 'true' || req.update_balance === 1;
  var catalog = savingsAccountById_(fund.account_id);
  var balances = readSavingsBalances_(ss);
  var current = balances[fund.account_id] || {};
  var balanceMissing = current.balance === null || current.balance === undefined;
  var nextBalance = null;
  if (updateBalance) {
    nextBalance = balanceMissing ? total : roundCents_(current.balance + total);
    writeSavingsBalance_(ss, fund.account_id, nextBalance);
  }

  var snapshot = accountSnapshot_(ss, fund.account_id, readSinkingFunds_(ss), readSavingsBalances_(ss), readSavingsMinimums_(ss));
  return {
    completed: true,
    fund_id: fundId,
    amount: total,
    status: 'completed',
    update_balance: updateBalance,
    balance_was_missing: balanceMissing,
    balance: snapshot.balance,
    account_name: catalog.name,
    fund: publicFund_(fund),
    sinking_funds: readSinkingFunds_(ss).map(publicFund_),
    savings_accounts: buildSavingsPayload_(ss),
    account: snapshot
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
