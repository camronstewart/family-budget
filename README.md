# Family Budget (Simple)

An ultra-simple iPhone-first Family Budget PWA backed by a private Google Sheet and standalone Google Apps Script API. Budget, Activity, and Funds are one tap apart.

## Architecture
- **Static PWA shell** (hosted on GitHub Pages): zero personal data, zero financial numbers, zero secrets.
- **Private Google Sheet**: tabs (`Transactions`, `Targets`, `Settings`, `SinkingFunds`, `MonthIncome`, `FundMoves`). Savings linking also uses `SavingsBalances` (daily Plaid sync writes the two bank-synced balances; Fold Reserve is edited in the app), `SavingsAccounts` (minimums), and `FundTxLinks` (user fund categorizations). Private merchant categorization and exclusion rules live only in the `Settings` tab.
- **Standalone Apps Script API** (`apps-script/`): verifies Google Sign-In ID tokens against an owner allowlist and issues salted opaque session tokens stored in Script Properties.
- **Quality process**: [DESIGN.md](DESIGN.md), [CONTRIBUTING.md](CONTRIBUTING.md), automated unit/backend/iPhone WebKit tests.

## Deploy

Do not deploy from an agent PR. A human deployer should:

1. In the existing Apps Script project, update `api.gs`, `budget.gs`, `income.gs`, and `savings.gs` in place. Leave `csv.gs`, `categories.gs`, and `appsscript.json` unchanged. Do not delete files. Do not leave two copies of the same file; Apps Script shares one global scope and duplicate function names will collide.
2. Keep Script Properties unchanged. `setup()` does not need to run. Confirm `MonthIncome` exists or will be created on first save. Do not change `Transactions` columns. Keep any daily-sync trigger writing `Transactions` and `SavingsBalances` as documented in `apps-script/README.md`.
3. Create a new version of the existing web-app deployment so the `/exec` URL stays the same.
4. Confirm GitHub Pages and service worker cache `family-budget-shell-v19`.
5. Smoke-check on iPhone: open the installed PWA and confirm the last month appears immediately, then refreshes. Sign in if needed, switch months, save a category target, log an expense, and confirm the Saved toast. Confirm Available to spend, Left to assign, and sinking-fund rules still match the previous math. Confirm a missing synced balance is shown as unavailable rather than $0.

## Features
- Month picker with **Planned / Spent / Remaining** totals, a four-way toggle, and category progress colored by spent ÷ planned.
- Adjustable monthly income: each month budgets received income by default, or a custom amount that sync will not overwrite. Available to spend is income minus savings minus spending. **Balance month** edits every category and savings amount for that month only.
- 14 clean editable monthly category buckets, including Medical, Utilities, Insurance, Debt, Subscriptions, Clothing, and Gifts & Holidays (tap a bucket to filter transactions, tap its target to edit for this month or all future months). Review moves can recategorize existing spending into the new categories after you confirm.
- Bottom tabs for **Budget**, **Activity**, and **Funds**. Budget keeps the month summary, Available to spend, Left to assign, and categories. Activity holds recent transactions. Funds holds sinking funds and Savings accounts.
- Recent transactions list with 1-tap recategorize and 2-tap delete.
- **Month pace**: day-of-month tick on the hero progress bar plus an ahead/over-pace label.
- **Sinking Funds**: compact fund list with progress, + Deposit / − Spend or return, add/edit/delete. Deposits, sweeps, and saved-amount increases come from the selected month's Available to spend and count as that month's savings. Spending uses money already in the fund. Return puts money back into the selected month. A fund can be linked to Schwab Family Saving, Navy Federal savings, or Fold Reserve. Savings accounts shows each account's balance, minimum kept aside, allocations, and unassigned money. Fold Reserve is manual: the household edits its balance, and a pending Fold deposit is cleared with Transferred. Assigning money already in savings does not change the month. Linked deposits to bank-synced accounts stay pending until the bank transfer appears.
- **Remember this merchant**: save a merchant keyword → category rule from the recategorize sheet.
- **Sync CSV**: 1-tap multi-file import that auto-detects Fold Checking (`date,desc,amount`), Capital One, and Fold Card CSVs with deterministic duplicate skipping and automatic exclusion of internal transfers, card payoffs, savings, and inflows.
- **+ Log**: 3-tap manual expense logging.
