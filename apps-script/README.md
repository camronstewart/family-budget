# Family Budget Apps Script backend

These are the Family Budget API files (`api.gs`, `budget.gs`, `csv.gs`, `income.gs`, `savings.gs`, `appsscript.json`). The folder contains no spreadsheet IDs, emails, tokens, or live amounts. Fund budget moves are stored on a `FundMoves` tab created on first use.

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
2. Update the existing files in place: `api.gs`, `budget.gs`, `csv.gs`, `income.gs`, and `appsscript.json`.
3. Add `savings.gs` if that file is not already in the project. Do not delete files.
4. Leave Script Properties unchanged.
5. Keep any existing daily-sync trigger. It may write `Transactions` and `SavingsBalances`. Month values stay literal text such as `2026-12`. Existing date or serial month cells are read as the stored calendar day.
6. Deploy a **new version of the existing web app** so the current `/exec` URL stays the same.

`MonthIncome`, `FundMoves`, `SavingsAccounts`, `SavingsBalances`, and `FundTxLinks` are created on first use if a tab is missing. Do not rename or reorder `Transactions` columns:

`tx_id, date, month, description, amount, category, source, dedupe_key, excluded, exclude_reason, created_at, updated_at`

## Daily sync: savings balances

The Apps Script app has no bank connection. A daily external Plaid sync writes balances directly to the private Google Sheet.

Create or let the app create a tab named `SavingsBalances` with this header row:

| account_id | account_name | balance | last_updated |
| --- | --- | --- | --- |
| `m1_hysa` | M1 High-Yield Savings |  |  |
| `schwab_family` | Schwab Family Saving |  |  |
| `navy_federal` | Navy Federal savings |  |  |

Rules for the daily sync:

- Write only these three savings accounts. Do not write any other M1 account.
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
- Never overwrite `category`, `excluded`, `exclude_reason`, or `updated_at` on a row the household already categorized. The app also stores fund categorizations on `FundTxLinks` and restores them if a later sync rewrites the transaction row.
- Fold Checking and Fold Card CSVs are still imported by the app. The same categorization flow works for synced and imported rows.

## New actions

- `income.save` `{ month, income_mode: "actual"|"custom", custom_amount? }`
- `savings.save` `{ month, savings_amount }`
- `plan.save` `{ month, allocations: [{ category, target_amount }], savings_amount? }` — writes this month only
- `fund.adjust` `{ id, month, amount, kind: "deposit"|"spend"|"return" }`
- `fund.save` and `fund.delete` also require `month` (`YYYY-MM` text)
- `fund.save` / `fund.link` may include `account_id`: `m1_hysa`, `schwab_family`, or `navy_federal`
- `savings.account.save` `{ account_id, minimum_balance }`
- `savings.allocate` `{ account_id, minimum_balance?, allocations: [{ fund_id, amount }] }` — assigns money already in savings and does not change the month
- `tx.update` `{ tx_id, fund_id }` categorizes a transaction as a transfer to that sinking fund. Send `fund_id: ""` to undo. If the amount may already be counted, the response asks the user to send `match_action: "link"` or `"separate"`.

Available to spend = budgeted income − savings − spent. Savings includes extra savings plus this month's sinking-fund deposits, sweeps, saved-amount changes, and categorized transfers. Assigning money already in savings does not change Available to spend. A linked monthly deposit stays pending until the household categorizes the bank transfer and confirms it is the same money.
