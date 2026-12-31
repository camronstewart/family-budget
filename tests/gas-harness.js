'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

function colLetter() { return 0; }

function isYearMonthText(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}$/.test(value.trim());
}

function yearMonthToSheetDate(value) {
  const parts = String(value).trim().split('-');
  return new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, 1));
}

function createSheet(name, rows) {
  const data = (rows || []).map((r) => r.slice());
  const formats = {};

  function formatKey(row, col) {
    return row + ':' + col;
  }

  function storeValue(row, col, value) {
    if (formats[formatKey(row, col)] === '@') return value;
    // Google Sheets converts unformatted YYYY-MM text into a date serial
    // for the first of that month, e.g. 2026-12 -> 46357.
    if (isYearMonthText(value)) return yearMonthToSheetDate(value);
    return value;
  }

  return {
    name,
    data,
    formats,
    frozen: 0,
    getName() { return name; },
    getLastRow() {
      for (let i = data.length - 1; i >= 0; i--) {
        if ((data[i] || []).some((c) => c !== '' && c !== null && c !== undefined)) return i + 1;
      }
      return 0;
    },
    getLastColumn() {
      let max = 0;
      data.forEach((r) => { if (r && r.length > max) max = r.length; });
      return max;
    },
    getRange(row, col, numRows, numCols) {
      numRows = numRows || 1;
      numCols = numCols || 1;
      return {
        getValues() {
          const out = [];
          for (let r = 0; r < numRows; r++) {
            const src = data[row - 1 + r] || [];
            const line = [];
            for (let c = 0; c < numCols; c++) line.push(src[col - 1 + c] === undefined ? '' : src[col - 1 + c]);
            out.push(line);
          }
          return out;
        },
        setValues(values) {
          for (let r = 0; r < values.length; r++) {
            const rr = row - 1 + r;
            if (!data[rr]) data[rr] = [];
            for (let c = 0; c < values[r].length; c++) {
              data[rr][col - 1 + c] = storeValue(row + r, col + c, values[r][c]);
            }
          }
        },
        setNumberFormat(fmt) {
          for (let r = 0; r < numRows; r++) {
            for (let c = 0; c < numCols; c++) formats[formatKey(row + r, col + c)] = fmt;
          }
          return this;
        }
      };
    },
    appendRow(values) {
      const row = data.length + 1;
      data.push(values.map((value, idx) => storeValue(row, idx + 1, value)));
    },
    deleteRow(rowIndex) {
      data.splice(rowIndex - 1, 1);
    },
    setFrozenRows(n) { this.frozen = n; },
    insertSheet: null
  };
}

function createSpreadsheet(seed) {
  const sheets = {};
  Object.keys(seed).forEach((name) => {
    sheets[name] = createSheet(name, seed[name]);
  });
  return {
    sheets,
    getSheetByName(name) { return sheets[name] || null; },
    insertSheet(name) {
      sheets[name] = createSheet(name, []);
      return sheets[name];
    }
  };
}

function defaultSeed() {
  return {
    Transactions: [
      ['tx_id', 'date', 'month', 'description', 'amount', 'category', 'source', 'dedupe_key', 'excluded', 'exclude_reason', 'created_at', 'updated_at'],
      ['tx_nov_pay', '2026-11-01', '2026-11', 'Sample November paycheck', 3100, 'Income', 'manual', '', false, '', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z'],
      ['tx_nov_groc', '2026-11-08', '2026-11', 'Sample grocery store', 54, 'Groceries', 'manual', '', false, '', '2026-11-08T00:00:00.000Z', '2026-11-08T00:00:00.000Z'],
      ['tx_dec_pay', '2026-12-01', '2026-12', 'Sample December paycheck', 4200, 'Income', 'manual', '', false, '', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z'],
      ['tx_dec_bonus', '2026-12-15', '2026-12', 'Sample excluded bonus', 800, 'Income', 'manual', '', true, 'user_excluded', '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'],
      ['tx_dec_groc', '2026-12-04', '2026-12', 'Sample grocery store', 86.42, 'Groceries', 'manual', '', false, '', '2026-12-04T00:00:00.000Z', '2026-12-04T00:00:00.000Z'],
      ['tx_dec_dine', '2026-12-06', '2026-12', 'Sample cafe', 24.1, 'Dining', 'manual', '', false, '', '2026-12-06T00:00:00.000Z', '2026-12-06T00:00:00.000Z'],
      ['tx_dec_xfer', '2026-12-07', '2026-12', 'Sample internal transfer', 200, 'Excluded', 'fold_csv', '', true, 'internal_transfer', '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z']
    ],
    Targets: [
      ['month', 'category', 'target_amount', 'sort_order', 'color', 'icon', 'updated_at'],
      ['DEFAULT', 'Groceries', 600, 1, '#15803d', '', ''],
      ['DEFAULT', 'Dining', 200, 2, '#b45309', '', ''],
      ['DEFAULT', 'Gas & Auto', 180, 3, '#2563eb', '', ''],
      ['DEFAULT', 'Bills & Home', 1400, 4, '#7c3aed', '', ''],
      ['DEFAULT', 'Shopping & Family', 250, 5, '#db2777', '', ''],
      ['DEFAULT', 'Fun & Trips', 150, 6, '#0891b2', '', ''],
      ['DEFAULT', 'Giving & Misc', 120, 7, '#be123c', '', '']
    ],
    Settings: [
      ['key', 'value', 'updated_at'],
      ['currency', 'USD', ''],
      ['schema_version', '1', ''],
      ['category_rules_json', '[]', ''],
      ['income_rules_json', JSON.stringify([{ pattern: 'payroll|paycheck|direct dep|salary' }]), ''],
      ['swept_months_json', '[]', '']
    ],
    SinkingFunds: [
      ['id', 'name', 'goal_amount', 'saved_amount', 'monthly_target', 'target_date', 'icon', 'updated_at'],
      ['fund_demo', 'Car repair', 1200, 400, 100, '2027-06', 'car', '']
    ]
  };
}

function loadBackend(options) {
  const opts = options || {};
  const ss = createSpreadsheet(opts.seed || defaultSeed());
  const props = Object.assign({
    SPREADSHEET_ID: 'test-sheet',
    OAUTH_CLIENT_ID: 'test-client',
    ALLOWLIST: 'owner@example.com',
    SESSION_PEPPER: 'test-pepper',
    SESSIONS: '[]'
  }, opts.props || {});

  const context = {
    console,
    Date,
    JSON,
    Math,
    Number,
    String,
    Array,
    Object,
    RegExp,
    isFinite,
    parseInt,
    parseFloat,
    encodeURIComponent,
    Logger: { log() {} },
    PropertiesService: {
      getScriptProperties() {
        return {
          getProperty(k) { return props[k] || ''; },
          setProperty(k, v) { props[k] = String(v); },
          getProperties() { return Object.assign({}, props); }
        };
      }
    },
    SpreadsheetApp: {
      openById() { return ss; }
    },
    CacheService: {
      getScriptCache() {
        const store = ss.__cacheStore || (ss.__cacheStore = {});
        return {
          get(key) { return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null; },
          put(key, value) { store[key] = String(value); },
          remove(key) { delete store[key]; }
        };
      }
    },
    LockService: {
      getScriptLock() {
        return { waitLock() {}, releaseLock() {} };
      }
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput(text) {
        return {
          text,
          setMimeType() { return this; },
          getContent() { return this.text; }
        };
      }
    },
    Utilities: {
      getUuid() { return crypto.randomUUID(); },
      computeDigest(_alg, input) {
        return Array.from(crypto.createHash('sha256').update(String(input), 'utf8').digest());
      },
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      formatDate(date, tz, fmt) {
        const d = date instanceof Date ? date : new Date(date);
        const zone = tz || 'UTC';
        const parts = new Intl.DateTimeFormat('en-CA', {
          timeZone: zone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }).formatToParts(d);
        const get = (type) => parts.find((p) => p.type === type).value;
        const y = get('year');
        const m = get('month');
        const day = get('day');
        if (fmt === 'yyyy-MM') return y + '-' + m;
        return y + '-' + m + '-' + day;
      }
    },
    UrlFetchApp: {
      fetch() { return { getResponseCode() { return 401; }, getContentText() { return '{}'; } }; }
    }
  };

  vm.createContext(context);
  const dir = path.join(__dirname, '..', 'apps-script');
  ['api.gs', 'budget.gs', 'csv.gs', 'income.gs', 'savings.gs', 'categories.gs'].forEach((file) => {
    vm.runInContext(fs.readFileSync(path.join(dir, file), 'utf8'), context, { filename: file });
  });

  const token = 'test-session';
  const hash = context.hashToken_(token);
  props.SESSIONS = JSON.stringify([{
    device_id: 'dev-test',
    email: 'owner@example.com',
    hash,
    expires_at: Date.now() + 86400000
  }]);

  function call(action, payload) {
    const body = Object.assign({ action, session: token }, payload || {});
    const out = context.doPost({ postData: { contents: JSON.stringify(body) } });
    return JSON.parse(out.getContent());
  }

  return { context, ss, props, call, token };
}

function savingsSeed() {
  const seed = defaultSeed();
  seed.SinkingFunds = [
    ['id', 'name', 'goal_amount', 'saved_amount', 'monthly_target', 'target_date', 'icon', 'updated_at', 'account_id'],
    ['fund_trips', 'Family Trips', 6000, 3000, 250, '', 'plane', '', 'schwab_family'],
    ['fund_car', 'Car Replacement', 8000, 2000, 200, '', 'car', '', 'schwab_family'],
    ['fund_gifts', 'Christmas & Gifts', 1500, 1000, 100, '', 'gift', '', 'schwab_family'],
    ['fund_demo', 'Car repair', 1200, 400, 100, '2027-06', 'car', '', '']
  ];
  seed.SavingsBalances = [
    ['account_id', 'account_name', 'balance', 'last_updated'],
    ['schwab_family', 'Schwab Family Saving', 10000, '2026-12-26T12:00:00.000Z'],
    ['navy_federal', 'Navy Federal savings', 1500, '2026-12-26T12:00:00.000Z']
  ];
  seed.SavingsAccounts = [
    ['account_id', 'account_name', 'minimum_balance', 'updated_at'],
    ['schwab_family', 'Schwab Family Saving', 3000, '2026-12-26T12:00:00.000Z']
  ];
  seed.Transactions.push(
    ['tx_dec_save_out', '2026-12-20', '2026-12', 'Sample transfer to savings', 250, 'Excluded', 'plaid', '2026-12-20|sample transfer to savings|-25000|1', true, 'savings_investment', '2026-12-20T00:00:00.000Z', '2026-12-20T00:00:00.000Z']
  );
  return seed;
}

function releaseSeed() {
  const seed = defaultSeed();
  seed.SavingsAccounts = [
    ['account_id', 'account_name', 'minimum_balance', 'updated_at'],
    ['schwab_family', 'Schwab Family Saving', 0, '2026-12-26T12:00:00.000Z']
  ];
  seed.SavingsBalances = [
    ['account_id', 'account_name', 'balance', 'last_updated'],
    ['schwab_family', 'Schwab Family Saving', 2500, '2026-12-26T12:00:00.000Z'],
    ['navy_federal', 'Navy Federal savings', '', '']
  ];
  seed.Transactions.push(
    ['tx_dec_dental', '2026-12-08', '2026-12', 'Sample dental clinic', 80, 'Shopping & Family', 'fold_csv', '2026-12-08|sample dental clinic|-8000|1', false, '', '2026-12-08T00:00:00.000Z', '2026-12-08T00:00:00.000Z'],
    ['tx_dec_util', '2026-12-09', '2026-12', 'Sample city utilities', 120, 'Bills & Home', 'fold_csv', '2026-12-09|sample city utilities|-12000|1', false, '', '2026-12-09T00:00:00.000Z', '2026-12-09T00:00:00.000Z'],
    ['tx_dec_ins', '2026-12-10', '2026-12', 'Sample auto insurance', 90, 'Bills & Home', 'fold_csv', '2026-12-10|sample auto insurance|-9000|1', false, '', '2026-12-10T00:00:00.000Z', '2026-12-10T00:00:00.000Z'],
    ['tx_dec_loan', '2026-12-11', '2026-12', 'Sample student loan payment', 150, 'Giving & Misc', 'fold_csv', '2026-12-11|sample student loan payment|-15000|1', false, '', '2026-12-11T00:00:00.000Z', '2026-12-11T00:00:00.000Z'],
    ['tx_dec_stream', '2026-12-12', '2026-12', 'Sample streaming subscription', 15.99, 'Fun & Trips', 'fold_csv', '2026-12-12|sample streaming subscription|-1599|1', false, '', '2026-12-12T00:00:00.000Z', '2026-12-12T00:00:00.000Z'],
    ['tx_dec_shoes', '2026-12-13', '2026-12', 'Sample shoe store', 64, 'Shopping & Family', 'fold_csv', '2026-12-13|sample shoe store|-6400|1', false, '', '2026-12-13T00:00:00.000Z', '2026-12-13T00:00:00.000Z'],
    ['tx_dec_gift', '2026-12-14', '2026-12', 'Sample holiday gift shop', 42, 'Shopping & Family', 'fold_csv', '2026-12-14|sample holiday gift shop|-4200|1', false, '', '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z'],
    ['tx_dec_fee', '2026-12-15', '2026-12', 'Sample annual membership fee', 95, 'Bills & Home', 'fold_csv', '2026-12-15|sample annual membership fee|-9500|1', false, '', '2026-12-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'],
    ['tx_dec_giftcard', '2026-12-16', '2026-12', 'Sample gift card', 25, 'Shopping & Family', 'fold_csv', '2026-12-16|sample gift card|-2500|1', false, '', '2026-12-16T00:00:00.000Z', '2026-12-16T00:00:00.000Z'],
    ['tx_dec_manual_med', '2026-12-17', '2026-12', 'Sample dental clinic', 30, 'Fun & Trips', 'manual', '', false, '', '2026-12-17T00:00:00.000Z', '2026-12-17T00:00:00.000Z'],
    ['tx_dec_refund_old', '2026-12-18', '2026-12', 'Sample shoe store refund', 20, 'Excluded', 'fold_csv', '2026-12-18|sample shoe store refund|2000|1', true, 'needs review: card refund/credit (positive-only sheet; not subtracted from spending)', '2026-12-18T00:00:00.000Z', '2026-12-18T00:00:00.000Z'],
    ['tx_dec_return_income', '2026-12-19', '2026-12', 'Sample TAX RETURN deposit', 200, 'Excluded', 'fold_csv', '2026-12-19|sample tax return deposit|20000|1', true, 'income_or_credit', '2026-12-19T00:00:00.000Z', '2026-12-19T00:00:00.000Z']
  );
  return seed;
}

module.exports = { loadBackend, defaultSeed, savingsSeed, releaseSeed, createSpreadsheet };
