'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { loadBackend, defaultSeed, releaseSeed } = require('../gas-harness.js');

function bucket(api, month, category) {
  return api.call('budget.get', { month }).data.buckets.find((b) => b.category === category);
}

describe('new categories, review moves, refunds, and review banner', () => {
  it('shows the seven new categories at $0 without changing existing targets', () => {
    const api = loadBackend();
    const data = api.call('budget.get', { month: '2026-12' }).data;
    const names = data.buckets.map((b) => b.category);
    ['Groceries', 'Dining', 'Gas & Auto', 'Bills & Home', 'Shopping & Family', 'Fun & Trips', 'Giving & Misc',
      'Medical', 'Utilities', 'Insurance', 'Debt', 'Subscriptions', 'Clothing', 'Gifts & Holidays'].forEach((name) => {
      assert.ok(names.includes(name), name);
    });
    assert.equal(bucket(api, '2026-12', 'Groceries').target, 600);
    assert.equal(bucket(api, '2026-12', 'Medical').target, 0);
    assert.equal(bucket(api, '2026-12', 'Medical').spent, 0);
    assert.equal(data.summary.assigned_to_spend, 2900);
  });

  it('suggests clear moves and leaves ambiguous, manual, excluded, and sinking-fund rows alone', () => {
    const api = loadBackend({ seed: releaseSeed() });
    const data = api.call('budget.get', { month: '2026-12' }).data;
    const byId = {};
    data.move_suggestions.forEach((s) => { byId[s.tx_id] = s; });
    assert.equal(byId.tx_dec_dental.to_category, 'Medical');
    assert.equal(byId.tx_dec_dental.selected, true);
    assert.equal(byId.tx_dec_util.to_category, 'Utilities');
    assert.equal(byId.tx_dec_fee.selected, false);
    assert.match(byId.tx_dec_fee.reason, /card fee|membership/i);
    assert.equal(byId.tx_dec_giftcard.selected, false);
    assert.equal(byId.tx_dec_manual_med, undefined);
    assert.equal(byId.tx_dec_groc, undefined);
    assert.equal(byId.tx_dec_xfer, undefined);
    assert.equal(byId.tx_dec_refund_old, undefined);
  });

  it('does not suggest moving a row after a manual category edit', () => {
    const api = loadBackend({ seed: releaseSeed() });
    api.call('tx.update', { tx_id: 'tx_dec_dental', category: 'Fun & Trips' });
    const ids = api.call('budget.get', { month: '2026-12' }).data.move_suggestions.map((s) => s.tx_id);
    assert.equal(ids.includes('tx_dec_dental'), false);
  });

  it('applies selected moves, moves this month targets, and keeps totals and other months unchanged', () => {
    const api = loadBackend({ seed: releaseSeed() });
    const before = api.call('budget.get', { month: '2026-12' }).data;
    const shoppingBefore = before.buckets.find((b) => b.category === 'Shopping & Family').target;
    const medicalBefore = before.buckets.find((b) => b.category === 'Medical').target;
    const novShopping = api.call('budget.get', { month: '2026-11' }).data.buckets.find((b) => b.category === 'Shopping & Family').target;
    const res = api.call('moves.apply', {
      month: '2026-12',
      tx_ids: ['tx_dec_dental'],
      move_targets: true,
      request_id: 'req-dental-1'
    });
    assert.equal(res.ok, true);
    assert.equal(res.data.moved_count, 1);
    assert.equal(res.data.budget.pending_move, null);
    const after = api.call('budget.get', { month: '2026-12' }).data;
    assert.equal(after.transactions.find((t) => t.tx_id === 'tx_dec_dental').category, 'Medical');
    assert.equal(after.buckets.find((b) => b.category === 'Shopping & Family').target, shoppingBefore - 80);
    assert.equal(after.buckets.find((b) => b.category === 'Medical').target, medicalBefore + 80);
    assert.equal(after.summary.assigned_to_spend, before.summary.assigned_to_spend);
    assert.equal(api.call('budget.get', { month: '2026-11' }).data.buckets.find((b) => b.category === 'Shopping & Family').target, novShopping);

    const again = api.call('moves.apply', {
      month: '2026-12',
      tx_ids: ['tx_dec_dental'],
      move_targets: true,
      request_id: 'req-dental-1'
    });
    assert.equal(again.ok, true);
    assert.equal(again.data.reused, true);
    const persisted = api.call('budget.get', { month: '2026-12' }).data;
    assert.equal(persisted.transactions.find((t) => t.tx_id === 'tx_dec_dental').category, 'Medical');
    assert.equal(persisted.buckets.find((b) => b.category === 'Medical').target, medicalBefore + 80);
  });

  it('does not create negative targets when moved amounts exceed the old target', () => {
    const seed = releaseSeed();
    seed.Targets.push(['2026-12', 'Shopping & Family', 50, 5, '#db2777', '', '2026-12-01T00:00:00.000Z']);
    const api = loadBackend({ seed });
    const beforeTotal = api.call('budget.get', { month: '2026-12' }).data.summary.assigned_to_spend;
    api.call('moves.apply', {
      month: '2026-12',
      tx_ids: ['tx_dec_dental', 'tx_dec_shoes', 'tx_dec_gift'],
      move_targets: true,
      request_id: 'req-over-1'
    });
    const after = api.call('budget.get', { month: '2026-12' }).data;
    assert.equal(after.buckets.find((b) => b.category === 'Shopping & Family').target, 0);
    assert.ok(after.buckets.every((b) => b.target >= 0));
    assert.equal(after.summary.assigned_to_spend, beforeTotal);
  });

  it('keeps targets unchanged when asked', () => {
    const api = loadBackend({ seed: releaseSeed() });
    const before = bucket(api, '2026-12', 'Shopping & Family').target;
    api.call('moves.apply', {
      month: '2026-12',
      tx_ids: ['tx_dec_dental'],
      move_targets: false,
      request_id: 'req-keep-1'
    });
    assert.equal(bucket(api, '2026-12', 'Shopping & Family').target, before);
    assert.equal(bucket(api, '2026-12', 'Medical').target, 0);
  });

  it('counts only needs-review exclusions in the warning and keeps normal exclusions separate', () => {
    const api = loadBackend({ seed: releaseSeed() });
    const data = api.call('budget.get', { month: '2026-12' }).data;
    assert.equal(data.needs_review_count, 1);
    assert.ok(data.excluded_count > data.needs_review_count);
    const clean = loadBackend();
    const cleanData = clean.call('budget.get', { month: '2026-12' }).data;
    assert.equal(cleanData.needs_review_count, 0);
    assert.ok(cleanData.excluded_count >= 2);
  });

  it('lets a needs-review credit become a refund that reduces spending and is not income', () => {
    const api = loadBackend({ seed: releaseSeed() });
    const before = api.call('budget.get', { month: '2026-12' }).data.summary;
    const res = api.call('tx.refund', { tx_id: 'tx_dec_refund_old', category: 'Clothing', mark_refund: true });
    assert.equal(res.ok, true);
    const after = api.call('budget.get', { month: '2026-12' }).data;
    const tx = after.transactions.find((t) => t.tx_id === 'tx_dec_refund_old');
    assert.equal(tx.excluded, false);
    assert.equal(tx.type, 'refund');
    assert.equal(tx.category, 'Clothing');
    assert.equal(after.summary.received_income, before.received_income);
    assert.equal(after.summary.total_spent, before.total_spent - 20);
    assert.equal(after.summary.left_to_spend, before.left_to_spend + 20);
    assert.equal(after.needs_review_count, 0);
  });

  it('does not treat RETURN income, cashback, payments, or user exclusions as refunds', () => {
    const api = loadBackend({ seed: releaseSeed() });
    const pay = api.call('tx.refund', { tx_id: 'tx_dec_xfer', category: 'Groceries', mark_refund: true });
    assert.equal(pay.ok, false);
    const userEx = api.call('tx.refund', { tx_id: 'tx_dec_bonus', category: 'Giving & Misc', mark_refund: true });
    assert.equal(userEx.ok, false);
    const ret = api.call('budget.get', { month: '2026-12' }).data.transactions.find((t) => t.tx_id === 'tx_dec_return_income');
    assert.equal(ret.excluded, true);
    assert.notEqual(ret.type, 'refund');
  });

  it('imports clear new-category expenses and genuine card refunds', () => {
    const api = loadBackend();
    const csv = [
      'Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit',
      '2026-12-21,2026-12-21,0000,Sample dental clinic,Health,42.00,',
      '2026-12-21,2026-12-21,0000,Sample city utilities,Bills,18.00,',
      '2026-12-22,2026-12-22,0000,Sample shoe store refund,Shopping,,20.00',
      '2026-12-22,2026-12-22,0000,Sample cashback reward,Rewards,,5.00',
      '2026-12-22,2026-12-22,0000,AUTOPAY PAYMENT THANK YOU,Payment,,100.00'
    ].join('\n');
    const res = api.call('csv.import', { files: [csv] });
    assert.equal(res.ok, true);
    const data = api.call('budget.get', { month: '2026-12' }).data;
    assert.equal(data.transactions.find((t) => t.description === 'Sample dental clinic').category, 'Medical');
    assert.equal(data.transactions.find((t) => t.description === 'Sample city utilities').category, 'Utilities');
    const refund = data.transactions.find((t) => t.description === 'Sample shoe store refund');
    assert.equal(refund.type, 'refund');
    assert.equal(refund.category, 'Clothing');
    assert.equal(data.transactions.some((t) => /cashback/i.test(t.description)), false);
    assert.equal(data.summary.received_income, 4200);
  });

  it('does not infer a refund from the word RETURN alone', () => {
    const api = loadBackend();
    const csv = 'date,desc,amount\n2026-12-22,Sample TAX RETURN deposit,200\n';
    api.call('csv.import', { files: [csv] });
    const tx = api.call('budget.get', { month: '2026-12' }).data.transactions.find((t) => /TAX RETURN/.test(t.description));
    assert.equal(tx.excluded, true);
    assert.notEqual(tx.type, 'refund');
    assert.notEqual(tx.type, 'income');
  });

  it('preserves learned merchant rules over built-in new-category matches', () => {
    const seed = defaultSeed();
    seed.Settings = seed.Settings.map((row) => {
      if (row[0] === 'category_rules_json') {
        return ['category_rules_json', JSON.stringify([
          { pattern: '^Credit Card Payment$', exclude: true, exclude_reason: 'card_payoff', category: 'Excluded' },
          { pattern: 'Sample dental clinic', category: 'Shopping & Family', learned: true }
        ]), ''];
      }
      return row;
    });
    const api = loadBackend({ seed });
    api.call('csv.import', { files: ['date,desc,amount\n2026-12-22,Sample dental clinic,-12\n'] });
    const tx = api.call('budget.get', { month: '2026-12' }).data.transactions.find((t) => t.description === 'Sample dental clinic');
    assert.equal(tx.category, 'Shopping & Family');
  });

  it('formats server money with thousands separators', () => {
    const api = loadBackend();
    assert.equal(api.context.formatMoneyPlain_(4913.74), '$4,913.74');
    assert.equal(api.context.formatMoneyPlain_(0), '$0.00');
  });

  it('matches abbreviated bank descriptions and common merchants without grocery or vehicle-gas false positives', () => {
    const seed = releaseSeed();
    const rows = [
      ['tx_sf_city', 'Spanish fk city', 'Bills & Home'],
      ['tx_enbridge', 'ENBRIDGE GAS', 'Bills & Home'],
      ['tx_ins', 'AMERICAN GEN LIF INS_PAYMT', 'Bills & Home'],
      ['tx_debt', 'DEPT EDUCATION STUDENT LN', 'Giving & Misc'],
      ['tx_ytv', 'GOOGLE *YOUTUBETV', 'Fun & Trips'],
      ['tx_grok', 'GROK XAI', 'Fun & Trips'],
      ['tx_porkbun', 'PORKBUN.COM', 'Bills & Home'],
      ['tx_anthro', 'Anthropologie', 'Shopping & Family'],
      ['tx_xero', 'SP SHOPXEROSHOES', 'Shopping & Family'],
      ['tx_carters', 'carters, Inc.', 'Shopping & Family'],
      ['tx_macys', 'MACYS MARKETPLACE', 'Shopping & Family'],
      ['tx_quinn', 'SP QFORQUINN', 'Shopping & Family'],
      ['tx_hart', 'SP SALT AND HART', 'Shopping & Family'],
      ['tx_shell', 'SHELL OIL 1234', 'Gas & Auto'],
      ['tx_smiths', 'SMITHS FOOD AND DRUG', 'Groceries']
    ];
    rows.forEach((row, idx) => {
      const day = String(10 + (idx % 10)).padStart(2, '0');
      seed.Transactions.push([
        row[0], '2026-12-' + day, '2026-12', row[1], 12.34, row[2], 'plaid',
        '2026-12-' + day + '|' + row[1].toLowerCase() + '|-1234|1', false, '',
        '2026-12-' + day + 'T00:00:00.000Z', '2026-12-' + day + 'T00:00:00.000Z'
      ]);
    });
    seed.Transactions.push([
      'tx_gift_touched', '2026-12-21', '2026-12', 'Sportsman warehouse gift card', 40, 'Shopping & Family', 'plaid',
      '2026-12-21|sportsman warehouse gift card|-4000|1', false, '',
      '2026-12-21T00:00:00.000Z', '2026-12-22T00:00:00.000Z'
    ]);
    const api = loadBackend({ seed });
    const suggestions = api.call('budget.get', { month: '2026-12' }).data.move_suggestions;
    const byId = {};
    suggestions.forEach((s) => { byId[s.tx_id] = s; });
    assert.equal(byId.tx_sf_city.to_category, 'Utilities');
    assert.equal(byId.tx_enbridge.to_category, 'Utilities');
    assert.equal(byId.tx_ins.to_category, 'Insurance');
    assert.equal(byId.tx_debt.to_category, 'Debt');
    assert.equal(byId.tx_ytv.to_category, 'Subscriptions');
    assert.equal(byId.tx_grok.to_category, 'Subscriptions');
    assert.equal(byId.tx_porkbun.to_category, 'Subscriptions');
    ['tx_anthro', 'tx_xero', 'tx_carters', 'tx_macys', 'tx_quinn', 'tx_hart'].forEach((id) => {
      assert.equal(byId[id].to_category, 'Clothing');
      assert.equal(byId[id].selected, true);
    });
    assert.equal(byId.tx_shell, undefined);
    assert.equal(byId.tx_smiths, undefined);
    assert.equal(byId.tx_gift_touched.selected, false);
    assert.equal(byId.tx_gift_touched.to_category, 'Gifts & Holidays');
    assert.equal(api.context.matchNewCategory_('SINGAPORE AIR'), null);
    assert.equal(api.context.matchNewCategory_('PINNACLE MART'), null);
    assert.equal(api.context.matchNewCategory_('THE GAP KIDS').category, 'Clothing');
    assert.equal(api.context.matchNewCategory_('SP SHOPXEROSHOES').category, 'Clothing');
    assert.deepEqual(
      suggestions.map((s) => s.to_category).filter((cat, idx, all) => all.indexOf(cat) === idx),
      ['Medical', 'Utilities', 'Insurance', 'Debt', 'Subscriptions', 'Clothing', 'Gifts & Holidays']
    );

    const imported = loadBackend();
    imported.call('csv.import', { files: ['date,desc,amount\n2026-12-22,ENBRIDGE GAS,-18.20\n2026-12-22,SHELL OIL 1234,-22.10\n2026-12-22,Sample grocery market,-31.00\n'] });
    const afterImport = imported.call('budget.get', { month: '2026-12' }).data.transactions;
    assert.equal(afterImport.find((t) => t.description === 'ENBRIDGE GAS').category, 'Utilities');
    assert.equal(afterImport.find((t) => t.description === 'SHELL OIL 1234').category, 'Gas & Auto');
    assert.equal(afterImport.find((t) => t.description === 'Sample grocery market').category, 'Groceries');
  });

  it('does not offer refund marking for outflows or unclear inflows, and defaults to a matching purchase', () => {
    const seed = releaseSeed();
    seed.Transactions.push(
      ['tx_out_review', '2026-12-21', '2026-12', 'Sample unclear outflow', 18, 'Excluded', 'plaid', '2026-12-21|sample unclear outflow|-1800|1', true, 'needs review: unknown outflow', '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z'],
      ['tx_micro', '2026-12-21', '2026-12', 'ACCTVERIFY MICRO DEPOSIT', 0.12, 'Excluded', 'plaid', '2026-12-21|acctverify micro deposit|12|1', true, 'needs review: unclear credit', '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z'],
      ['tx_bank_pay', '2026-12-21', '2026-12', 'Sample bank payment thank you', 50, 'Excluded', 'plaid', '2026-12-21|sample bank payment thank you|5000|1', true, 'needs review: unclear credit', '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z']
    );
    const api = loadBackend({ seed });
    const data = api.call('budget.get', { month: '2026-12' }).data;
    const refund = data.transactions.find((t) => t.tx_id === 'tx_dec_refund_old');
    assert.equal(refund.refund_eligible, true);
    assert.equal(refund.suggested_refund_category, 'Shopping & Family');
    assert.equal(data.transactions.find((t) => t.tx_id === 'tx_out_review').refund_eligible, false);
    assert.equal(data.transactions.find((t) => t.tx_id === 'tx_micro').refund_eligible, false);
    assert.equal(data.transactions.find((t) => t.tx_id === 'tx_bank_pay').refund_eligible, false);
    assert.equal(api.call('tx.refund', { tx_id: 'tx_out_review', category: 'Groceries', mark_refund: true }).ok, false);
    assert.equal(api.call('tx.refund', { tx_id: 'tx_micro', category: 'Groceries', mark_refund: true }).ok, false);
    const before = api.call('budget.get', { month: '2026-12' }).data.summary.total_spent;
    assert.equal(api.call('tx.refund', { tx_id: 'tx_dec_refund_old', category: '', mark_refund: true }).ok, false);
    const marked = api.call('tx.refund', { tx_id: 'tx_dec_refund_old', category: refund.suggested_refund_category, mark_refund: true });
    assert.equal(marked.ok, true);
    assert.equal(api.call('budget.get', { month: '2026-12' }).data.summary.total_spent, before - 20);
  });

  it('resumes a partial Apply so transactions and targets stay consistent', () => {
    const api = loadBackend({ seed: releaseSeed() });
    const before = api.call('budget.get', { month: '2026-12' }).data;
    const sheet = api.ss.getSheetByName('Targets');
    const originalGetRange = sheet.getRange.bind(sheet);
    let writes = 0;
    sheet.getRange = function() {
      const range = originalGetRange.apply(sheet, arguments);
      const setValues = range.setValues.bind(range);
      range.setValues = function(values) {
        writes += 1;
        if (writes === 2) throw new Error('Synthetic target write failure');
        return setValues(values);
      };
      return range;
    };
    const first = api.call('moves.apply', {
      month: '2026-12',
      tx_ids: ['tx_dec_dental', 'tx_dec_util'],
      move_targets: true,
      request_id: 'req-partial-1'
    });
    assert.equal(first.ok, false);
    sheet.getRange = originalGetRange;
    const retry = api.call('moves.apply', {
      month: '2026-12',
      tx_ids: ['tx_dec_dental', 'tx_dec_util'],
      move_targets: true,
      request_id: 'req-partial-1'
    });
    assert.equal(retry.ok, true);
    const after = api.call('budget.get', { month: '2026-12' }).data;
    assert.equal(after.transactions.find((t) => t.tx_id === 'tx_dec_dental').category, 'Medical');
    assert.equal(after.transactions.find((t) => t.tx_id === 'tx_dec_util').category, 'Utilities');
    assert.equal(after.buckets.find((b) => b.category === 'Medical').target, 80);
    assert.equal(after.buckets.find((b) => b.category === 'Utilities').target, 120);
    assert.equal(after.summary.assigned_to_spend, before.summary.assigned_to_spend);
    assert.deepEqual(after.buckets.map((b) => b.category), before.buckets.map((b) => b.category));
    const again = api.call('moves.apply', {
      month: '2026-12',
      tx_ids: ['tx_dec_dental', 'tx_dec_util'],
      move_targets: true,
      request_id: 'req-partial-1'
    });
    assert.equal(again.data.reused, true);
    assert.equal(api.call('budget.get', { month: '2026-12' }).data.buckets.find((b) => b.category === 'Medical').target, 80);
  });

  it('recovers an interrupted Apply after a new Review moves request id', () => {
    const api = loadBackend({ seed: releaseSeed() });
    const before = api.call('budget.get', { month: '2026-12' }).data;
    const txSheet = api.ss.getSheetByName('Transactions');
    const originalTxGetRange = txSheet.getRange.bind(txSheet);
    let txWrites = 0;
    txSheet.getRange = function() {
      const range = originalTxGetRange.apply(txSheet, arguments);
      const setValues = range.setValues.bind(range);
      range.setValues = function(values) {
        txWrites += 1;
        if (txWrites === 2) throw new Error('Synthetic transaction write failure');
        return setValues(values);
      };
      return range;
    };
    const first = api.call('moves.apply', {
      month: '2026-12',
      tx_ids: ['tx_dec_dental', 'tx_dec_util'],
      move_targets: true,
      request_id: 'req-tx-fail-1'
    });
    assert.equal(first.ok, false);
    txSheet.getRange = originalTxGetRange;
    const mid = api.call('budget.get', { month: '2026-12' }).data;
    assert.equal(mid.transactions.find((t) => t.tx_id === 'tx_dec_dental').category, 'Medical');
    assert.equal(mid.transactions.find((t) => t.tx_id === 'tx_dec_util').category, 'Bills & Home');

    assert.equal(mid.pending_move.planned_count, 2);
    const blocked = api.call('moves.apply', {
      month: '2026-12',
      tx_ids: ['tx_dec_util'],
      move_targets: false,
      request_id: 'req-tx-fail-2'
    });
    assert.equal(blocked.ok, false);
    assert.match(blocked.error.message, /unfinished category move/i);
    assert.equal(api.call('budget.get', { month: '2026-12' }).data.transactions.find((t) => t.tx_id === 'tx_dec_util').category, 'Bills & Home');
    const retryNewId = api.call('moves.apply', {
      month: '2026-12',
      finish_pending: true
    });
    assert.equal(retryNewId.ok, true);
    const afterTxFail = api.call('budget.get', { month: '2026-12' }).data;
    assert.equal(afterTxFail.transactions.find((t) => t.tx_id === 'tx_dec_dental').category, 'Medical');
    assert.equal(afterTxFail.transactions.find((t) => t.tx_id === 'tx_dec_util').category, 'Utilities');
    assert.equal(afterTxFail.buckets.find((b) => b.category === 'Medical').target, 80);
    assert.equal(afterTxFail.buckets.find((b) => b.category === 'Utilities').target, 120);
    assert.equal(afterTxFail.summary.assigned_to_spend, before.summary.assigned_to_spend);

    const apiTargets = loadBackend({ seed: releaseSeed() });
    const targetSheet = apiTargets.ss.getSheetByName('Targets');
    const originalTargetGetRange = targetSheet.getRange.bind(targetSheet);
    let targetWrites = 0;
    targetSheet.getRange = function() {
      const range = originalTargetGetRange.apply(targetSheet, arguments);
      const setValues = range.setValues.bind(range);
      range.setValues = function(values) {
        targetWrites += 1;
        if (targetWrites === 2) throw new Error('Synthetic target write failure');
        return setValues(values);
      };
      return range;
    };
    const targetFail = apiTargets.call('moves.apply', {
      month: '2026-12',
      tx_ids: ['tx_dec_dental', 'tx_dec_util'],
      move_targets: true,
      request_id: 'req-target-fail-1'
    });
    assert.equal(targetFail.ok, false);
    targetSheet.getRange = originalTargetGetRange;
    const pendingTargets = apiTargets.call('budget.get', { month: '2026-12' }).data;
    assert.equal(pendingTargets.pending_move.planned_count, 2);
    assert.equal(pendingTargets.pending_move.remaining_count, 0);
    assert.equal(pendingTargets.transactions.find((t) => t.tx_id === 'tx_dec_dental').category, 'Medical');
    assert.equal(pendingTargets.transactions.find((t) => t.tx_id === 'tx_dec_util').category, 'Utilities');
    const blockedTargets = apiTargets.call('moves.apply', {
      month: '2026-12',
      tx_ids: ['tx_dec_ins'],
      move_targets: false,
      request_id: 'req-target-fail-2'
    });
    assert.equal(blockedTargets.ok, false);
    const retryTargets = apiTargets.call('moves.apply', {
      month: '2026-12',
      finish_pending: true
    });
    assert.equal(retryTargets.ok, true);
    const afterTargetFail = apiTargets.call('budget.get', { month: '2026-12' }).data;
    assert.equal(afterTargetFail.pending_move, null);
    assert.equal(afterTargetFail.transactions.find((t) => t.tx_id === 'tx_dec_dental').category, 'Medical');
    assert.equal(afterTargetFail.transactions.find((t) => t.tx_id === 'tx_dec_util').category, 'Utilities');
    assert.equal(afterTargetFail.buckets.find((b) => b.category === 'Medical').target, 80);
    assert.equal(afterTargetFail.buckets.find((b) => b.category === 'Utilities').target, 120);
    assert.equal(afterTargetFail.summary.assigned_to_spend, before.summary.assigned_to_spend);
  });

  it('does not overwrite a later target or category edit after a failed Apply', () => {
    const api = loadBackend({ seed: releaseSeed() });
    const sheet = api.ss.getSheetByName('Targets');
    const originalGetRange = sheet.getRange.bind(sheet);
    let writes = 0;
    sheet.getRange = function() {
      const range = originalGetRange.apply(sheet, arguments);
      const setValues = range.setValues.bind(range);
      range.setValues = function(values) {
        writes += 1;
        if (writes === 2) throw new Error('Synthetic target write failure');
        return setValues(values);
      };
      return range;
    };
    const first = api.call('moves.apply', {
      month: '2026-12',
      tx_ids: ['tx_dec_dental', 'tx_dec_util'],
      move_targets: true,
      request_id: 'req-edit-1'
    });
    assert.equal(first.ok, false);
    sheet.getRange = originalGetRange;
    assert.equal(api.call('target.save', {
      category: 'Medical',
      target_amount: 25,
      scope: 'month',
      month: '2026-12'
    }).ok, true);
    const retryTarget = api.call('moves.apply', {
      month: '2026-12',
      tx_ids: ['tx_dec_dental', 'tx_dec_util'],
      move_targets: true,
      request_id: 'req-edit-1'
    });
    assert.equal(retryTarget.ok, true);
    const afterTargetEdit = api.call('budget.get', { month: '2026-12' }).data;
    assert.equal(afterTargetEdit.buckets.find((b) => b.category === 'Medical').target, 25);
    assert.equal(afterTargetEdit.buckets.find((b) => b.category === 'Utilities').target, 120);
    assert.equal(afterTargetEdit.transactions.find((t) => t.tx_id === 'tx_dec_dental').category, 'Medical');

    const apiTx = loadBackend({ seed: releaseSeed() });
    const txSheet = apiTx.ss.getSheetByName('Transactions');
    const originalTxGetRange = txSheet.getRange.bind(txSheet);
    let txWrites = 0;
    txSheet.getRange = function() {
      const range = originalTxGetRange.apply(txSheet, arguments);
      const setValues = range.setValues.bind(range);
      range.setValues = function(values) {
        txWrites += 1;
        if (txWrites === 2) throw new Error('Synthetic transaction write failure');
        return setValues(values);
      };
      return range;
    };
    assert.equal(apiTx.call('moves.apply', {
      month: '2026-12',
      tx_ids: ['tx_dec_dental', 'tx_dec_util'],
      move_targets: true,
      request_id: 'req-edit-tx-1'
    }).ok, false);
    txSheet.getRange = originalTxGetRange;
    assert.equal(apiTx.call('tx.update', { tx_id: 'tx_dec_dental', category: 'Shopping & Family' }).ok, true);
    const retryTx = apiTx.call('moves.apply', {
      month: '2026-12',
      tx_ids: ['tx_dec_dental', 'tx_dec_util'],
      move_targets: true,
      request_id: 'req-edit-tx-1'
    });
    assert.equal(retryTx.ok, true);
    const afterTxEdit = apiTx.call('budget.get', { month: '2026-12' }).data;
    assert.equal(afterTxEdit.transactions.find((t) => t.tx_id === 'tx_dec_dental').category, 'Shopping & Family');
    assert.equal(afterTxEdit.transactions.find((t) => t.tx_id === 'tx_dec_util').category, 'Utilities');
    assert.equal(afterTxEdit.buckets.find((b) => b.category === 'Medical').target, 0);
    assert.equal(afterTxEdit.buckets.find((b) => b.category === 'Utilities').target, 120);
  });

  it('suggests a refund category from a meaningful merchant name only', () => {
    const seed = releaseSeed();
    seed.Transactions.push(
      ['tx_dec_cafe_refund', '2026-12-21', '2026-12', 'Sample cafe refund', 12, 'Excluded', 'fold_csv', '2026-12-21|sample cafe refund|1200|1', true, 'needs review: card refund/credit (positive-only sheet; not subtracted from spending)', '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z'],
      ['tx_dec_generic_refund', '2026-12-21', '2026-12', 'Sample store refund', 9, 'Excluded', 'fold_csv', '2026-12-21|sample store refund|900|1', true, 'needs review: card refund/credit (positive-only sheet; not subtracted from spending)', '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z']
    );
    const api = loadBackend({ seed });
    const data = api.call('budget.get', { month: '2026-12' }).data;
    assert.equal(data.transactions.find((t) => t.tx_id === 'tx_dec_refund_old').suggested_refund_category, 'Shopping & Family');
    assert.equal(data.transactions.find((t) => t.tx_id === 'tx_dec_cafe_refund').suggested_refund_category, 'Dining');
    assert.equal(data.transactions.find((t) => t.tx_id === 'tx_dec_generic_refund').suggested_refund_category, '');
  });

  it('protects pre-release hand-edited rows without hiding ambiguous gift cards', () => {
    const seed = releaseSeed();
    seed.Transactions.push(
      ['tx_dec_dental_touched', '2026-12-21', '2026-12', 'Sample dental clinic', 33, 'Shopping & Family', 'fold_csv', '2026-12-21|sample dental clinic|-3300|1', false, '', '2026-12-21T00:00:00.000Z', '2026-12-22T00:00:00.000Z'],
      ['tx_dec_gift_touched', '2026-12-21', '2026-12', 'Sportsman warehouse gift card', 40, 'Shopping & Family', 'fold_csv', '2026-12-21|sportsman warehouse gift card|-4000|1', false, '', '2026-12-21T00:00:00.000Z', '2026-12-22T00:00:00.000Z'],
      ['tx_dec_fee_touched', '2026-12-21', '2026-12', 'Sample annual membership fee', 95, 'Bills & Home', 'fold_csv', '2026-12-21|sample annual membership fee|-9500|2', false, '', '2026-12-21T00:00:00.000Z', '2026-12-22T00:00:00.000Z']
    );
    const api = loadBackend({ seed });
    const byId = {};
    api.call('budget.get', { month: '2026-12' }).data.move_suggestions.forEach((s) => { byId[s.tx_id] = s; });
    assert.equal(byId.tx_dec_dental_touched, undefined);
    assert.equal(byId.tx_dec_giftcard.selected, false);
    assert.equal(byId.tx_dec_gift_touched.selected, false);
    assert.equal(byId.tx_dec_gift_touched.to_category, 'Gifts & Holidays');
    assert.equal(byId.tx_dec_fee_touched.selected, false);
    assert.equal(byId.tx_dec_fee_touched.to_category, 'Subscriptions');
  });

  it('keeps sinking fund links when applying unrelated category moves', () => {
    const api = loadBackend({ seed: releaseSeed() });
    api.call('tx.update', { tx_id: 'tx_dec_xfer', fund_id: 'fund_demo' });
    api.call('moves.apply', {
      month: '2026-12',
      tx_ids: ['tx_dec_util'],
      move_targets: true,
      request_id: 'req-fund-1'
    });
    const tx = api.call('budget.get', { month: '2026-12' }).data.transactions.find((t) => t.tx_id === 'tx_dec_xfer');
    assert.equal(tx.exclude_reason, 'sinking_fund');
    assert.equal(tx.fund_id, 'fund_demo');
  });
});
