# Family Budget Apps Script backend

These are the original Family Budget API files (`api.gs`, `budget.gs`, `csv.gs`, `appsscript.json`) plus `income.gs` for per-month income. The folder contains no spreadsheet IDs, emails, tokens, or live amounts. Fund budget moves are stored on a `FundMoves` tab created on first use.

## Script Properties

Keep the existing values. Do not commit them.

- `SPREADSHEET_ID`
- `OAUTH_CLIENT_ID`
- `ALLOWLIST`
- `SESSION_PEPPER` — changing it signs everyone out
- `SESSIONS` — leave the current session store in place

## Deploy without duplicate functions

Apps Script shares one global scope. If old files and these files are both in the project, functions such as `doPost`, `handleBudgetGet_`, and `handleCsvImport_` will collide.

1. Open the existing Family Budget API project.
2. **Delete every current script file** in that project (`api`, `budget`, `csv`, and any others). Do not add these files next to the old ones.
3. Create files with the same names as this folder and paste the contents: `api.gs`, `budget.gs`, `csv.gs`, `income.gs`, `appsscript.json`. Confirm `FundMoves` can be created on the first deposit, sweep, fund save, return, or delete.
4. Leave Script Properties unchanged.
5. Keep any existing daily-sync trigger. Confirm it still writes only the `Transactions` tab. Month values stay literal text such as `2026-12`. Existing date or serial month cells are read as the stored calendar day.
6. Deploy a **new version of the existing web app** so the current `/exec` URL stays the same.

`MonthIncome` is created on the first income or savings save if the tab is missing. Do not rename or reorder `Transactions` columns:

`tx_id, date, month, description, amount, category, source, dedupe_key, excluded, exclude_reason, created_at, updated_at`

## New actions

- `income.save` `{ month, income_mode: "actual"|"custom", custom_amount? }`
- `savings.save` `{ month, savings_amount }`
- `plan.save` `{ month, allocations: [{ category, target_amount }], savings_amount? }` — writes this month only

- `fund.adjust` `{ id, month, amount, kind: "deposit"|"spend"|"return" }`
- `fund.save` and `fund.delete` also require `month` (`YYYY-MM` text)

Available to spend = budgeted income − savings − spent. Savings includes extra savings plus this month's sinking-fund deposits, sweeps, and saved-amount changes. Spending from a fund does not change the month budget.
