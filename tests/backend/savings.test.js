'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { loadBackend, defaultSeed } = require('../gas-harness.js');

function monthSummary(api, month) {
  return api.call('budget.get', { month }).data.summary;
}

function account(api, id) {
  return api.call('budget.get', { month: '2026-12' }).data.savings_accounts.find((a) => a.account_id === id);
}

function fund(api, id) {
  return api.call('budget.get', { month: '2026-12' }).data.sinking_funds.find((f) => f.id === id);
}

function seedWithSavings() {
  const seed = defaultSeed();
  seed.SinkingFunds = [
    ['id', 'name', 'goal_amount', 'saved_amount', 'monthly_target', 'target_date', 'icon', 'updated_at', 'account_id'],
    ['fund_trips', 'Family Trips', 6000, 0, 250, '', 'plane', '', 'schwab_family'],
    ['fund_car', 'Car Replacement', 8000, 0, 200, '', 'car', '', 'schwab_family'],
    ['fund_gifts', 'Christmas & Gifts', 1500, 0, 100, '', 'gift', '', 'schwab_family'],
    ['fund_demo', 'Car repair', 1200, 400, 100, '2027-06', 'car', '', '']
  ];
  seed.SavingsBalances = [
    ['account_id', 'account_name', 'balance', 'last_updated'],
    ['schwab_family', 'Schwab Family Saving', 10000, '2026-12-26T12:00:00.000Z'],
    ['navy_federal', 'Navy Federal savings', '', '']
  ];
  seed.SavingsAccounts = [
    ['account_id', 'account_name', 'minimum_balance', 'updated_at'],
    ['schwab_family', 'Schwab Family Saving', 3000, '2026-12-26T12:00:00.000Z']
  ];
  seed.Transactions.push(
    ['tx_dec_save_out', '2026-12-20', '2026-12', 'Sample transfer to savings', 250, 'Excluded', 'plaid', '2026-12-20|sample transfer to savings|-25000|1', true, 'savings_investment', '2026-12-20T00:00:00.000Z', '2026-12-20T00:00:00.000Z'],
    ['tx_dec_save_in', '2026-12-20', '2026-12', 'Sample savings deposit', 250, 'Excluded', 'plaid', '2026-12-20|sample savings deposit|25000|1', true, 'savings_investment', '2026-12-20T00:00:00.000Z', '2026-12-20T00:00:00.000Z'],
    ['tx_dec_card', '2026-12-21', '2026-12', 'Sample credit card payment', 180, 'Excluded', 'fold_csv', '2026-12-21|sample credit card payment|-18000|1', true, 'card_payoff', '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z']
  );
  return seed;
}

describe('savings account linking for sinking funds', () => {
  let api;
  beforeEach(() => { api = loadBackend({ seed: seedWithSavings() }); });

  it('shows actual balance, minimum, available, and missing balances honestly', () => {
    const schwab = account(api, 'schwab_family');
    assert.equal(schwab.balance, 10000);
    assert.equal(schwab.minimum_balance, 3000);
    assert.equal(schwab.available_for_funds, 7000);
    assert.equal(schwab.balance_missing, false);
    assert.equal(schwab.last_updated, '2026-12-26T12:00:00.000Z');

    const navy = account(api, 'navy_federal');
    assert.equal(navy.balance, null);
    assert.equal(navy.balance_missing, true);
    assert.equal(navy.available_for_funds, null);
    assert.equal(navy.unassigned, null);
  });

  it('assigns existing savings without changing the month budget', () => {
    const before = monthSummary(api, '2026-12');
    const res = api.call('savings.allocate', {
      account_id: 'schwab_family',
      minimum_balance: 3000,
      allocations: [
        { fund_id: 'fund_trips', amount: 3000 },
        { fund_id: 'fund_car', amount: 2000 },
        { fund_id: 'fund_gifts', amount: 1000 }
      ]
    });
    assert.equal(res.ok, true);
    assert.equal(res.data.account.unassigned, 1000);
    assert.equal(res.data.account.over_allocated, false);
    assert.equal(fund(api, 'fund_trips').saved_amount, 3000);
    const after = monthSummary(api, '2026-12');
    assert.equal(after.left_to_spend, before.left_to_spend);
    assert.equal(after.assigned_to_savings, before.assigned_to_savings);
    assert.equal(fund(api, 'fund_demo').saved_amount, 400);
  });

  it('warns when allocations exceed money above the minimum', () => {
    const res = api.call('savings.allocate', {
      account_id: 'schwab_family',
      allocations: [
        { fund_id: 'fund_trips', amount: 4000 },
        { fund_id: 'fund_car', amount: 2500 },
        { fund_id: 'fund_gifts', amount: 1000 }
      ]
    });
    assert.equal(res.ok, true);
    assert.equal(res.data.account.over_allocated, true);
    assert.equal(res.data.account.over_amount, 500);
    assert.match(res.data.warning, /exceed/i);
  });

  it('rejects savings accounts that are not on the allowlist', () => {
    const res = api.call('fund.link', { id: 'fund_demo', account_id: 'unknown_checking' });
    assert.equal(res.ok, false);
    assert.match(res.error.message, /Schwab Family Saving/);
  });

  it('linked monthly deposits reduce the month and stay pending', () => {
    api.call('savings.allocate', {
      account_id: 'schwab_family',
      allocations: [{ fund_id: 'fund_trips', amount: 3000 }]
    });
    const before = monthSummary(api, '2026-12');
    const res = api.call('fund.adjust', { id: 'fund_trips', month: '2026-12', amount: 250, kind: 'deposit' });
    assert.equal(res.ok, true);
    assert.equal(fund(api, 'fund_trips').saved_amount, 3250);
    assert.equal(fund(api, 'fund_trips').pending_amount, 250);
    const after = monthSummary(api, '2026-12');
    assert.equal(after.left_to_spend, before.left_to_spend - 250);
    const moves = api.ss.getSheetByName('FundMoves');
    assert.equal(moves.data[1][1], '2026-12');
    assert.equal(moves.data[1][7], 'pending');
  });

  it('categorizes an excluded synced transfer onto a fund and deducts that month', () => {
    const before = monthSummary(api, '2026-12');
    const res = api.call('tx.update', { tx_id: 'tx_dec_save_out', fund_id: 'fund_trips' });
    assert.equal(res.ok, true);
    assert.equal(res.data.fund_matched, false);
    assert.equal(fund(api, 'fund_trips').saved_amount, 250);
    const after = monthSummary(api, '2026-12');
    assert.equal(after.left_to_spend, before.left_to_spend - 250);
    assert.equal(after.total_spent, before.total_spent);
    const tx = api.call('budget.get', { month: '2026-12' }).data.transactions.find((t) => t.tx_id === 'tx_dec_save_out');
    assert.equal(tx.fund_id, 'fund_trips');
    assert.equal(tx.excluded, true);
    assert.equal(tx.direction, 'out');
  });

  it('asks before linking the incoming side and does not deduct twice', () => {
    api.call('tx.update', { tx_id: 'tx_dec_save_out', fund_id: 'fund_trips' });
    const mid = monthSummary(api, '2026-12');
    const preview = api.call('tx.update', { tx_id: 'tx_dec_save_in', fund_id: 'fund_trips' });
    assert.equal(preview.ok, true);
    assert.equal(preview.data.needs_match_choice, true);
    assert.equal(fund(api, 'fund_trips').saved_amount, 250);
    const paired = api.call('tx.update', {
      tx_id: 'tx_dec_save_in',
      fund_id: 'fund_trips',
      match_action: 'link',
      match_tx_id: 'tx_dec_save_out'
    });
    assert.equal(paired.data.fund_matched, true);
    assert.equal(fund(api, 'fund_trips').saved_amount, 250);
    assert.equal(monthSummary(api, '2026-12').left_to_spend, mid.left_to_spend);
  });

  it('does not auto-match a pending deposit to an unrelated same-amount transfer', () => {
    api.call('fund.link', { id: 'fund_trips', account_id: 'schwab_family' });
    api.call('fund.adjust', { id: 'fund_trips', month: '2026-12', amount: 250, kind: 'deposit' });
    const seedRow = api.ss.getSheetByName('Transactions');
    seedRow.appendRow(['tx_unrelated_250', '2026-12-26', '2026-12', 'Sample unrelated internal transfer', 250, 'Excluded', 'plaid', '2026-12-26|sample unrelated internal transfer|-25000|1', true, 'internal_transfer', '2026-12-26T00:00:00.000Z', '2026-12-26T00:00:00.000Z']);
    const afterGet = api.call('budget.get', { month: '2026-12' }).data;
    const unrelated = afterGet.transactions.find((t) => t.tx_id === 'tx_unrelated_250');
    assert.equal(unrelated.fund_id, '');
    assert.equal(fund(api, 'fund_trips').pending_amount, 250);
    assert.equal(fund(api, 'fund_trips').saved_amount, 250);

    const preview = api.call('tx.update', { tx_id: 'tx_dec_save_out', fund_id: 'fund_trips' });
    assert.equal(preview.data.needs_match_choice, true);
    const linked = api.call('tx.update', {
      tx_id: 'tx_dec_save_out',
      fund_id: 'fund_trips',
      match_action: 'link',
      match_move_id: preview.data.candidates[0].move_id
    });
    assert.equal(linked.data.fund_matched, true);
    assert.equal(fund(api, 'fund_trips').saved_amount, 250);
    assert.equal(fund(api, 'fund_trips').pending_amount, 0);
  });

  it('asks when direction is unknown and a same-amount fund transfer already exists', () => {
    api.call('tx.update', { tx_id: 'tx_dec_save_out', fund_id: 'fund_trips' });
    api.ss.getSheetByName('Transactions').appendRow(['tx_unknown_dir', '2026-12-21', '2026-12', 'Sample unknown direction transfer', 250, 'Excluded', 'manual', '', true, 'savings_investment', '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z']);
    const preview = api.call('tx.update', { tx_id: 'tx_unknown_dir', fund_id: 'fund_trips' });
    assert.equal(preview.data.needs_match_choice, true);
    assert.equal(fund(api, 'fund_trips').saved_amount, 250);
    const separate = api.call('tx.update', { tx_id: 'tx_unknown_dir', fund_id: 'fund_trips', match_action: 'separate' });
    assert.equal(separate.data.fund_matched, false);
    assert.equal(fund(api, 'fund_trips').saved_amount, 500);
  });

  it('lets the user count an opposite same-amount transfer separately', () => {
    api.call('tx.update', { tx_id: 'tx_dec_save_out', fund_id: 'fund_trips' });
    const preview = api.call('tx.update', { tx_id: 'tx_dec_save_in', fund_id: 'fund_trips' });
    assert.equal(preview.data.needs_match_choice, true);
    api.call('tx.update', { tx_id: 'tx_dec_save_in', fund_id: 'fund_trips', match_action: 'separate' });
    assert.equal(fund(api, 'fund_trips').saved_amount, 500);
  });

  it('undoes a fund categorization and restores the month', () => {
    const before = monthSummary(api, '2026-12');
    api.call('tx.update', { tx_id: 'tx_dec_save_out', fund_id: 'fund_trips' });
    const undone = api.call('tx.update', { tx_id: 'tx_dec_save_out', fund_id: '' });
    assert.equal(undone.ok, true);
    assert.equal(fund(api, 'fund_trips').saved_amount, 0);
    assert.equal(monthSummary(api, '2026-12').left_to_spend, before.left_to_spend);
    const tx = api.call('budget.get', { month: '2026-12' }).data.transactions.find((t) => t.tx_id === 'tx_dec_save_out');
    assert.equal(tx.category, 'Excluded');
    assert.equal(tx.excluded, true);
    assert.equal(tx.fund_id, '');
  });

  it('undoing the counted side also restores the paired side', () => {
    api.call('tx.update', { tx_id: 'tx_dec_save_out', fund_id: 'fund_trips' });
    api.call('tx.update', { tx_id: 'tx_dec_save_in', fund_id: 'fund_trips', match_action: 'link', match_tx_id: 'tx_dec_save_out' });
    api.call('tx.update', { tx_id: 'tx_dec_save_out', fund_id: '' });
    const data = api.call('budget.get', { month: '2026-12' }).data;
    assert.equal(fund(api, 'fund_trips').saved_amount, 0);
    assert.equal(data.transactions.find((t) => t.tx_id === 'tx_dec_save_out').fund_id, '');
    assert.equal(data.transactions.find((t) => t.tx_id === 'tx_dec_save_in').fund_id, '');
    assert.equal(data.transactions.find((t) => t.tx_id === 'tx_dec_save_out').category, 'Excluded');
    assert.equal(data.transactions.find((t) => t.tx_id === 'tx_dec_save_in').category, 'Excluded');
  });

  it('does not warn that pending deposits over-allocate before the bank balance rises', () => {
    api.call('savings.allocate', {
      account_id: 'schwab_family',
      allocations: [
        { fund_id: 'fund_trips', amount: 3000 },
        { fund_id: 'fund_car', amount: 2000 },
        { fund_id: 'fund_gifts', amount: 2000 }
      ]
    });
    api.call('fund.adjust', { id: 'fund_trips', month: '2026-12', amount: 250, kind: 'deposit' });
    const schwab = account(api, 'schwab_family');
    assert.equal(schwab.pending_total, 250);
    assert.equal(schwab.over_allocated, false);
  });

  it('leaves credit card payments excluded until the user categorizes them', () => {
    const tx = api.call('budget.get', { month: '2026-12' }).data.transactions.find((t) => t.tx_id === 'tx_dec_card');
    assert.equal(tx.excluded, true);
    assert.equal(tx.exclude_reason, 'card_payoff');
    assert.equal(tx.fund_id, '');
    assert.equal(monthSummary(api, '2026-12').assigned_to_savings, 0);
  });

  it('restores a user fund categorization if a later sync rewrites the transaction row', () => {
    api.call('tx.update', { tx_id: 'tx_dec_save_out', fund_id: 'fund_trips' });
    const sheet = api.ss.getSheetByName('Transactions');
    const row = sheet.data.find((r) => r[0] === 'tx_dec_save_out');
    row[5] = 'Excluded';
    row[8] = true;
    row[9] = 'savings_investment';
    const tx = api.call('budget.get', { month: '2026-12' }).data.transactions.find((t) => t.tx_id === 'tx_dec_save_out');
    assert.equal(tx.fund_id, 'fund_trips');
    assert.equal(tx.exclude_reason, 'sinking_fund');
    assert.equal(fund(api, 'fund_trips').saved_amount, 250);
  });

  it('works for imported CSV transfers with signed dedupe keys', () => {
    const csv = 'date,desc,amount\n2026-12-22,Sample savings transfer,-75\n';
    const imported = api.call('csv.import', { files: [csv] });
    assert.equal(imported.ok, true);
    const tx = api.call('budget.get', { month: '2026-12' }).data.transactions.find((t) => t.description === 'Sample savings transfer');
    assert.equal(tx.excluded, true);
    assert.equal(tx.direction, 'out');
    const before = monthSummary(api, '2026-12');
    api.call('tx.update', { tx_id: tx.tx_id, fund_id: 'fund_gifts' });
    assert.equal(fund(api, 'fund_gifts').saved_amount, 75);
    assert.equal(monthSummary(api, '2026-12').left_to_spend, before.left_to_spend - 75);
  });

  it('keeps unlinked fund deposits on the existing month path', () => {
    const before = monthSummary(api, '2026-12');
    api.call('fund.adjust', { id: 'fund_demo', month: '2026-12', amount: 50, kind: 'deposit' });
    assert.equal(fund(api, 'fund_demo').saved_amount, 450);
    assert.equal(fund(api, 'fund_demo').pending_amount, 0);
    assert.equal(monthSummary(api, '2026-12').left_to_spend, before.left_to_spend - 50);
  });
});

describe('Fold Reserve manual savings account', () => {
  let api;
  beforeEach(() => { api = loadBackend({ seed: seedWithSavings() }); });

  function balancesSheet() {
    return api.ss.getSheetByName('SavingsBalances').data;
  }

  it('lists Fold Reserve as a manual catalog account and keeps the other two Plaid-synced', () => {
    const accounts = api.call('budget.get', { month: '2026-12' }).data.savings_accounts;
    assert.deepEqual(accounts.map((a) => a.account_id), ['schwab_family', 'navy_federal', 'fold_reserve']);
    const fold = account(api, 'fold_reserve');
    assert.equal(fold.name, 'Fold Reserve');
    assert.equal(fold.is_manual, true);
    assert.equal(fold.source, 'manual');
    assert.equal(fold.balance_missing, true);
    ['schwab_family', 'navy_federal'].forEach((id) => {
      assert.equal(account(api, id).is_manual, false);
      assert.equal(account(api, id).source, 'plaid');
    });
  });

  it('still rejects accounts that are not on the three-account catalog', () => {
    const res = api.call('fund.link', { id: 'fund_demo', account_id: 'unknown_checking' });
    assert.equal(res.ok, false);
    assert.match(res.error.message, /Fold Reserve/);
    assert.match(res.error.message, /Schwab Family Saving/);
  });

  it('lets the household edit the Fold Reserve balance without touching other SavingsBalances rows', () => {
    const before = balancesSheet().map((row) => row.slice());
    const saved = api.call('savings.balance.save', {
      account_id: 'fold_reserve',
      balance: 800,
      minimum_balance: 100
    });
    assert.equal(saved.ok, true);
    const fold = account(api, 'fold_reserve');
    assert.equal(fold.balance, 800);
    assert.equal(fold.minimum_balance, 100);
    assert.equal(fold.available_for_funds, 700);
    assert.equal(fold.balance_missing, false);
    assert.match(fold.last_updated, /^\d{4}-\d{2}-\d{2}T/);

    const after = balancesSheet();
    assert.deepEqual(after.find((row) => row[0] === 'schwab_family'), before.find((row) => row[0] === 'schwab_family'));
    assert.deepEqual(after.find((row) => row[0] === 'navy_federal'), before.find((row) => row[0] === 'navy_federal'));
    const foldRow = after.find((row) => row[0] === 'fold_reserve');
    assert.equal(foldRow[1], 'Fold Reserve');
    assert.equal(foldRow[2], 800);
    assert.match(String(foldRow[3]), /^\d{4}-\d{2}-\d{2}T/);
  });

  it('rejects balance edits for Plaid-synced accounts', () => {
    ['schwab_family', 'navy_federal'].forEach((id) => {
      const res = api.call('savings.balance.save', { account_id: id, balance: 1 });
      assert.equal(res.ok, false);
      assert.match(res.error.message, /stays synced from the bank/);
    });
    assert.equal(account(api, 'schwab_family').balance, 10000);
  });

  it('links a sinking fund to Fold Reserve and reports allocated and unassigned cash', () => {
    api.call('savings.balance.save', { account_id: 'fold_reserve', balance: 800, minimum_balance: 100 });
    const linked = api.call('fund.link', { id: 'fund_demo', account_id: 'fold_reserve' });
    assert.equal(linked.ok, true);
    assert.equal(fund(api, 'fund_demo').account_id, 'fold_reserve');
    assert.equal(fund(api, 'fund_demo').account_name, 'Fold Reserve');
    assert.equal(fund(api, 'fund_demo').account_is_manual, true);
    const fold = account(api, 'fold_reserve');
    assert.equal(fold.allocated, 400);
    assert.equal(fold.unassigned, 300);
    assert.equal(fold.funds[0].id, 'fund_demo');
  });

  it('creates a pending deposit on a Fold Reserve fund and completes it without changing the month again', () => {
    api.call('savings.balance.save', { account_id: 'fold_reserve', balance: 800, minimum_balance: 0 });
    api.call('fund.link', { id: 'fund_demo', account_id: 'fold_reserve' });
    const before = monthSummary(api, '2026-12');
    const deposited = api.call('fund.adjust', { id: 'fund_demo', month: '2026-12', amount: 50, kind: 'deposit' });
    assert.equal(deposited.ok, true);
    assert.equal(fund(api, 'fund_demo').saved_amount, 450);
    assert.equal(fund(api, 'fund_demo').pending_amount, 50);
    const afterDeposit = monthSummary(api, '2026-12');
    assert.equal(afterDeposit.left_to_spend, before.left_to_spend - 50);
    assert.equal(afterDeposit.assigned_to_savings, before.assigned_to_savings + 50);

    const completed = api.call('fund.transfer.complete', { fund_id: 'fund_demo', update_balance: false });
    assert.equal(completed.ok, true);
    assert.equal(completed.data.status, 'completed');
    assert.equal(fund(api, 'fund_demo').pending_amount, 0);
    assert.equal(account(api, 'fold_reserve').balance, 800);
    const afterComplete = monthSummary(api, '2026-12');
    assert.equal(afterComplete.left_to_spend, afterDeposit.left_to_spend);
    assert.equal(afterComplete.assigned_to_savings, afterDeposit.assigned_to_savings);
    const moves = api.ss.getSheetByName('FundMoves');
    assert.equal(moves.data[1][7], 'completed');
  });

  it('adds the deposited amount to Fold Reserve when Transferred asks to update the balance', () => {
    api.call('savings.balance.save', { account_id: 'fold_reserve', balance: 800, minimum_balance: 0 });
    api.call('fund.link', { id: 'fund_demo', account_id: 'fold_reserve' });
    api.call('fund.adjust', { id: 'fund_demo', month: '2026-12', amount: 50, kind: 'deposit' });
    const completed = api.call('fund.transfer.complete', { fund_id: 'fund_demo', update_balance: true });
    assert.equal(completed.ok, true);
    assert.equal(completed.data.update_balance, true);
    assert.equal(account(api, 'fold_reserve').balance, 850);
    assert.equal(fund(api, 'fund_demo').pending_amount, 0);
    assert.equal(account(api, 'schwab_family').balance, 10000);
  });

  it('starts the Fold Reserve balance at the deposit when none was set yet', () => {
    api.call('fund.link', { id: 'fund_demo', account_id: 'fold_reserve' });
    api.call('fund.adjust', { id: 'fund_demo', month: '2026-12', amount: 50, kind: 'deposit' });
    assert.equal(account(api, 'fold_reserve').balance_missing, true);
    const completed = api.call('fund.transfer.complete', { fund_id: 'fund_demo', update_balance: true });
    assert.equal(completed.ok, true);
    assert.equal(completed.data.balance_was_missing, true);
    assert.equal(account(api, 'fold_reserve').balance, 50);
  });

  it('rejects Transferred for Plaid-synced funds', () => {
    api.call('fund.adjust', { id: 'fund_trips', month: '2026-12', amount: 250, kind: 'deposit' });
    const res = api.call('fund.transfer.complete', { fund_id: 'fund_trips', update_balance: true });
    assert.equal(res.ok, false);
    assert.match(res.error.message, /Bank-synced funds stay pending/);
    assert.equal(fund(api, 'fund_trips').pending_amount, 250);
  });

  it('keeps spend-from-fund math unchanged after a Fold Reserve transfer is completed', () => {
    api.call('savings.balance.save', { account_id: 'fold_reserve', balance: 800, minimum_balance: 0 });
    api.call('fund.link', { id: 'fund_demo', account_id: 'fold_reserve' });
    api.call('fund.adjust', { id: 'fund_demo', month: '2026-12', amount: 50, kind: 'deposit' });
    api.call('fund.transfer.complete', { fund_id: 'fund_demo', update_balance: true });
    const beforeSpend = monthSummary(api, '2026-12');
    api.call('fund.adjust', { id: 'fund_demo', month: '2026-12', amount: 20, kind: 'spend' });
    assert.equal(fund(api, 'fund_demo').saved_amount, 430);
    const afterSpend = monthSummary(api, '2026-12');
    assert.equal(afterSpend.left_to_spend, beforeSpend.left_to_spend);
    assert.equal(afterSpend.assigned_to_savings, beforeSpend.assigned_to_savings);
    assert.equal(fund(api, 'fund_demo').monthly_target, 100);
  });

  it('offers an unlinked completed Fold Reserve deposit when a matching transfer is categorized', () => {
    api.call('savings.balance.save', { account_id: 'fold_reserve', balance: 800, minimum_balance: 0 });
    api.call('fund.link', { id: 'fund_demo', account_id: 'fold_reserve' });
    const before = monthSummary(api, '2026-12');
    api.call('fund.adjust', { id: 'fund_demo', month: '2026-12', amount: 50, kind: 'deposit' });
    api.call('fund.transfer.complete', { fund_id: 'fund_demo', update_balance: true });
    const afterDeposit = monthSummary(api, '2026-12');
    assert.equal(fund(api, 'fund_demo').saved_amount, 450);
    assert.equal(fund(api, 'fund_demo').pending_amount, 0);
    assert.equal(afterDeposit.left_to_spend, before.left_to_spend - 50);

    api.ss.getSheetByName('Transactions').appendRow([
      'tx_fold_out_50', '2026-12-26', '2026-12', 'Sample Fold Reserve transfer', 50, 'Excluded', 'plaid',
      '2026-12-26|sample fold reserve transfer|-5000|1', true, 'savings_investment',
      '2026-12-26T00:00:00.000Z', '2026-12-26T00:00:00.000Z'
    ]);
    const preview = api.call('tx.update', { tx_id: 'tx_fold_out_50', fund_id: 'fund_demo' });
    assert.equal(preview.ok, true);
    assert.equal(preview.data.needs_match_choice, true);
    assert.equal(preview.data.candidates[0].kind, 'completed');
    assert.equal(fund(api, 'fund_demo').saved_amount, 450);

    const linked = api.call('tx.update', {
      tx_id: 'tx_fold_out_50',
      fund_id: 'fund_demo',
      match_action: 'link',
      match_move_id: preview.data.candidates[0].move_id
    });
    assert.equal(linked.ok, true);
    assert.equal(linked.data.fund_matched, true);
    assert.equal(fund(api, 'fund_demo').saved_amount, 450);
    const afterLink = monthSummary(api, '2026-12');
    assert.equal(afterLink.left_to_spend, afterDeposit.left_to_spend);
    assert.equal(afterLink.assigned_to_savings, afterDeposit.assigned_to_savings);
    assert.equal(afterLink.left_to_assign, afterDeposit.left_to_assign);

    const moves = api.ss.getSheetByName('FundMoves').data.filter((row) => row[2] === 'fund_demo' && Number(row[3]) === 50);
    assert.equal(moves.length, 1);
    assert.equal(moves[0][6], 'tx_fold_out_50');
    assert.equal(moves[0][7], 'completed');
  });

  it('does not offer a completed Fold Reserve deposit after it is already linked', () => {
    api.call('savings.balance.save', { account_id: 'fold_reserve', balance: 800, minimum_balance: 0 });
    api.call('fund.link', { id: 'fund_demo', account_id: 'fold_reserve' });
    api.call('fund.adjust', { id: 'fund_demo', month: '2026-12', amount: 50, kind: 'deposit' });
    api.call('fund.transfer.complete', { fund_id: 'fund_demo', update_balance: false });
    api.ss.getSheetByName('Transactions').appendRow([
      'tx_fold_out_50', '2026-12-26', '2026-12', 'Sample Fold Reserve transfer', 50, 'Excluded', 'plaid',
      '2026-12-26|sample fold reserve transfer|-5000|1', true, 'savings_investment',
      '2026-12-26T00:00:00.000Z', '2026-12-26T00:00:00.000Z'
    ]);
    const preview = api.call('tx.update', { tx_id: 'tx_fold_out_50', fund_id: 'fund_demo' });
    api.call('tx.update', {
      tx_id: 'tx_fold_out_50',
      fund_id: 'fund_demo',
      match_action: 'link',
      match_move_id: preview.data.candidates[0].move_id
    });

    api.ss.getSheetByName('Transactions').appendRow([
      'tx_fold_out_50b', '2026-12-27', '2026-12', 'Sample second Fold Reserve transfer', 50, 'Excluded', 'fold_csv',
      '2026-12-27|sample second fold reserve transfer|-5000|1', true, 'savings_investment',
      '2026-12-27T00:00:00.000Z', '2026-12-27T00:00:00.000Z'
    ]);
    const second = api.call('tx.update', { tx_id: 'tx_fold_out_50b', fund_id: 'fund_demo' });
    const completedCandidates = ((second.data && second.data.candidates) || []).filter((c) => c.kind === 'completed');
    assert.equal(completedCandidates.length, 0);
  });

  it('matches a later Fold CSV transfer to a completed Fold Reserve deposit without double-counting', () => {
    api.call('savings.balance.save', { account_id: 'fold_reserve', balance: 800, minimum_balance: 0 });
    api.call('fund.link', { id: 'fund_demo', account_id: 'fold_reserve' });
    api.call('fund.adjust', { id: 'fund_demo', month: '2026-12', amount: 50, kind: 'deposit' });
    api.call('fund.transfer.complete', { fund_id: 'fund_demo', update_balance: true });
    const afterDeposit = monthSummary(api, '2026-12');
    const imported = api.call('csv.import', { files: ['date,desc,amount\n2026-12-22,Sample fold reserve transfer,-50\n'] });
    assert.equal(imported.ok, true);
    const tx = api.call('budget.get', { month: '2026-12' }).data.transactions.find((t) => t.description === 'Sample fold reserve transfer');
    assert.ok(tx);
    const preview = api.call('tx.update', { tx_id: tx.tx_id, fund_id: 'fund_demo' });
    assert.equal(preview.data.needs_match_choice, true);
    const linked = api.call('tx.update', {
      tx_id: tx.tx_id,
      fund_id: 'fund_demo',
      match_action: 'link',
      match_move_id: preview.data.candidates[0].move_id
    });
    assert.equal(linked.data.fund_matched, true);
    assert.equal(fund(api, 'fund_demo').saved_amount, 450);
    assert.equal(monthSummary(api, '2026-12').left_to_spend, afterDeposit.left_to_spend);
  });
});

describe('removed savings account links degrade as unlinked', () => {
  function seedWithRemovedAccount() {
    const seed = seedWithSavings();
    seed.SinkingFunds[1][8] = 'm1_hysa';
    seed.SavingsBalances.push(['m1_hysa', 'Removed savings', 10000, '2026-12-26T12:00:00.000Z']);
    seed.SavingsAccounts.push(['m1_hysa', 'Removed savings', 3000, '2026-12-26T12:00:00.000Z']);
    seed.FundMoves = [
      ['id', 'month', 'fund_id', 'amount', 'kind', 'created_at', 'tx_id', 'status', 'pair_tx_id', 'account_id'],
      ['fm-removed', '2026-12', 'fund_trips', 250, 'deposit', '2026-12-20T00:00:00.000Z', '', 'pending', '', 'm1_hysa']
    ];
    seed.SinkingFunds[1][3] = 250;
    return seed;
  }

  it('treats leftover removed-account fund links as unlinked without crashing', () => {
    const api = loadBackend({ seed: seedWithRemovedAccount() });
    const data = api.call('budget.get', { month: '2026-12' });
    assert.equal(data.ok, true);
    assert.deepEqual(data.data.savings_accounts.map((a) => a.account_id), ['schwab_family', 'navy_federal', 'fold_reserve']);
    assert.equal(data.data.savings_accounts.some((a) => /m1/i.test(a.account_id) || /m1/i.test(a.name)), false);
    const trips = fund(api, 'fund_trips');
    assert.equal(trips.account_id, '');
    assert.equal(trips.account_name, '');
    assert.equal(trips.saved_amount, 250);
    assert.equal(trips.pending_amount, 250);
    assert.equal(account(api, 'schwab_family').allocated, 0);
    const before = monthSummary(api, '2026-12');
    const deposited = api.call('fund.adjust', { id: 'fund_trips', month: '2026-12', amount: 50, kind: 'deposit' });
    assert.equal(deposited.ok, true);
    assert.equal(fund(api, 'fund_trips').saved_amount, 300);
    assert.equal(fund(api, 'fund_trips').pending_amount, 250);
    assert.equal(monthSummary(api, '2026-12').left_to_spend, before.left_to_spend - 50);
    const returned = api.call('fund.adjust', { id: 'fund_trips', month: '2026-12', amount: 50, kind: 'return' });
    assert.equal(returned.ok, true);
    assert.equal(fund(api, 'fund_trips').pending_amount, 200);
    const rejected = api.call('fund.link', { id: 'fund_demo', account_id: 'm1_hysa' });
    assert.equal(rejected.ok, false);
  });
});
