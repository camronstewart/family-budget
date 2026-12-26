# Contributing to Family Budget

This repo is the public PWA shell plus the Apps Script backend source. It must stay free of personal financial data, merchant histories, sheet IDs, session tokens, and allowlist emails.

## Quality process

Every user-facing pull request follows this order:

1. **Design review before implementation.** Read [DESIGN.md](DESIGN.md). Note the 30-second month read, labels, and empty/loading/error/saved states in the PR. Do not start UI work until that review is written down.
2. **Implement** the smallest change that meets the design.
3. **Automated tests.** Run `npm test` and `npm run test:e2e`. Add or update tests for calculations, backend behavior, and iPhone flows.
4. **Visual screenshots.** Capture iPhone-size before/after screenshots with synthetic data and inspect them yourself.
5. **Regression checks.** Month switching, category targets, transactions, exclusions, CSV import, sinking funds, sign-in/session errors, and persistence after reload.
6. **Pull request.** Use the PR template. Do not merge until checks pass and the template is complete.
7. **Post-deployment smoke check.** After a human deploys, open the live PWA on iPhone, confirm the new service-worker cache, sign in, switch months, and verify the changed flow with non-destructive reads. Do not paste live amounts into the repo or PR.

## Local commands

```bash
npm install
npx playwright install --with-deps webkit
npm test
npm run test:e2e
```

Unit and backend tests use Node's test runner and synthetic fixtures. Browser tests run at iPhone size in WebKit.

## Data and backend rules

- Tests and screenshots use synthetic data only.
- Do not modify live Google Sheet data from a development agent.
- Daily sync writes the existing Transactions columns. Do not rename or reorder those columns.
- Month values stay literal text such as `2026-12`.
- Frontend deploys from GitHub Pages. Backend deploys by updating the existing Apps Script project and creating a new version of the existing web-app deployment.

## Design standard

Follow [DESIGN.md](DESIGN.md) for labels, tap targets, safe areas, and month balancing.
