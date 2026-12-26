/**
 * Family Budget — Google Sheet store.
 * Preserves existing Transactions columns. Month values are written as literal text.
 */

var TX_HEADERS = ['tx_id', 'date', 'month', 'description', 'amount', 'category', 'source', 'dedupe_key', 'excluded', 'exclude_reason', 'created_at', 'updated_at'];
var TARGET_HEADERS = ['month', 'category', 'target_amount', 'sort_order', 'color', 'icon', 'updated_at'];
var FUND_HEADERS = ['id', 'name', 'goal_amount', 'saved_amount', 'monthly_target', 'target_date', 'icon', 'updated_at'];
var PLAN_HEADERS = ['month', 'income_mode', 'custom_amount', 'savings_amount', 'updated_at'];

function getBudgetSpreadsheet_() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  throw makeError_('CONFIG', 'SPREADSHEET_ID is not set');
}

function ensureSheet_(ss, name, headers) {
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.setFrozenRows(1);
  }
  return sh;
}

function readTable_(sh, headers) {
  var last = sh.getLastRow();
  if (last < 2) return [];
  var width = headers.length;
  var values = sh.getRange(2, 1, last - 1, width).getValues();
  var rows = [];
  for (var i = 0; i < values.length; i++) {
    var empty = true;
    var obj = {};
    for (var c = 0; c < width; c++) {
      obj[headers[c]] = values[i][c];
      if (values[i][c] !== '' && values[i][c] !== null) empty = false;
    }
    if (!empty) rows.push(obj);
  }
  return rows;
}

function writeTable_(sh, headers, rows, textCols) {
  var last = Math.max(sh.getLastRow(), 1);
  if (last > 1) sh.getRange(2, 1, last - 1, headers.length).clearContent();
  if (!rows.length) return;
  var values = rows.map(function (row) {
    return headers.map(function (h) { return row[h] === undefined || row[h] === null ? '' : row[h]; });
  });
  sh.getRange(2, 1, values.length, headers.length).setValues(values);
  (textCols || []).forEach(function (colIdx) {
    sh.getRange(2, colIdx, values.length, 1).setNumberFormat('@');
  });
}

function createSheetStore_(ss) {
  var txSheet = ss.getSheetByName('Transactions');
  var targetSheet = ss.getSheetByName('Targets');
  var settingsSheet = ss.getSheetByName('Settings');
  var fundSheet = ss.getSheetByName('SinkingFunds');
  if (!txSheet || !targetSheet || !settingsSheet || !fundSheet) {
    throw makeError_('CONFIG', 'Budget spreadsheet is missing a required tab');
  }
  var planSheet = ensureSheet_(ss, 'MonthIncome', PLAN_HEADERS);

  function readSettingsMap_() {
    var rows = readTable_(settingsSheet, ['key', 'value', 'updated_at']);
    var map = {};
    rows.forEach(function (r) { map[String(r.key)] = r.value; });
    return map;
  }

  return {
    getTransactions: function () {
      return readTable_(txSheet, TX_HEADERS).map(function (r) {
        r.month = BudgetHandlers.normalizeMonth(r.month);
        r.date = BudgetHandlers.normalizeDate(r.date);
        r.excluded = r.excluded === true || r.excluded === 'TRUE' || r.excluded === 'true';
        return r;
      });
    },
    setTransactions: function (rows) {
      writeTable_(txSheet, TX_HEADERS, rows, [3]);
    },
    getTargets: function () {
      return readTable_(targetSheet, TARGET_HEADERS).map(function (r) {
        r.month = String(r.month) === 'DEFAULT' ? 'DEFAULT' : BudgetHandlers.normalizeMonth(r.month);
        return r;
      });
    },
    setTargets: function (rows) {
      writeTable_(targetSheet, TARGET_HEADERS, rows, [1]);
    },
    getSetting: function (key) {
      return readSettingsMap_()[key];
    },
    setSetting: function (key, value) {
      var rows = readTable_(settingsSheet, ['key', 'value', 'updated_at']);
      var found = false;
      for (var i = 0; i < rows.length; i++) {
        if (String(rows[i].key) === key) {
          rows[i].value = value;
          rows[i].updated_at = new Date().toISOString();
          found = true;
          break;
        }
      }
      if (!found) rows.push({ key: key, value: value, updated_at: new Date().toISOString() });
      writeTable_(settingsSheet, ['key', 'value', 'updated_at'], rows, []);
    },
    getFunds: function () { return readTable_(fundSheet, FUND_HEADERS); },
    setFunds: function (rows) { writeTable_(fundSheet, FUND_HEADERS, rows, []); },
    getMonthPlans: function () {
      return readTable_(planSheet, PLAN_HEADERS).map(function (r) {
        r.month = BudgetHandlers.normalizeMonth(r.month);
        r.income_mode = String(r.income_mode || 'actual') === 'custom' ? 'custom' : 'actual';
        r.custom_amount = r.custom_amount === '' ? '' : Number(r.custom_amount || 0);
        r.savings_amount = Number(r.savings_amount || 0);
        return r;
      });
    },
    setMonthPlans: function (rows) {
      writeTable_(planSheet, PLAN_HEADERS, rows, [1]);
    }
  };
}

/**
 * Daily sync must not rewrite MonthIncome.
 * Keep any existing live trigger function. This stub only documents the contract:
 * imported transactions change received income; custom budgeted income stays put.
 */
function dailySync() {
  return { ok: true, note: 'MonthIncome is not modified by daily sync' };
}
