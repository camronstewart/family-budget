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
