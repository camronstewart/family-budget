# Family Budget Apps Script backend

These are the Family Budget API files (`api.gs`, `budget.gs`, `csv.gs`, `income.gs`, `savings.gs`, `categories.gs`, `appsscript.json`). The folder contains no spreadsheet IDs, emails, tokens, or live amounts. Fund budget moves are stored on a `FundMoves` tab created on first use.

## Script Properties

Keep the existing values. Do not commit them.

- `SPREADSHEET_ID`
- `OAUTH_CLIENT_ID`
- `ALLOWLIST`
- `SESSION_PEPPER` — changing it signs everyone out
- `SESSIONS` — leave the current session store in place

## Deploy by updating files in place

Apps Script shares one global scope. Duplicate copies of the same file will collide on names such as `doPost` and `handleBudgetGet_`.

1. Open the existing Family Budget API project.
2. Update the existing files in place: `api.gs`, `budget.gs`, `income.gs`, and `savings.gs`. Leave `csv.gs`, `categories.gs`, and `appsscript.json` unchanged.
3. Add `savings.gs` and `categories.gs` if those files are not already in the project. Do not delete files.
4. Leave Script Properties unchanged. `setup()` does not need to run.
5. Keep any existing daily-sync trigger. It may write `Transactions` and `SavingsBalances`. Month values stay literal text such as `2026-12`. Existing date or serial month cells are read as the stored calendar day.
6. Deploy a **new version of the existing web app** so the current `/exec` URL stays the same.

`MonthIncome`, `FundMoves`, `SavingsAccounts`, `SavingsBalances`, and `FundTxLinks` are created on first use if a tab is missing. Do not rename or reorder `Transactions` columns:

`tx_id, date, month, description, amount, category, source, dedupe_key, excluded, exclude_reason, created_at, updated_at`

## Daily sync: savings balances

The Apps Script app has no bank connection. A daily external Plaid sync writes balances directly to the private Google Sheet.

Create or let the app create a tab named `SavingsBalances` with this header row:

| account_id | account_name | balance | last_updated |
| --- | --- | --- | --- |
| `schwab_family` | Schwab Family Saving |  |  |
| `navy_federal` | Navy Federal savings |  |  |

Fold Reserve (`fold_reserve`) is a manual account. The household edits its balance in the app. Daily sync must not write or delete a `fold_reserve` row.

Rules for the daily sync:

- Write only these two savings accounts. Do not write `fold_reserve`.
- `balance` is the actual current balance in dollars. If the sync cannot fetch an account, leave `balance` blank. Do not write `0` unless the bank reports zero.
- `last_updated` is an ISO-8601 timestamp of the successful fetch, stored as text.
- Update the matching `account_id` row. Do not append a second row for the same account.
- Do not write `SavingsAccounts`, `SinkingFunds`, `FundMoves`, or `FundTxLinks`. Those tabs belong to the app.
- The app never invents a missing balance. The iPhone screen shows that the balance is unavailable until a real value is present.

## Daily sync: transactions and transfers

- Insert new transactions only. Match existing rows by `dedupe_key`.
- Amounts stay positive. Direction lives only in `dedupe_key`: outflow cents are negative, inflow cents are positive, for example `2026-12-20|sample transfer to savings|-25000|1`.
- New internal transfers and savings moves stay `excluded=true` with `exclude_reason` `internal_transfer` or `savings_investment`.
- Credit card payments stay excluded with `card_payoff`.
- Never overwrite `category`, `excluded`, `exclude_reason`, or `updated_at` on a row the household already categorized. The app also stores fund categorizations on `FundTxLinks` and restores them if a later sync rewrites the transaction row. Manual category edits are stored on `TxCategoryEdits`.
- Fold Checking and Fold Card CSVs are still imported by the app. The same categorization flow works for synced and imported rows.
- Use these spending category names exactly: `Groceries`, `Dining`, `Gas & Auto`, `Bills & Home`, `Shopping & Family`, `Fun & Trips`, `Giving & Misc`, `Medical`, `Utilities`, `Insurance`, `Debt`, `Subscriptions`, `Clothing`, `Gifts & Holidays`.
- Clear new-category matches on new outflows should be written directly to the new category. Vehicle gas stays `Gas & Auto`. Do not treat a gas utility bill as vehicle gas.

## Daily sync: refunds

A genuine purchase refund is money coming back from a merchant. It is not income, cashback, a card payment, an internal transfer, a savings move, or a loan deposit.

Write a counted refund as:

- `amount`: positive dollars
- `dedupe_key`: inflow with **positive** cents, for example `2026-12-18|sample shoe store refund|2000|1`
- `category`: the spending category of the original purchase, such as `Clothing`
- `excluded`: `false`
- `exclude_reason`: `refund`
- `month`: literal text `YYYY-MM`

If the refund is real but the category is unclear, keep it excluded and set `exclude_reason` to `needs review: card refund/credit (positive-only sheet; not subtracted from spending)` so the household can mark it as a refund in the app.

Do **not** infer a refund from the word `RETURN` alone. Tax refunds and other bank credits labeled `RETURN` stay income or excluded credits unless they are genuine purchase refunds.

Existing excluded refunds already stored with that needs-review reason stay excluded until someone marks them as a refund and chooses a category.

## New actions

- `income.save` `{ month, income_mode: "actual"|"custom", custom_amount? }`
- `savings.save` `{ month, savings_amount }`
- `plan.save` `{ month, allocations: [{ category, target_amount }], savings_amount? }` — writes this month only
- `fund.adjust` `{ id, month, amount, kind: "deposit"|"spend"|"return" }`
- `fund.save` and `fund.delete` also require `month` (`YYYY-MM` text)
- `fund.save` may include `already_in_savings: true` when creating a fund whose opening balance is already in savings. That opening balance does not reduce the month and does not create a pending transfer.
- `fund.save` / `fund.link` may include `account_id`: `schwab_family`, `navy_federal`, or `fold_reserve`. A leftover unknown `account_id` on a sinking fund is treated as unlinked.
- `tx.split` keeps a refund as refunds on both split parts, so a split refund still reduces spending.
- Returning or reversing a pending linked deposit reduces or cancels the matching pending transfer.
- `surplus.sweep` into a linked sinking fund creates the same pending transfer as a regular linked deposit.
- `fund.delete` returns only the selected month's fund deposits to that month. Earlier saved balances are not added to the current month.
- `savings.account.save` `{ account_id, minimum_balance }`
- `savings.balance.save` `{ account_id, balance, minimum_balance? }` — Fold Reserve only. Writes `SavingsBalances` with a fresh ISO `last_updated`. Rejects Plaid-synced accounts.
- `fund.transfer.complete` `{ fund_id, move_id?, update_balance? }` — marks pending Fold Reserve deposits `completed`. `update_balance: true` adds the completed amount to the Fold Reserve balance, or starts the balance at that amount if none is set. Rejects bank-synced funds.
- `savings.allocate` `{ account_id, minimum_balance?, allocations: [{ fund_id, amount }] }` — assigns money already in savings and does not change the month
- `moves.preview` `{ month, tx_ids?, move_targets? }`
- `moves.apply` `{ month, tx_ids, move_targets, request_id }` — recategorize selected transactions for that month; optional target move stays in that month. If an Apply is interrupted, `budget.get` returns `pending_move` for that month. Finish it with `moves.apply` `{ month, finish_pending: true }`. A different new selection is rejected until that unfinished move is finished. Later household target or category edits stay unchanged.
- `tx.refund` `{ tx_id, category, mark_refund: true }` — count an excluded credit as a refund
- `tx.update` can also edit `amount`, `date`, `description`, and `type` (`income` or `expense`). `{ tx_id, fund_id }` categorizes a transaction as a transfer to that sinking fund. Send `fund_id: ""` to undo. If the amount may already be counted, the response asks the user to send `match_action: "link"` or `"separate"`. Match candidates include a pending linked deposit and an unlinked completed Fold Reserve deposit (`status: completed`, no `tx_id`). Linking attaches the transaction to that existing `FundMoves` row and does not deduct the month or raise the fund again.

Available to spend = budgeted income − savings − spent. Savings includes extra savings plus this month's sinking-fund deposits, sweeps, saved-amount changes, and categorized transfers. Assigning money already in savings does not change Available to spend. A linked monthly deposit stays pending until the household categorizes the bank transfer and confirms it is the same money, or until they tap Transferred on a Fold Reserve fund. Completing a Fold Reserve transfer does not change the month again. If the checking transfer arrives later, categorize it and link it to that completed deposit so the month is not deducted twice.
