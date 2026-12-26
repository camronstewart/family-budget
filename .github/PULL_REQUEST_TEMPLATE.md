## Summary

<!-- What changed and why. -->

## Design review (required before implementation)

- [ ] Read DESIGN.md
- [ ] 30-second month read is unchanged or improved
- [ ] Labels and calculations are in plain language
- [ ] Empty, loading, error, and saved states are covered
- [ ] iPhone tap targets, safe areas, and accessibility checked

Design notes:

## Test plan

- [ ] `npm test`
- [ ] `npm run test:e2e`
- [ ] Income / month / category / transaction / exclusion / CSV / sinking fund flows that this PR touches
- [ ] Failure and persistence-after-reload cases
- [ ] iPhone screenshots attached (synthetic data only)

## Regression checks

- [ ] Month switcher
- [ ] Category targets (this month / all future months)
- [ ] Transactions, recategorize, exclude/restore, split, delete
- [ ] CSV import
- [ ] Sinking funds and surplus sweep
- [ ] Existing sign-in and session behavior

## Deploy notes

- [ ] Frontend: GitHub Pages + service worker cache bump
- [ ] Backend: Apps Script update, new version on the existing deployment
- [ ] Post-deployment smoke check listed for the human deployer
- [ ] No live data, secrets, or personal financial details in the diff

## Screenshots

<!-- Attach synthetic iPhone screenshots. -->
