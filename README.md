# Family Budget (Simple)

An ultra-simple 1-screen iPhone-first Family Budget PWA backed by a private Google Sheet and standalone Google Apps Script API.

## Architecture
- **Static PWA shell** (hosted on GitHub Pages): zero personal data, zero financial numbers, zero secrets.
- **Private Google Sheet**: tabs (`Transactions`, `Targets`, `Settings`, `SinkingFunds`, `MonthIncome`). Private merchant categorization and exclusion rules live only in the `Settings` tab.
- **Standalone Apps Script API** (`apps-script/`): verifies Google Sign-In ID tokens against an owner allowlist and issues salted opaque session tokens stored in Script Properties.
- **Quality process**: [DESIGN.md](DESIGN.md), [CONTRIBUTING.md](CONTRIBUTING.md), automated unit/backend/iPhone WebKit tests.

## Deploy

Do not deploy from an agent PR. A human deployer should:

1. In the existing Apps Script project, delete every current script file, then paste `api.gs`, `budget.gs`, `csv.gs`, `income.gs`, and `appsscript.json` from `apps-script/`. Do not leave the old files in place; Apps Script shares one global scope and duplicate function names will collide.
2. Keep Script Properties unchanged. Confirm `MonthIncome` exists or will be created on first save. Do not change `Transactions` columns. Keep any daily-sync trigger writing only `Transactions`.
3. Create a new version of the existing web-app deployment so the `/exec` URL stays the same.
4. Merge the frontend only after the backend is live, then confirm GitHub Pages and service worker cache `family-budget-shell-v7`.
5. Smoke-check on iPhone: sign in, switch months, confirm Available to spend rises after income is restored or imported, set a custom amount, and balance the month.

## Features
- Month picker with big **Available to spend** hero card and progress bar.
- Adjustable monthly income: each month budgets received income by default, or a custom amount that sync will not overwrite. Available to spend is income minus savings minus spending. **Balance month** edits every category and savings amount for that month only.
- 7 clean editable monthly category buckets (tap a bucket to filter transactions, tap its target to edit for this month or all future months).
- Recent transactions list with 1-tap recategorize and 2-tap delete.
- **Month pace**: day-of-month tick on the hero progress bar plus an ahead/over-pace label.
- **Sinking Funds**: compact fund list with progress, + Deposit / − Spend or return, add/edit/delete. Deposits, sweeps, and saved-amount increases come from the selected month's Available to spend and count as that month's savings. Spending uses money already in the fund. Return puts money back into the selected month.
- **Remember this merchant**: save a merchant keyword → category rule from the recategorize sheet.
- **Sync CSV**: 1-tap multi-file import that auto-detects Fold Checking (`date,desc,amount`), Capital One, and Fold Card CSVs with deterministic duplicate skipping and automatic exclusion of internal transfers, card payoffs, savings, and inflows.
- **+ Log**: 3-tap manual expense logging.
