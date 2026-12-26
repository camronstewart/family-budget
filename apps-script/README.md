# Family Budget Apps Script backend

Standalone web app for the Family Budget PWA. This folder is source only. It contains no spreadsheet IDs, emails, tokens, or live amounts.

## Script Properties

Set these on the existing project. Do not commit the values.

- `SPREADSHEET_ID` — private Family Budget spreadsheet
- `OAUTH_CLIENT_ID` — Google Sign-In client ID used by the PWA
- `ALLOWLIST` — comma-separated household emails
- `SESSION_PEPPER` — existing pepper; changing it signs everyone out
- `SESSIONS` — existing session store; leave it in place

## Sheet tabs

Required existing tabs: `Transactions`, `Targets`, `Settings`, `SinkingFunds`.

`Transactions` columns stay:

`tx_id, date, month, description, amount, category, source, dedupe_key, excluded, exclude_reason, created_at, updated_at`

Month values stay literal text such as `2026-12`.

New tab, created automatically on first authenticated request if missing:

`MonthIncome`: `month, income_mode, custom_amount, savings_amount, updated_at`

Daily sync must keep writing `Transactions` only. Custom monthly income lives on `MonthIncome` and is not overwritten when received income changes.

## New actions

- `income.save` `{ month, income_mode: "actual"|"custom", custom_amount? }`
- `savings.save` `{ month, savings_amount }`

`budget.get` now also returns budgeted income, received income, left to assign, savings assignment, and mismatch state.
