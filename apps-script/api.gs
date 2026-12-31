/**
 * Family Budget (Simple) — Standalone Apps Script API (v3)
 * Endpoints: doGet (health), doPost (JSON actions via text/plain for iOS Safari CORS-free POSTs)
 *
 * Required Script Properties (Project Settings -> Script Properties):
 *   SPREADSHEET_ID   = <Google Sheet ID for "Family Budget (Simple)">
 *   OAUTH_CLIENT_ID  = <Google OAuth Web Client ID>
 *   ALLOWLIST        = <comma-separated allowed Google emails>
 *   SESSION_PEPPER   = <64-char random hex secret>
 */

var SESSION_TTL_MS = 90 * 24 * 3600 * 1000;
var TZ = 'America/Denver';

function doGet() {
  return jsonOut_({
    ok: true,
    service: 'family-budget-api',
    version: 4,
    status: 'ready',
    time: nowIso_()
  });
}

function doPost(e) {
  var req;
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    req = JSON.parse(raw);
  } catch (err) {
    return jsonOut_({ ok: false, error: { code: 'BAD_JSON', message: 'Invalid JSON request body' } });
  }

  var action = String(req.action || '').trim();
  if (!action) {
    return jsonOut_({ ok: false, error: { code: 'VALIDATION', message: 'Missing action' } });
  }

  var needsLock = (action !== 'budget.get');
  var lock = needsLock ? LockService.getScriptLock() : null;
  if (lock) {
    try {
      lock.waitLock(15000);
    } catch (lockErr) {
      return jsonOut_({ ok: false, error: { code: 'BUSY', message: 'Server busy, please retry' } });
    }
  }

  beginRequestCache_();
  try {
    var auth = authenticateRequest_(action, req);
    var ss = getBudgetSpreadsheet_();
    var data = dispatchAction_(ss, auth, action, req);
    data = attachBudgetIfNeeded_(ss, action, req, data);
    return jsonOut_({ ok: true, data: data });
  } catch (err) {
    var code = (err && err.code) ? err.code : 'INTERNAL';
    var msg = (err && err.message) ? err.message : String(err);
    return jsonOut_({ ok: false, error: { code: code, message: msg } });
  } finally {
    endRequestCache_();
    if (lock) lock.releaseLock();
  }
}

function dispatchAction_(ss, auth, action, req) {
  switch (action) {
    case 'auth.google': return handleAuthGoogle_(req);
    case 'auth.logout': return handleAuthLogout_(req);
    case 'budget.get':  return handleBudgetGet_(ss, req);
    case 'tx.add':      return handleTxAdd_(ss, req);
    case 'tx.update':   return handleTxUpdate_(ss, req);
    case 'tx.delete':   return handleTxDelete_(ss, req);
    case 'target.save': return handleTargetSave_(ss, req);
    case 'csv.import':  return handleCsvImport_(ss, req);
    case 'rule.add':    return handleRuleAdd_(ss, req);
    case 'fund.save':   return handleFundSave_(ss, req);
    case 'fund.adjust': return handleFundAdjust_(ss, req);
    case 'fund.delete': return handleFundDelete_(ss, req);
    case 'tx.split':    return handleTxSplit_(ss, req);
    case 'surplus.sweep': return handleSurplusSweep_(ss, req);
    case 'income.save': return handleIncomeSave_(ss, req);
    case 'savings.save': return handleSavingsSave_(ss, req);
    case 'plan.save':   return handlePlanSave_(ss, req);
    case 'savings.account.save': return handleSavingsAccountSave_(ss, req);
    case 'savings.balance.save': return handleSavingsBalanceSave_(ss, req);
    case 'savings.allocate': return handleSavingsAllocate_(ss, req);
    case 'fund.link':   return handleFundLink_(ss, req);
    case 'fund.transfer.complete': return handleFundTransferComplete_(ss, req);
    case 'moves.preview': return handleMovesPreview_(ss, req);
    case 'moves.apply': return handleMovesApply_(ss, req);
    case 'tx.refund':   return handleTxRefund_(ss, req);
    default:
      throw makeError_('UNKNOWN_ACTION', 'Unknown action: ' + action);
  }
}

// ── Auth & Session Helpers ──────────────────────────────────────────────────

function getProp_(key) {
  return PropertiesService.getScriptProperties().getProperty(key) || '';
}

function getPepper_() {
  var p = getProp_('SESSION_PEPPER');
  if (!p) throw makeError_('CONFIG', 'SESSION_PEPPER is not set in Script Properties');
  return p;
}

function getAllowlist_() {
  var raw = getProp_('ALLOWLIST');
  if (!raw) throw makeError_('CONFIG', 'ALLOWLIST is not set in Script Properties');
  // Comma-separated (semicolons/newlines also tolerated); each email trimmed + lowercased.
  return raw.split(/[,;\n]+/).map(function(s) { return s.trim().toLowerCase(); }).filter(Boolean);
}

function loadSessions_() {
  var raw = getProp_('SESSIONS');
  if (!raw) return [];
  try { return JSON.parse(raw); } catch (e) { return []; }
}

function saveSessions_(list) {
  PropertiesService.getScriptProperties().setProperty('SESSIONS', JSON.stringify(list));
}

function hashToken_(token) {
  return sha256Hex_(String(token) + getPepper_());
}

var SESSION_TOUCH_MS_ = 60 * 60 * 1000;
var SESSION_CACHE_TTL_SEC_ = 300;

function sessionCacheKey_(hash) {
  return 'sess1_' + String(hash || '').slice(0, 80);
}

function verifySession_(token) {
  if (!token) return null;
  var hash = hashToken_(token);
  var cached = cacheGetJson_(sessionCacheKey_(hash));
  if (cached && cached.hash && constantTimeEq_(cached.hash, hash) && cached.expires_at && cached.expires_at >= Date.now()) {
    return cached;
  }

  var sessions = loadSessions_();
  var now = Date.now();
  var matched = null;
  var changed = false;
  var kept = [];

  for (var i = 0; i < sessions.length; i++) {
    var s = sessions[i];
    if (s.expires_at && s.expires_at < now) {
      changed = true;
      continue;
    }
    if (!matched && constantTimeEq_(s.hash, hash)) {
      matched = s;
      var lastUsed = s.last_used_at ? Date.parse(s.last_used_at) : 0;
      if (!lastUsed || (now - lastUsed) >= SESSION_TOUCH_MS_) {
        s.expires_at = now + SESSION_TTL_MS;
        s.last_used_at = nowIso_();
        changed = true;
      }
    }
    kept.push(s);
  }
  if (changed) saveSessions_(kept);
  if (matched) cachePutJson_(sessionCacheKey_(hash), matched, SESSION_CACHE_TTL_SEC_);
  return matched;
}

function authenticateRequest_(action, req) {
  if (action === 'auth.google') {
    return { role: 'public' };
  }
  var sess = verifySession_(req.session);
  if (!sess) {
    throw makeError_('AUTH', 'Invalid or expired session');
  }
  return { role: 'owner', email: sess.email, device_id: sess.device_id };
}

function handleAuthGoogle_(req) {
  var clientId = getProp_('OAUTH_CLIENT_ID');
  if (!clientId) throw makeError_('CONFIG', 'OAUTH_CLIENT_ID is not set');
  var idToken = String(req.id_token || '').trim();
  if (!idToken) throw makeError_('VALIDATION', 'id_token is required');

  var resp = UrlFetchApp.fetch(
    'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken),
    { muteHttpExceptions: true }
  );
  if (resp.getResponseCode() !== 200) {
    throw makeError_('AUTH', 'Google token verification failed');
  }

  var info = JSON.parse(resp.getContentText());
  var email = String(info.email || '').toLowerCase();
  var allow = getAllowlist_();
  if (info.aud !== clientId || String(info.email_verified) !== 'true' || allow.indexOf(email) === -1) {
    throw makeError_('AUTH', 'Account is not authorized');
  }

  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var now = Date.now();
  var deviceId = 'dev-' + Utilities.getUuid().slice(0, 8);
  var sessions = loadSessions_().filter(function(s) { return !s.expires_at || s.expires_at >= now; });
  sessions.push({
    device_id: deviceId,
    label: String(req.device_label || 'iPhone').slice(0, 60),
    email: email,
    hash: hashToken_(token),
    created_at: nowIso_(),
    last_used_at: nowIso_(),
    expires_at: now + SESSION_TTL_MS
  });
  saveSessions_(sessions);
  cacheRemove_(sessionCacheKey_(hashToken_(token)));

  return {
    session: token,
    device_id: deviceId,
    email: email
  };
}

function handleAuthLogout_(req) {
  var hash = hashToken_(req.session);
  var sessions = loadSessions_();
  var kept = sessions.filter(function(s) { return !constantTimeEq_(s.hash, hash); });
  saveSessions_(kept);
  cacheRemove_(sessionCacheKey_(hash));
  return { revoked: true };
}

function revokeAllSessions() {
  saveSessions_([]);
  Logger.log('All sessions revoked.');
}

function getSetupStatus() {
  var props = PropertiesService.getScriptProperties().getProperties();
  var status = {
    has_spreadsheet_id: !!props.SPREADSHEET_ID,
    has_oauth_client_id: !!props.OAUTH_CLIENT_ID,
    has_allowlist: !!props.ALLOWLIST,
    has_session_pepper: !!props.SESSION_PEPPER,
    active_sessions: loadSessions_().length
  };
  Logger.log(JSON.stringify(status));
  return status;
}

// ── Shared Sheet & Crypto Utilities ─────────────────────────────────────────

var REQUEST_CACHE_ = null;
var CACHE_MAX_CHARS_ = 90000;

function beginRequestCache_() {
  REQUEST_CACHE_ = { tables: {}, sheets: {}, settings: null, rules: null, ensured: {}, wrapped: null };
}

function endRequestCache_() {
  REQUEST_CACHE_ = null;
}

function scriptCache_() {
  try {
    if (typeof CacheService === 'undefined' || !CacheService || !CacheService.getScriptCache) return null;
    return CacheService.getScriptCache();
  } catch (e) {
    return null;
  }
}

function cacheGetJson_(key) {
  var cache = scriptCache_();
  if (!cache || !key) return null;
  try {
    var raw = cache.get(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

function cachePutJson_(key, value, ttlSec) {
  var cache = scriptCache_();
  if (!cache || !key) return;
  try {
    var raw = JSON.stringify(value);
    if (raw.length > CACHE_MAX_CHARS_) return;
    cache.put(key, raw, ttlSec || SESSION_CACHE_TTL_SEC_);
  } catch (e) {}
}

function cacheRemove_(key) {
  var cache = scriptCache_();
  if (!cache || !key) return;
  try { cache.remove(key); } catch (e) {}
}

function sheetName_(sheet) {
  if (!sheet) return '';
  if (sheet.getName) return String(sheet.getName() || '');
  return String(sheet.name || '');
}

function invalidateSheetCache_(sheet) {
  if (!REQUEST_CACHE_) return;
  var name = sheetName_(sheet);
  if (name) {
    delete REQUEST_CACHE_.tables[name];
    delete REQUEST_CACHE_.ensured[name];
    if (name === 'Settings') {
      REQUEST_CACHE_.settings = null;
      REQUEST_CACHE_.rules = null;
    }
  } else {
    REQUEST_CACHE_.tables = {};
    REQUEST_CACHE_.settings = null;
    REQUEST_CACHE_.rules = null;
    REQUEST_CACHE_.ensured = {};
  }
}

function wrapRange_(sheet, range) {
  if (!range || range.__budgetWrapped) return range;
  return {
    __budgetWrapped: true,
    getValues: function() { return range.getValues(); },
    setValues: function(values) {
      var result = range.setValues(values);
      invalidateSheetCache_(sheet);
      return result;
    },
    setNumberFormat: function(fmt) { return range.setNumberFormat(fmt); }
  };
}

function wrapSheet_(sheet) {
  if (!sheet) return sheet;
  if (sheet.__budgetWrapped) return sheet;
  var name = sheetName_(sheet);
  if (REQUEST_CACHE_ && name && REQUEST_CACHE_.sheets[name]) return REQUEST_CACHE_.sheets[name];
  var wrapped = {
    __budgetWrapped: true,
    name: name,
    getName: function() { return sheet.getName ? sheet.getName() : name; },
    getLastRow: function() { return sheet.getLastRow(); },
    getLastColumn: function() { return sheet.getLastColumn(); },
    setFrozenRows: function(n) { return sheet.setFrozenRows ? sheet.setFrozenRows(n) : null; },
    appendRow: function(values) {
      var result = sheet.appendRow(values);
      invalidateSheetCache_(sheet);
      return result;
    },
    deleteRow: function(rowIndex) {
      var result = sheet.deleteRow(rowIndex);
      invalidateSheetCache_(sheet);
      return result;
    },
    getRange: function(row, col, numRows, numCols) {
      var range;
      if (numCols !== undefined) range = sheet.getRange(row, col, numRows, numCols);
      else if (numRows !== undefined) range = sheet.getRange(row, col, numRows);
      else range = sheet.getRange(row, col);
      return wrapRange_(sheet, range);
    }
  };
  if (REQUEST_CACHE_ && name) REQUEST_CACHE_.sheets[name] = wrapped;
  return wrapped;
}

function wrapSpreadsheet_(ss) {
  if (!ss) return ss;
  if (ss.__budgetWrapped) return ss;
  if (REQUEST_CACHE_ && REQUEST_CACHE_.wrapped) return REQUEST_CACHE_.wrapped;
  var wrapped = {
    __budgetWrapped: true,
    getSheetByName: function(name) {
      return wrapSheet_(ss.getSheetByName(name));
    },
    insertSheet: function(name) {
      var sheet = ss.insertSheet(name);
      invalidateSheetCache_(sheet);
      if (REQUEST_CACHE_) delete REQUEST_CACHE_.sheets[name];
      return wrapSheet_(sheet);
    }
  };
  if (REQUEST_CACHE_) REQUEST_CACHE_.wrapped = wrapped;
  return wrapped;
}

function getBudgetSpreadsheet_() {
  var id = getProp_('SPREADSHEET_ID');
  if (!id) throw makeError_('CONFIG', 'SPREADSHEET_ID is not set in Script Properties');
  return wrapSpreadsheet_(SpreadsheetApp.openById(id));
}

function getTab_(ss, name) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) throw makeError_('CONFIG', 'Missing tab: ' + name);
  return sheet;
}

function readTable_(sheet) {
  var name = sheetName_(sheet);
  if (REQUEST_CACHE_ && name && REQUEST_CACHE_.tables[name]) {
    return REQUEST_CACHE_.tables[name];
  }
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) {
    var empty = { headers: [], rows: [] };
    if (REQUEST_CACHE_ && name) REQUEST_CACHE_.tables[name] = empty;
    return empty;
  }
  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = values[0].map(function(h) { return String(h).trim(); });
  var rows = [];
  for (var r = 1; r < values.length; r++) {
    var obj = { _row: r + 1 };
    var hasAny = false;
    for (var c = 0; c < headers.length; c++) {
      var val = values[r][c];
      if (val !== '' && val !== null && val !== undefined) hasAny = true;
      obj[headers[c]] = val;
    }
    if (hasAny) rows.push(obj);
  }
  var table = { headers: headers, rows: rows };
  if (REQUEST_CACHE_ && name) REQUEST_CACHE_.tables[name] = table;
  return table;
}

function readSettingsMap_(ss) {
  if (REQUEST_CACHE_ && REQUEST_CACHE_.settings) return REQUEST_CACHE_.settings;
  var table = readTable_(getTab_(ss, 'Settings'));
  var map = {};
  for (var i = 0; i < table.rows.length; i++) {
    var k = String(table.rows[i].key || '').trim();
    if (k) map[k] = String(table.rows[i].value || '');
  }
  if (REQUEST_CACHE_) REQUEST_CACHE_.settings = map;
  return map;
}

function mutationMonth_(req, data) {
  var month = normalizeMonth_(req && req.month);
  if (month) return month;
  if (data && data.month && normalizeMonth_(data.month)) return normalizeMonth_(data.month);
  if (data && data.transaction && data.transaction.month) return normalizeMonth_(data.transaction.month) || String(data.transaction.date || '').slice(0, 7);
  if (data && data.budget && data.budget.month) return normalizeMonth_(data.budget.month);
  if (req && req.date) {
    var d = normalizeDate_(req.date);
    if (d) return d.slice(0, 7);
  }
  return currentMonthMt_();
}

function attachBudgetIfNeeded_(ss, action, req, data) {
  if (!data || action === 'budget.get' || String(action || '').indexOf('auth.') === 0) return data;
  if (data.needs_match_choice) return data;
  if (data.summary && data.buckets && data.transactions) return data;
  if (data.budget && data.budget.summary) return data;
  var month = mutationMonth_(req, data);
  if (action === 'csv.import' && data.months_affected && data.months_affected.length) {
    month = data.months_affected[data.months_affected.length - 1] || month;
  }
  data.budget = handleBudgetGet_(ss, { month: month });
  return data;
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function makeError_(code, message) {
  var err = new Error(message);
  err.code = code;
  return err;
}

function sha256Hex_(input) {
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, input, Utilities.Charset.UTF_8);
  var out = [];
  for (var i = 0; i < digest.length; i++) {
    var b = (digest[i] + 256) % 256;
    out.push((b < 16 ? '0' : '') + b.toString(16));
  }
  return out.join('');
}

function constantTimeEq_(a, b) {
  a = String(a || '');
  b = String(b || '');
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function nowIso_() {
  return new Date().toISOString();
}

function currentMonthMt_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM');
}

function todayMt_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
}

function roundCents_(n) {
  return Math.round(Number(n || 0) * 100) / 100;
}

function isSheetDate_(val) {
  return Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime());
}

function sheetSerialToUtcDate_(serial) {
  var days = Math.floor(Number(serial));
  if (!isFinite(days)) return null;
  // Google Sheets serial 0 is 1899-12-30. 46357 is 2026-12-01.
  return new Date(Date.UTC(1899, 11, 30) + days * 86400000);
}

function utcDateToYmd_(date) {
  if (!date || isNaN(date.getTime())) return '';
  var y = date.getUTCFullYear();
  var m = date.getUTCMonth() + 1;
  var d = date.getUTCDate();
  return y + '-' + (m < 10 ? '0' : '') + m + '-' + (d < 10 ? '0' : '') + d;
}

/**
 * Sheet date cells are calendar days, not zoned timestamps. getValues() may
 * return a Date at 00:00 UTC for that day, or a serial such as 46357.
 * Formatting a 00:00 UTC Date in America/Denver yields the previous evening,
 * so 2026-12-01 becomes 2026-11-30. Read the UTC calendar day instead.
 * America/Denver midnight is 07:00 UTC on the same calendar day, so UTC
 * fields stay correct for that representation too.
 */
function sheetCalendarYmd_(val) {
  if (val === null || val === undefined || val === '') return '';
  if (isSheetDate_(val)) return utcDateToYmd_(val);
  if (typeof val === 'number' && isFinite(val) && val >= 20000 && val <= 80000) {
    return utcDateToYmd_(sheetSerialToUtcDate_(val));
  }
  var s = String(val).trim();
  if (!s) return '';
  if (/^\d+(\.\d+)?$/.test(s)) {
    var serial = Number(s);
    if (serial >= 20000 && serial <= 80000) return utcDateToYmd_(sheetSerialToUtcDate_(serial));
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return '';
}

function formatSheetDate_(val) {
  var ymd = sheetCalendarYmd_(val);
  if (ymd) return ymd;
  return String(val || '').trim().slice(0, 10);
}

/**
 * Month cells must stay literal text such as 2026-12. Google Sheets converts
 * unformatted YYYY-MM values into dates, and getValues() may then return a
 * Date or a serial such as 46357. DEFAULT stays text.
 */
function formatSheetMonth_(val) {
  if (val === null || val === undefined || val === '') return '';
  var s = String(val).trim();
  if (s.toUpperCase() === 'DEFAULT') return 'DEFAULT';
  if (/^\d{4}-\d{2}$/.test(s)) return s;
  var ymd = sheetCalendarYmd_(val);
  if (ymd) return ymd.slice(0, 7);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 7);
  return s;
}

function keepMonthText_(sheet, row, col, numRows) {
  sheet.getRange(row, col, numRows || 1, 1).setNumberFormat('@');
}

function sheetTimestamp_(val) {
  if (Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime())) {
    return val.toISOString();
  }
  return String(val || '');
}
