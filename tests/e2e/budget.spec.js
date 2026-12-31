const { test, expect } = require('@playwright/test');

async function reset(request) {
  await request.post('/test/reset');
}

async function openApp(page) {
  await page.addInitScript(() => {
    localStorage.setItem('fb_session_v1', 'test-session');
  });
  await page.goto('/');
  await expect(page.locator('#app-view')).toBeVisible();
  await expect(page.locator('#sum-planned')).not.toHaveText('$0.00');
}

async function openTab(page, name) {
  await page.click('#tab-' + name);
  await expect(page.locator('#tab-' + name)).toHaveAttribute('aria-current', 'page');
}

async function expandIncome(page) {
  await openTab(page, 'budget');
  if (await page.locator('#btn-income-toggle').getAttribute('aria-expanded') !== 'true') {
    await page.click('#btn-income-toggle');
  }
  await expect(page.locator('#income-plan')).toBeVisible();
}

test.beforeEach(async ({ request }) => {
  await reset(request);
});

test('shows one summary where available to spend follows income', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('#month-label')).toHaveText('Dec 2026');
  await expect(page.locator('#hero-caption')).toHaveText('December spending');
  await expect(page.locator('#sum-planned')).toHaveText('$2,900.00');
  await expect(page.locator('#sum-spent')).toHaveText('$110.52');
  await expect(page.locator('#sum-remaining')).toHaveText('$2,789.48');
  await expect(page.locator('#income-plan')).toBeHidden();
  await expandIncome(page);
  await expect(page.locator('#hero-amount')).toHaveText('$4,089.48');
  await expect(page.locator('#hero-spent-line')).toContainText('Income $4,200');
  await expect(page.locator('#plan-budgeted')).toHaveText('$4,200');
  await expect(page.locator('#plan-received-line')).toHaveText('Received $4,200');
  await expect(page.locator('#btn-balance-month')).toBeVisible();
});

test('month switch shows a different received income and available amount', async ({ page }) => {
  await openApp(page);
  await page.click('#btn-prev-month');
  await expect(page.locator('#month-label')).toHaveText('Nov 2026');
  await expect(page.locator('#plan-received-line')).toHaveText('Received $3,100');
  await expandIncome(page);
  await expect(page.locator('#hero-amount')).toHaveText('$3,046');
});

test('custom income changes available to spend and survives reload', async ({ page }) => {
  await openApp(page);
  await expandIncome(page);
  await page.click('#btn-edit-income');
  await page.click('#sheet-income [data-income-mode="custom"]');
  await page.fill('#income-custom-amount', '4500');
  await page.click('#btn-save-income');
  await expect(page.locator('#plan-budgeted')).toHaveText('$4,500');
  await expect(page.locator('#hero-amount')).toHaveText('$4,389.48');
  await expect(page.locator('#income-mismatch')).toContainText('Received income is $4,200');
  await page.click('#btn-income-toggle');
  await expect(page.locator('#income-plan')).toBeHidden();
  await expect(page.locator('#income-mismatch-compact')).toBeVisible();
  await expect(page.locator('#income-mismatch-compact')).toHaveText('Received income differs from budgeted income');
  await expandIncome(page);

  await page.click('#btn-prev-month');
  await expect(page.locator('#plan-budgeted')).toHaveText('$3,100');
  await page.click('#btn-next-month');
  await expect(page.locator('#plan-budgeted')).toHaveText('$4,500');

  await page.reload();
  await expandIncome(page);
  await expect(page.locator('#plan-budgeted')).toHaveText('$4,500');
  await page.click('#btn-use-actual-income');
  await expect(page.locator('#plan-mode')).toHaveText('Using received income');
  await expect(page.locator('#hero-amount')).toHaveText('$4,089.48');
});

test('restoring excluded income raises available to spend', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('#btn-review-excluded')).toBeHidden();
  await page.click('#btn-view-excluded');
  await openTab(page, 'activity');
  await page.locator('#tx-list .tx-row', { hasText: 'Sample excluded bonus' }).click();
  await expect(page.locator('#sheet-tx-sub')).toContainText('Excluded by you');
  await page.click('#btn-toggle-exclude');
  await expect(page.locator('#plan-received-line')).toHaveText('Received $5,000');
  await expandIncome(page);
  await expect(page.locator('#hero-amount')).toHaveText('$4,889.48');
});

test('balance month can over-assign and then balance', async ({ page }) => {
  await openApp(page);
  await expandIncome(page);
  await page.click('#btn-balance-month');
  await page.fill('#balance-savings', '2000');
  await expect(page.locator('#balance-status')).toContainText('over-assigned');
  await page.click('#btn-save-balance');
  await expect(page.locator('#assign-label')).toHaveText('Over-assigned');
  await expect(page.locator('#hero-amount')).toHaveText('$2,089.48');

  await page.click('#btn-edit-income');
  await page.click('#sheet-income [data-income-mode="custom"]');
  await page.fill('#income-custom-amount', '4900');
  await page.click('#btn-save-income');
  await expect(page.locator('#assign-label')).toHaveText('Month balanced');
});

test('category target can be changed for this month only', async ({ page }) => {
  await openApp(page);
  await page.locator('.bucket-target-btn').first().click();
  await expect(page.locator('#sheet-target')).toBeVisible();
  await page.click('#sheet-target [data-scope="month"]');
  await page.fill('#target-amount', '450');
  await page.click('#btn-save-target');
  await expect(page.locator('.bucket-target-btn').first()).toHaveText('$450.00');
  await expect(page.locator('.bucket-row').first()).toContainText('$363.58');
  await page.click('#btn-prev-month');
  await expect(page.locator('.bucket-target-btn').first()).toHaveText('$600.00');
  await page.click('#btn-next-month');
  await page.reload();
  await expect(page.locator('.bucket-target-btn').first()).toHaveText('$450.00');
});

test('all future months target survives reload', async ({ page }) => {
  await openApp(page);
  await page.locator('.bucket-target-btn').first().click();
  await page.click('#sheet-target [data-scope="default"]');
  await page.fill('#target-amount', '700');
  await page.click('#btn-save-target');
  await expect(page.locator('.bucket-target-btn').first()).toHaveText('$700.00');
  await page.reload();
  await expect(page.locator('.bucket-target-btn').first()).toHaveText('$700.00');
  await page.click('#btn-prev-month');
  await expect(page.locator('.bucket-target-btn').first()).toHaveText('$700.00');
});

test('balance month category amounts survive reload', async ({ page }) => {
  await openApp(page);
  await expandIncome(page);
  await page.click('#btn-balance-month');
  await page.locator('#balance-rows input[data-category="Groceries"]').fill('450');
  await page.click('#btn-save-balance');
  await expect(page.locator('.bucket-target-btn').first()).toHaveText('$450.00');
  await page.reload();
  await expect(page.locator('.bucket-target-btn').first()).toHaveText('$450.00');
  await page.click('#btn-prev-month');
  await expect(page.locator('.bucket-target-btn').first()).toHaveText('$600.00');
});

test('log, recategorize, and exclude a transaction', async ({ page }) => {
  await openApp(page);
  await page.click('#btn-open-log');
  await page.fill('#log-amount', '12.50');
  await page.fill('#log-note', 'Sample snack');
  await page.click('#btn-save-log');
  await openTab(page, 'activity');
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample snack' })).toBeVisible();

  await page.locator('#tx-list .tx-row', { hasText: 'Sample snack' }).click();
  await page.locator('#tx-category-pills .cat-pill', { hasText: 'Dining' }).click();
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample snack' })).toContainText('Dining');

  await openTab(page, 'activity');
  await page.locator('#tx-list .tx-row', { hasText: 'Sample snack' }).click();
  await page.click('#btn-toggle-exclude');
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample snack' })).toContainText('Excluded by you');
});

test('csv import adds synthetic rows and raises available to spend', async ({ page }) => {
  await openApp(page);
  const csv = 'date,desc,amount\n2026-12-22,Sample paycheck,500\n2026-12-22,Sample market,-18.25\n';
  await page.setInputFiles('#csv-file-input', {
    name: 'sample-checking.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv)
  });
  await openTab(page, 'activity');
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample market' })).toBeVisible();
  await expect(page.locator('#plan-received-line')).toHaveText('Received $4,700');
  await expect(page.locator('#hero-amount')).toHaveText('$4,571.23');
});

test('sinking fund deposit updates saved amount', async ({ page }) => {
  await openApp(page);
  await openTab(page, 'funds');
  await page.getByRole('button', { name: 'Deposit to Car repair' }).click();
  await expect(page.locator('#fund-adjust-source')).toContainText('This money comes from Dec 2026');
  await page.fill('#fund-adjust-amount', '50');
  await expect(page.locator('#fund-adjust-preview')).toContainText('Available now $4,089.48');
  await expect(page.locator('#fund-adjust-preview')).toContainText('After this deposit $4,039.48');
  await page.click('#btn-save-fund-adjust');
  await expect(page.locator('#funds-summary')).toContainText('$450');
  await expect(page.locator('#hero-amount')).toHaveText('$4,039.48');
  await expect(page.locator('#hero-spent-line')).toContainText('Savings $50');
  await expect(page.locator('#assign-amount')).toHaveText('$1,250');
});

test('sinking fund deposit cannot exceed available to spend', async ({ page }) => {
  await openApp(page);
  await openTab(page, 'funds');
  await page.getByRole('button', { name: 'Deposit to Car repair' }).click();
  await page.fill('#fund-adjust-amount', '5000');
  await page.click('#btn-save-fund-adjust');
  await expect(page.locator('#fund-adjust-error')).toContainText('Dec 2026 has $4,089.48 available to spend');
  await expect(page.locator('#sheet-fund-adjust')).toBeVisible();
  await expect(page.locator('#hero-amount')).toHaveText('$4,089.48');
});

test('spend leaves the month budget alone and return restores a deposit', async ({ page }) => {
  await openApp(page);
  await openTab(page, 'funds');
  await page.getByRole('button', { name: 'Deposit to Car repair' }).click();
  await page.fill('#fund-adjust-amount', '50');
  await page.click('#btn-save-fund-adjust');
  await expect(page.locator('#hero-amount')).toHaveText('$4,039.48');

  await openTab(page, 'funds');
  await page.getByRole('button', { name: 'Spend or return from Car repair' }).click();
  await expect(page.locator('#sheet-fund-adjust-title')).toHaveText('Spend from Car repair');
  await page.fill('#fund-adjust-amount', '20');
  await page.click('#btn-save-fund-adjust');
  await expect(page.locator('#funds-summary')).toContainText('$430');
  await expect(page.locator('#hero-amount')).toHaveText('$4,039.48');

  await openTab(page, 'funds');
  await page.getByRole('button', { name: 'Spend or return from Car repair' }).click();
  await page.click('#fund-adjust-modes [data-fund-mode="return"]');
  await expect(page.locator('#fund-adjust-source')).toContainText('back into Dec 2026');
  await page.fill('#fund-adjust-amount', '30');
  await page.click('#btn-save-fund-adjust');
  await expect(page.locator('#funds-summary')).toContainText('$400');
  await expect(page.locator('#hero-amount')).toHaveText('$4,069.48');
  await expect(page.locator('#hero-spent-line')).toContainText('Savings $20');
});

test('fund deposit stays in December after switching months and reloading', async ({ page }) => {
  await openApp(page);
  await openTab(page, 'funds');
  await page.getByRole('button', { name: 'Deposit to Car repair' }).click();
  await page.fill('#fund-adjust-amount', '50');
  await page.click('#btn-save-fund-adjust');
  await expect(page.locator('#hero-amount')).toHaveText('$4,039.48');

  await page.click('#btn-prev-month');
  await expect(page.locator('#month-label')).toHaveText('Nov 2026');
  await expect(page.locator('#hero-amount')).toHaveText('$3,046');
  await expect(page.locator('#funds-summary')).toContainText('$450');

  await page.click('#btn-next-month');
  await page.reload();
  await expect(page.locator('#hero-amount')).toHaveText('$4,039.48');
  await expect(page.locator('#funds-summary')).toContainText('$450');
});

test('surplus sweep uses available to spend and deducts it', async ({ page }) => {
  await openApp(page);
  await openTab(page, 'funds');
  await expect(page.locator('#btn-open-sweep')).toContainText('Sweep $4,089.48 to Sinking Funds');
  await page.click('#btn-open-sweep');
  await expect(page.locator('#sheet-sweep-sub')).toContainText('This money comes from Dec 2026');
  await page.fill('#sweep-amount', '100');
  await page.click('#btn-sweep-submit');
  await expect(page.locator('#hero-amount')).toHaveText('$3,989.48');
  await expect(page.locator('#hero-spent-line')).toContainText('Savings $100');
  await expect(page.locator('#funds-summary')).toContainText('$500');
});

test('balance month keeps sinking fund deposits in savings', async ({ page }) => {
  await openApp(page);
  await openTab(page, 'funds');
  await page.getByRole('button', { name: 'Deposit to Car repair' }).click();
  await page.fill('#fund-adjust-amount', '50');
  await page.click('#btn-save-fund-adjust');
  await expandIncome(page);
  await page.click('#btn-balance-month');
  await expect(page.locator('#balance-fund-note')).toContainText('Sinking funds this month: $50.00');
  await expect(page.locator('#balance-savings')).toHaveValue('0');
  await page.click('#btn-save-balance');
  await expect(page.locator('#hero-spent-line')).toContainText('Savings $50');
  await expect(page.locator('#hero-amount')).toHaveText('$4,039.48');
});

test('savings overview shows balance, minimum, allocations, and unassigned', async ({ page, request }) => {
  await request.post('/test/seed-savings');
  await openApp(page);
  await openTab(page, 'funds');
  await page.click('#btn-open-savings');
  await expect(page.locator('#savings-view')).toBeVisible();
  await expect(page.locator('#savings-view')).toContainText('Schwab Family Saving');
  await expect(page.locator('#savings-view')).not.toContainText('M1');
  await expect(page.locator('#savings-view')).toContainText('$10,000');
  await expect(page.locator('#savings-view')).toContainText('Available for sinking funds');
  await expect(page.locator('#savings-view')).toContainText('$7,000');
  await expect(page.locator('#savings-view')).toContainText('Family Trips');
  await expect(page.locator('#savings-view')).toContainText('Unassigned');
  await expect(page.locator('#savings-view')).toContainText('$1,000');
  await expect(page.locator('#savings-view')).toContainText('doesn\'t change this month\'s left to spend');
});

test('adjusting allocations recalculates and does not change available to spend', async ({ page, request }) => {
  await request.post('/test/seed-savings');
  await openApp(page);
  const before = await page.locator('#hero-amount').textContent();
  await openTab(page, 'funds');
  await page.click('#btn-open-savings');
  await page.getByRole('button', { name: 'Adjust' }).first().click();
  await expect(page.locator('#savings-setup-view')).toBeVisible();
  await page.locator('#setup-fund-rows input[data-fund-id="fund_car"]').fill('2500');
  await expect(page.locator('#setup-alloc-bar')).toContainText('$500');
  await page.click('#btn-save-allocations');
  await expect(page.locator('#savings-view')).toContainText('$2,500');
  await page.click('#btn-savings-back');
  await expect(page.locator('#hero-amount')).toHaveText(before);
});

test('linked deposit shows pending transfer and lowers left to spend', async ({ page, request }) => {
  await request.post('/test/seed-savings');
  await openApp(page);
  await openTab(page, 'funds');
  await page.getByRole('button', { name: 'Deposit to Family Trips' }).click();
  await expect(page.locator('#fund-adjust-account')).toContainText('Goes to Schwab Family Saving');
  await page.fill('#fund-adjust-amount', '250');
  await expect(page.locator('#fund-adjust-summary')).toContainText('Pending transfer');
  await page.click('#btn-save-fund-adjust');
  await expect(page.locator('#funds-list')).toContainText('Family Trips');
  await expect(page.locator('#funds-list')).toContainText('$250.00 pending');
  await expect(page.locator('#hero-amount')).not.toHaveText('$4,089.48');
});

test('excluded transfer can be categorized to a sinking fund and undone', async ({ page, request }) => {
  await request.post('/test/seed-savings');
  await openApp(page);
  await page.click('#btn-view-excluded');
  await openTab(page, 'activity');
  await page.locator('#tx-list .tx-row', { hasText: 'Sample transfer to savings' }).click();
  await page.locator('#tx-fund-pills .cat-pill', { hasText: 'Family Trips' }).click();
  await expect(page.locator('#hero-spent-line')).toContainText('Savings $250');
  await page.click('#btn-view-excluded');
  await openTab(page, 'activity');
  await page.locator('#tx-list .tx-row', { hasText: 'Sample transfer to savings' }).click();
  await page.click('#btn-undo-fund-tx');
  await expect(page.locator('#hero-spent-line')).toContainText('Savings $0');
});

async function setFoldReserveBalance(page, balance, minimum) {
  if (await page.locator('#savings-view').isHidden()) {
    await openTab(page, 'funds');
    await page.click('#btn-open-savings');
  }
  await expect(page.locator('#savings-view')).toContainText('Fold Reserve');
  await page.getByRole('button', { name: /Fold Reserve balance/ }).click();
  await expect(page.locator('#sheet-fold-balance')).toBeVisible();
  await page.fill('#fold-balance-amount', String(balance));
  await page.fill('#fold-minimum-amount', String(minimum));
  await page.click('#btn-save-fold-balance');
  await expect(page.locator('#savings-view')).toContainText('$' + Number(balance).toLocaleString('en-US'));
}

async function linkCarRepairToFold(page) {
  await openTab(page, 'funds');
  await page.getByRole('button', { name: 'Edit Car repair sinking fund' }).click();
  await page.locator('#fund-account-pills .cat-pill', { hasText: 'Fold Reserve' }).click();
  await page.click('#btn-save-fund');
  await expect(page.locator('#funds-list')).toContainText('In Fold Reserve');
}

test('Fold Reserve is manual, editable, and persists across reload', async ({ page, request }) => {
  await request.post('/test/seed-savings');
  await openApp(page);
  await openTab(page, 'funds');
  await page.click('#btn-open-savings');
  const foldCard = page.locator('.savings-account-card', { hasText: 'Fold Reserve' });
  await expect(foldCard).toContainText('Manual');
  await expect(foldCard).toContainText('No Fold Reserve balance set yet');
  await expect(page.locator('.savings-account-card', { hasText: 'Schwab Family Saving' })).toContainText('Actual balance from bank sync');
  await expect(page.locator('.savings-account-card', { hasText: 'Schwab Family Saving' }).getByRole('button', { name: /Fold Reserve balance/ })).toHaveCount(0);
  await setFoldReserveBalance(page, 800, 100);
  await expect(foldCard).toContainText('$800');
  await expect(foldCard).toContainText('Minimum balance, kept aside');
  await expect(foldCard).toContainText('$100');
  await expect(foldCard).toContainText('Available for sinking funds');
  await expect(foldCard).toContainText('$700');
  await expect(foldCard).toContainText('Updated');
  await page.reload();
  await expect(page.locator('#app-view')).toBeVisible();
  await openTab(page, 'funds');
  await page.click('#btn-open-savings');
  await expect(page.locator('.savings-account-card', { hasText: 'Fold Reserve' })).toContainText('$800');
  await expect(page.locator('.savings-account-card', { hasText: 'Fold Reserve' })).toContainText('$100');
});

test('linking a fund to Fold Reserve updates allocated and unassigned cash', async ({ page, request }) => {
  await request.post('/test/seed-savings');
  await openApp(page);
  await setFoldReserveBalance(page, 800, 100);
  await page.click('#btn-savings-back');
  await linkCarRepairToFold(page);
  await openTab(page, 'funds');
  await page.click('#btn-open-savings');
  const foldCard = page.locator('.savings-account-card', { hasText: 'Fold Reserve' });
  await expect(foldCard).toContainText('$800');
  await expect(page.locator('#savings-view')).toContainText('Car repair');
  await expect(page.locator('#savings-view')).toContainText('$400');
  await expect(page.locator('#savings-view')).toContainText('Unassigned');
  await expect(page.locator('#savings-view')).toContainText('$300');
});

test('Fold Reserve deposit stays pending until Transferred and can update the balance', async ({ page, request }) => {
  await request.post('/test/seed-savings');
  await openApp(page);
  await setFoldReserveBalance(page, 800, 0);
  await page.click('#btn-savings-back');
  await linkCarRepairToFold(page);
  await openTab(page, 'funds');
  await page.getByRole('button', { name: 'Deposit to Car repair' }).click();
  await expect(page.locator('#fund-adjust-account')).toContainText('Goes to Fold Reserve');
  await expect(page.locator('#fund-adjust-account-help')).toContainText('tap Transferred');
  await page.fill('#fund-adjust-amount', '50');
  await page.click('#btn-save-fund-adjust');
  const car = page.locator('.fund-item', { hasText: 'Car repair' });
  await expect(car).toContainText('Pending transfer');
  await expect(car.getByRole('button', { name: /Transferred:/ })).toBeVisible();
  await expect(car.locator('#fold-add-balance-month-fund_demo')).toBeChecked();
  await car.getByRole('button', { name: /Transferred:/ }).click();
  await expect(car).not.toContainText('Pending transfer');
  await expect(car.getByRole('button', { name: /Transferred:/ })).toHaveCount(0);
  await openTab(page, 'funds');
  await page.click('#btn-open-savings');
  await expect(page.locator('.savings-account-card', { hasText: 'Fold Reserve' })).toContainText('$850');
  await page.reload();
  await expect(page.locator('#app-view')).toBeVisible();
  await expect(page.locator('.fund-item', { hasText: 'Car repair' })).not.toContainText('Pending transfer');
  await openTab(page, 'funds');
  await page.click('#btn-open-savings');
  await expect(page.locator('.savings-account-card', { hasText: 'Fold Reserve' })).toContainText('$850');
});

test('Fold Reserve flows stay usable at 320px width', async ({ page, request }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await request.post('/test/seed-savings');
  await openApp(page);
  await setFoldReserveBalance(page, 800, 100);
  await expect(page.locator('.savings-account-card', { hasText: 'Fold Reserve' })).toContainText('Manual');
  await page.click('#btn-savings-back');
  await linkCarRepairToFold(page);
  await openTab(page, 'funds');
  await page.getByRole('button', { name: 'Deposit to Car repair' }).click();
  await page.fill('#fund-adjust-amount', '50');
  await page.click('#btn-save-fund-adjust');
  const transferred = page.locator('.fund-item', { hasText: 'Car repair' }).getByRole('button', { name: /Transferred:/ });
  await expect(transferred).toBeVisible();
  const box = await transferred.boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(44);
  await transferred.click();
  await expect(page.locator('.fund-item', { hasText: 'Car repair' })).not.toContainText('Pending transfer');
});

test('categorizing a later transfer links to a completed Fold Reserve deposit without double-counting', async ({ page, request }) => {
  await request.post('/test/seed-savings');
  await openApp(page);
  await setFoldReserveBalance(page, 800, 0);
  await page.click('#btn-savings-back');
  await linkCarRepairToFold(page);
  await openTab(page, 'funds');
  await page.getByRole('button', { name: 'Deposit to Car repair' }).click();
  await page.fill('#fund-adjust-amount', '250');
  await page.click('#btn-save-fund-adjust');
  const car = page.locator('.fund-item', { hasText: 'Car repair' });
  await expect(car.getByRole('button', { name: /Transferred:/ })).toBeVisible();
  await car.getByRole('button', { name: /Transferred:/ }).click();
  await expect(car).not.toContainText('Pending transfer');
  await expandIncome(page);
  const availableAfterDeposit = await page.locator('#hero-amount').textContent();
  const savingsAfterDeposit = await page.locator('#hero-spent-line').textContent();
  await expect(car).toContainText('$650 / $1,200');

  await page.click('#btn-view-excluded');
  await openTab(page, 'activity');
  await page.locator('#tx-list .tx-row', { hasText: 'Sample transfer to savings' }).click();
  await page.locator('#tx-fund-pills .cat-pill', { hasText: 'Car repair' }).click();
  await expect(page.locator('#tx-match-choice')).toBeVisible();
  await expect(page.locator('#tx-match-message')).toContainText('already be counted');
  await page.click('#btn-match-link');
  await expect(page.locator('#hero-amount')).toHaveText(availableAfterDeposit);
  await expect(page.locator('#hero-spent-line')).toHaveText(savingsAfterDeposit);
  await expect(page.locator('.fund-item', { hasText: 'Car repair' })).toContainText('$650 / $1,200');
  await expect(page.locator('.fund-item', { hasText: 'Car repair' })).not.toContainText('Pending transfer');

  await page.reload();
  await expect(page.locator('#app-view')).toBeVisible();
  await expandIncome(page);
  await expect(page.locator('#hero-amount')).toHaveText(availableAfterDeposit);
  await expect(page.locator('.fund-item', { hasText: 'Car repair' })).toContainText('$650 / $1,200');
});

test('categorizing a transfer asks before linking a pending deposit', async ({ page, request }) => {
  await request.post('/test/seed-savings');
  await openApp(page);
  await openTab(page, 'funds');
  await page.getByRole('button', { name: 'Deposit to Family Trips' }).click();
  await page.fill('#fund-adjust-amount', '250');
  await page.click('#btn-save-fund-adjust');
  await expect(page.locator('#funds-list')).toContainText('$250.00 pending');
  await page.click('#btn-view-excluded');
  await openTab(page, 'activity');
  await page.locator('#tx-list .tx-row', { hasText: 'Sample transfer to savings' }).click();
  await page.locator('#tx-fund-pills .cat-pill', { hasText: 'Family Trips' }).click();
  await expect(page.locator('#tx-match-choice')).toBeVisible();
  await page.click('#btn-match-link');
  await expect(page.locator('#funds-list')).not.toContainText('$250.00 pending');
  await expect(page.locator('#hero-spent-line')).toContainText('Savings $250');
});

test('failed load shows retry', async ({ page, request }) => {
  await request.post('/test/fail-next', { data: { action: 'budget.get' } });
  await page.addInitScript(() => {
    localStorage.setItem('fb_session_v1', 'test-session');
  });
  await page.goto('/');
  await expect(page.locator('#load-error')).toBeVisible();
  await expect(page.locator('#load-error-text')).toContainText('Synthetic failure');
  await expect(page.locator('#btn-retry-load')).toBeVisible();
  await expect(page.locator('.hero-card')).toBeHidden();
  await page.click('#btn-retry-load');
  await expect(page.locator('#plan-budgeted')).toHaveText('$4,200');
});

test('saving income shows the new numbers without a loading flash', async ({ page }) => {
  await openApp(page);
  await expandIncome(page);
  await page.click('#btn-edit-income');
  await page.click('#sheet-income [data-income-mode="custom"]');
  await page.fill('#income-custom-amount', '4500');
  await page.click('#btn-save-income');
  await expect(page.locator('#load-status')).toBeHidden();
  await expect(page.locator('#plan-budgeted')).toHaveText('$4,500');
  await expect(page.locator('#hero-amount')).toHaveText('$4,389.48');
});

test('saving a target updates the month from the save response', async ({ page }) => {
  await openApp(page);
  const actions = [];
  page.on('request', (req) => {
    if (req.method() !== 'POST' || !req.url().includes('/api')) return;
    try { actions.push(JSON.parse(req.postData() || '{}').action); } catch (_) {}
  });
  await page.locator('.bucket-target-btn').first().click();
  await page.click('#sheet-target [data-scope="month"]');
  await page.fill('#target-amount', '450');
  await page.click('#btn-save-target');
  await expect(page.locator('.bucket-target-btn').first()).toHaveText('$450.00');
  await expect(page.locator('#load-status')).toBeHidden();
  expect(actions.filter((action) => action === 'target.save')).toHaveLength(1);
  expect(actions.filter((action) => action === 'budget.get')).toHaveLength(0);
});

test('reload paints the last saved month from local cache', async ({ page }) => {
  await openApp(page);
  const cached = await page.evaluate(() => localStorage.getItem('fb_budget_cache_v1'));
  expect(cached).toContain('2026-12');
  await page.reload();
  await expect(page.locator('#sum-planned')).toHaveText('$2,900.00');
  await expect(page.locator('#available-compact-amount')).toHaveText('$4,089.48');
});

test.describe('stale refresh', () => {
  test.use({ serviceWorkers: 'block' });

  test('a slow month refresh cannot overwrite a Fold Reserve save', async ({ page, request }) => {
    await request.post('/test/seed-savings');
    await openApp(page);
    let delayGets = false;
    await page.route('**/api', async (route) => {
      const body = route.request().postDataJSON();
      const response = await route.fetch();
      if (delayGets && body && body.action === 'budget.get') {
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
      await route.fulfill({ response });
    });
    delayGets = true;
    await page.reload();
    await expect(page.locator('#sum-planned')).not.toHaveText('$0.00');
    await setFoldReserveBalance(page, 800, 0);
    await expect(page.locator('.savings-account-card', { hasText: 'Fold Reserve' })).toContainText('$800');
    await page.waitForTimeout(2500);
    await expect(page.locator('.savings-account-card', { hasText: 'Fold Reserve' })).toContainText('$800');
    await expect(page.locator('.savings-account-card', { hasText: 'Fold Reserve' })).not.toContainText('Balance unavailable');
  });
});

test('review banner ignores normal exclusions and new categories appear', async ({ page, request }) => {
  await request.post('/test/seed-release');
  await openApp(page);
  await expect(page.locator('.bucket-row', { hasText: 'Medical' })).toBeVisible();
  await expect(page.locator('.bucket-row', { hasText: 'Gifts & Holidays' })).toBeVisible();
  await expect(page.locator('#btn-review-excluded')).toHaveText('1 transaction needs review');
  await expect(page.locator('#btn-view-excluded')).toBeVisible();
  await page.click('#btn-review-moves');
  await expect(page.locator('#moves-view')).toBeVisible();
  await expect(page.locator('#moves-view')).toContainText('Sample dental clinic');
  await expect(page.locator('#moves-view')).toContainText('Shopping & Family → Medical');
  await expect(page.locator('.move-row', { hasText: 'Sample annual membership fee' }).locator('input')).not.toBeChecked();
  await expect(page.locator('#moves-view')).toContainText('card fee');
  await page.click('#btn-apply-moves');
  await expect(page.locator('#app-view')).toBeVisible();
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample dental clinic' }).filter({ hasText: 'Dec 8' })).toContainText('Medical');
  await page.reload();
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample dental clinic' }).filter({ hasText: 'Dec 8' })).toContainText('Medical');
});

test('unfinished category move stays visible and can be finished after reload', async ({ page, request }) => {
  const interrupted = await request.post('/test/interrupt-apply-targets');
  expect((await interrupted.json()).ok).toBe(true);
  await openApp(page);
  await expect(page.locator('#btn-review-moves')).toHaveText('A category move didn\'t finish');
  await page.reload();
  await expect(page.locator('#btn-review-moves')).toHaveText('A category move didn\'t finish');
  await page.click('#btn-review-moves');
  await expect(page.locator('#moves-pending')).toContainText('unfinished category move');
  await expect(page.locator('#btn-finish-moves')).toBeVisible();
  await expect(page.locator('#btn-apply-moves')).toBeHidden();
  await page.click('#btn-finish-moves');
  await expect(page.locator('#app-view')).toBeVisible();
  await expect(page.locator('#btn-review-moves')).not.toHaveText('A category move didn\'t finish');
  await page.reload();
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample dental clinic' }).filter({ hasText: 'Dec 8' })).toContainText('Medical');
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample city utilities' })).toContainText('Utilities');
});

test('marking a needs-review credit as a refund reduces spending', async ({ page, request }) => {
  await request.post('/test/seed-release');
  await openApp(page);
  const before = await page.locator('#hero-amount').textContent();
  await page.click('#btn-review-excluded');
  await openTab(page, 'activity');
  await page.locator('#tx-list .tx-row', { hasText: 'Sample shoe store refund' }).click();
  await expect(page.locator('#tx-refund-box')).toBeVisible();
  await page.locator('#tx-refund-pills .cat-pill', { hasText: 'Clothing' }).click();
  await page.click('#btn-mark-refund');
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample shoe store refund' })).toContainText('Refund');
  await expect(page.locator('#btn-review-excluded')).toBeHidden();
  await expect(page.locator('#hero-amount')).not.toHaveText(before);
  await expect(page.locator('#plan-received-line')).toHaveText('Received $4,200');
});

test('zero minimum balance shows $0 and unassigned stays aligned', async ({ page, request }) => {
  await request.post('/test/seed-release');
  await openApp(page);
  await openTab(page, 'funds');
  await page.click('#btn-open-savings');
  await expect(page.locator('#savings-view')).toContainText('Minimum balance, kept aside');
  await expect(page.locator('#savings-view')).not.toContainText('-$0');
  const minAmount = page.locator('.savings-line', { hasText: 'Minimum balance, kept aside' }).locator('strong').first();
  await expect(minAmount).toHaveText('$0');
});

test('failed income save keeps the sheet open', async ({ page, request }) => {
  await openApp(page);
  await request.post('/test/fail-next', { data: { action: 'income.save' } });
  await expandIncome(page);
  await page.click('#btn-edit-income');
  await page.click('#sheet-income [data-income-mode="custom"]');
  await page.fill('#income-custom-amount', '4100');
  await page.click('#btn-save-income');
  await expect(page.locator('#income-error')).toContainText('Synthetic failure');
  await expect(page.locator('#sheet-income')).toBeVisible();
});

test('collapsed income section still shows a custom income mismatch', async ({ page }) => {
  await openApp(page);
  await expandIncome(page);
  await page.click('#btn-edit-income');
  await page.click('#sheet-income [data-income-mode="custom"]');
  await page.fill('#income-custom-amount', '8000');
  await page.click('#btn-save-income');
  await page.click('#btn-income-toggle');
  await expect(page.locator('#income-plan')).toBeHidden();
  await expect(page.locator('#income-mismatch-compact')).toBeVisible();
  await expect(page.locator('#income-mismatch-compact')).toContainText('Received income differs from budgeted income');
  await expandIncome(page);
  await expect(page.locator('#income-mismatch')).toContainText('Received income is $4,200, but this month is budgeted at $8,000');
});

test('toggle switches all four planned spent remaining views', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('#spend-view-toggle [data-spend-view="all"]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#sum-planned')).toBeVisible();
  await expect(page.locator('#sum-spent')).toBeVisible();
  await expect(page.locator('#sum-remaining')).toBeVisible();
  await expect(page.locator('.cat-row', { hasText: 'Groceries' })).toContainText('$600.00');
  await expect(page.locator('.cat-row', { hasText: 'Groceries' })).toContainText('$86.42');
  await expect(page.locator('.cat-row', { hasText: 'Groceries' })).toContainText('$513.58');
  await expect(page.locator('#sav-val')).toContainText('planned');
  await expect(page.locator('#sav-val')).toContainText('set aside');

  await page.click('#spend-view-toggle [data-spend-view="planned"]');
  await expect(page.locator('#single-total-label')).toHaveText('Total planned');
  await expect(page.locator('#single-total-value')).toHaveText('$2,900.00');
  await expect(page.locator('#spend-tri')).toBeHidden();
  await expect(page.locator('.cat-row', { hasText: 'Groceries' }).locator('.v-spent')).toHaveCount(0);
  await expect(page.locator('.cat-row', { hasText: 'Groceries' }).locator('.bucket-target-btn')).toHaveText('$600.00');
  await expect(page.locator('#sav-val')).toHaveText('$0.00 planned');
  await expect(page.locator('.cat-track')).toHaveCount(0);

  await page.click('#spend-view-toggle [data-spend-view="spent"]');
  await expect(page.locator('#single-total-label')).toHaveText('Total spent');
  await expect(page.locator('#single-total-value')).toHaveText('$110.52');
  await expect(page.locator('.cat-row', { hasText: 'Groceries' })).toContainText('$86.42');
  await expect(page.locator('.cat-row', { hasText: 'Groceries' }).locator('.bucket-target-btn')).toHaveCount(0);
  await expect(page.locator('#sav-val')).toHaveText('$0.00 set aside');
  await expect(page.locator('.cat-row', { hasText: 'Groceries' }).locator('.cat-track')).toBeVisible();

  await page.click('#spend-view-toggle [data-spend-view="remaining"]');
  await expect(page.locator('#single-total-label')).toHaveText('Total remaining');
  await expect(page.locator('#single-total-value')).toHaveText('$2,789.48');
  await expect(page.locator('.cat-row', { hasText: 'Groceries' })).toContainText('$513.58');
  await expect(page.locator('#sav-val')).toHaveText('$0.00');
});

async function assertNoHorizontalOverflow(page) {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth
    };
  });
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
}

async function budgetFigures(page) {
  return {
    planned: await page.locator('#sum-planned').textContent(),
    savings: await page.locator('#sav-val').textContent(),
    available: await page.locator('#hero-amount').textContent(),
    leftToAssign: await page.locator('#assign-amount').textContent()
  };
}

test('income section shows the total sinking funds monthly planned', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('#income-plan')).toBeHidden();
  await expandIncome(page);
  await expect(page.locator('#funds-planned-label')).toHaveText('Sinking funds planned');
  await expect(page.locator('#funds-planned-amount')).toHaveText('$100/mo');
  await expect(page.locator('#funds-planned-help')).toContainText('Informational only');
  await expect(page.locator('#funds-planned-help')).toContainText('Available to spend');
  await expect(page.locator('#funds-planned-help')).toContainText('Left to assign');
});

test('adding, editing, and deleting a sinking fund updates the planned total', async ({ page }) => {
  await openApp(page);
  await expandIncome(page);
  await expect(page.locator('#funds-planned-amount')).toHaveText('$100/mo');

  await openTab(page, 'funds');
  await page.click('#btn-add-fund');
  await page.fill('#fund-name', 'Sample holiday');
  await page.fill('#fund-goal', '500');
  await page.fill('#fund-saved', '0');
  await page.fill('#fund-monthly', '44.72');
  await page.click('#btn-save-fund');
  await expect(page.locator('#sheet-fund')).toBeHidden();
  await expect(page.locator('#funds-planned-amount')).toHaveText('$144.72/mo');

  await openTab(page, 'funds');
  await expect(page.locator('#funds-list')).toContainText('Sample holiday');
  const editHoliday = page.getByRole('button', { name: 'Edit Sample holiday sinking fund' });
  await expect(editHoliday).toBeVisible();
  await editHoliday.scrollIntoViewIfNeeded();
  await editHoliday.click();
  await page.fill('#fund-monthly', '50');
  await page.click('#btn-save-fund');
  await expect(page.locator('#sheet-fund')).toBeHidden();
  await expect(page.locator('#funds-planned-amount')).toHaveText('$150/mo');

  await openTab(page, 'funds');
  const deleteHoliday = page.getByRole('button', { name: 'Edit Sample holiday sinking fund' });
  await expect(deleteHoliday).toBeVisible();
  await deleteHoliday.scrollIntoViewIfNeeded();
  await deleteHoliday.click();
  await page.click('#btn-delete-fund');
  await page.click('#btn-delete-fund');
  await expect(page.locator('#sheet-fund')).toBeHidden();
  await expect(page.locator('#funds-planned-amount')).toHaveText('$100/mo');
});

test('changing a sinking fund monthly target does not change budget totals', async ({ page }) => {
  await openApp(page);
  await expandIncome(page);
  const before = await budgetFigures(page);
  await expect(page.locator('#funds-planned-amount')).toHaveText('$100/mo');

  await openTab(page, 'funds');
  await page.getByRole('button', { name: 'Edit Car repair sinking fund' }).click();
  await page.fill('#fund-monthly', '175.25');
  await page.click('#btn-save-fund');
  await expect(page.locator('#sheet-fund')).toBeHidden();
  await expect(page.locator('#funds-planned-amount')).toHaveText('$175.25/mo');

  const after = await budgetFigures(page);
  expect(after).toEqual(before);
  await expect(page.locator('#sum-planned')).toHaveText('$2,900.00');
  await expect(page.locator('#sav-val')).toContainText('$0.00 planned');
  await expect(page.locator('#hero-amount')).toHaveText('$4,089.48');
  await expect(page.locator('#assign-amount')).toHaveText('$1,300');
});

async function assertFundsPlannedFits(page, width) {
  await expandIncome(page);
  await expect(page.locator('#btn-income-toggle')).toBeVisible();
  await expect(page.locator('#income-toggle-status')).toBeVisible();
  await expect(page.locator('#funds-planned-label')).toBeVisible();
  await expect(page.locator('#funds-planned-amount')).toBeVisible();
  await expect(page.locator('#funds-planned-help')).toBeVisible();
  const amountBox = await page.locator('#funds-planned-amount').boundingBox();
  const labelBox = await page.locator('#funds-planned-label').boundingBox();
  expect(amountBox).toBeTruthy();
  expect(labelBox).toBeTruthy();
  expect(amountBox.x + amountBox.width).toBeLessThanOrEqual(width);
  expect(labelBox.x).toBeGreaterThanOrEqual(0);
  expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(amountBox.x + 1);
  await assertNoHorizontalOverflow(page);
}

test('sinking funds planned stays readable at 390px and 320px', async ({ page, browser }) => {
  await openApp(page);
  await expandIncome(page);
  await expect(page.locator('#funds-planned-amount')).toHaveText('$100/mo');
  await assertFundsPlannedFits(page, 390);

  const narrow = await browser.newContext({
    baseURL: 'http://127.0.0.1:4173',
    viewport: { width: 320, height: 568 },
    isMobile: true,
    hasTouch: true
  });
  const narrowPage = await narrow.newPage();
  await narrowPage.request.post('/test/reset');
  await openApp(narrowPage);
  await expandIncome(narrowPage);
  await expect(narrowPage.locator('#funds-planned-amount')).toHaveText('$100/mo');
  await assertFundsPlannedFits(narrowPage, 320);

  await openTab(narrowPage, 'funds');
  await narrowPage.getByRole('button', { name: 'Edit Car repair sinking fund' }).click();
  await narrowPage.fill('#fund-monthly', '1234567.89');
  await narrowPage.click('#btn-save-fund');
  await expect(narrowPage.locator('#funds-planned-amount')).toHaveText('$1,234,567.89/mo');
  await assertFundsPlannedFits(narrowPage, 320);
  await narrow.close();
});

test('planned amount can be edited from the planned view and income stays reachable', async ({ page }) => {
  await openApp(page);
  await page.click('#spend-view-toggle [data-spend-view="planned"]');
  await page.locator('.bucket-target-btn').first().click();
  await page.click('#sheet-target [data-scope="month"]');
  await page.fill('#target-amount', '450');
  await page.click('#btn-save-target');
  await expect(page.locator('.bucket-target-btn').first()).toHaveText('$450.00');
  await expect(page.locator('#single-total-value')).toHaveText('$2,750.00');
  await page.reload();
  await page.click('#spend-view-toggle [data-spend-view="planned"]');
  await expect(page.locator('.bucket-target-btn').first()).toHaveText('$450.00');

  await expandIncome(page);
  await expect(page.locator('#btn-edit-income')).toBeVisible();
  await expect(page.locator('#plan-received-line')).toHaveText('Received $4,200');
  await expect(page.locator('#assign-amount')).toBeVisible();
  await expect(page.locator('#btn-balance-month')).toBeVisible();
  await expect(page.locator('#hero-amount')).toHaveText('$4,089.48');
  await page.click('#btn-edit-income');
  await expect(page.locator('#sheet-income')).toBeVisible();
  await page.click('#sheet-income .sheet-close');
  await expect(page.locator('#hero-pace-label')).toBeVisible();
  await expect(page.locator('#hero-pace-label')).toContainText('Day ');
  await expect(page.locator('#hero-pace-marker')).toBeVisible();
});
