# Family Budget (Simple)

An ultra-simple 1-screen iPhone-first Family Budget PWA backed by a private Google Sheet and standalone Google Apps Script API.

## Architecture
- **Static PWA shell** (hosted on GitHub Pages): zero personal data, zero financial numbers, zero secrets.
- **Private Google Sheet**: 3 tabs (`Transactions`, `Targets`, `Settings`). Private merchant categorization and exclusion rules live only in the `Settings` tab.
- **Standalone Apps Script API**: verifies Google Sign-In ID tokens against an owner allowlist and issues salted opaque session tokens stored in Script Properties.

## Features
- Month picker with big **Left to Spend** hero card and progress bar.
- 7 clean editable monthly category buckets (tap a bucket to filter transactions, tap its target to edit for this month or all future months).
- Recent transactions list with 1-tap recategorize and 2-tap delete.
- **Sync Fold CSV**: 1-tap multi-file Fold Checking CSV import (`date,desc,amount`) with deterministic duplicate skipping and automatic exclusion of internal transfers, card payoffs, savings, and inflows.
- **+ Log**: 3-tap manual expense logging.
