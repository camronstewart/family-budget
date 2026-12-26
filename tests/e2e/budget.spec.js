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
  await expect(page.locator('#hero-amount')).not.toHaveText('$0');
}

test.beforeEach(async ({ request }) => {
  await reset(request);
});

test('shows December income plan and left to spend', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('#month-label')).toHaveText('Dec 2026');
  await expect(page.locator('#plan-budgeted')).toHaveText('$4,200');
  await expect(page.locator('#plan-received')).toHaveText('$4,200');
  await expect(page.locator('#plan-mode')).toHaveText('Using received income');
  await expect(page.locator('#hero-explain')).toContainText('Savings is not included');
  await expect(page.locator('#assign-help')).toBeVisible();
});

test('month switch shows a different received income', async ({ page }) => {
  await openApp(page);
  await page.click('#btn-prev-month');
  await expect(page.locator('#month-label')).toHaveText('Nov 2026');
  await expect(page.locator('#plan-received')).toHaveText('$3,100');
  await expect(page.locator('#plan-budgeted')).toHaveText('$3,100');
});

test('custom income stays on one month and survives reload', async ({ page }) => {
  await openApp(page);
  await page.click('#btn-edit-income');
  await page.click('#sheet-income [data-income-mode="custom"]');
  await page.fill('#income-custom-amount', '4500');
  await page.click('#btn-save-income');
  await expect(page.locator('#plan-budgeted')).toHaveText('$4,500');
  await expect(page.locator('#plan-mode')).toHaveText('Custom amount for this month');
  await expect(page.locator('#income-mismatch')).toContainText('Received income is $4,200');

  await page.click('#btn-prev-month');
  await expect(page.locator('#plan-budgeted')).toHaveText('$3,100');
  await page.click('#btn-next-month');
  await expect(page.locator('#plan-budgeted')).toHaveText('$4,500');

  await page.reload();
  await expect(page.locator('#plan-budgeted')).toHaveText('$4,500');
  await page.click('#btn-use-actual-income');
  await expect(page.locator('#plan-mode')).toHaveText('Using received income');
  await expect(page.locator('#plan-budgeted')).toHaveText('$4,200');
});

test('restoring excluded income raises received and default budget', async ({ page }) => {
  await openApp(page);
  await page.locator('#tx-list .tx-row', { hasText: 'Sample excluded bonus' }).click();
  await page.click('#btn-toggle-exclude');
  await expect(page.locator('#plan-received')).toHaveText('$5,000');
  await expect(page.locator('#plan-budgeted')).toHaveText('$5,000');
});

test('over-assignment warning and month balance', async ({ page }) => {
  await openApp(page);
  await page.click('#btn-edit-savings');
  await page.fill('#savings-assign-amount', '2000');
  await page.click('#btn-save-savings');
  await expect(page.locator('#assign-label')).toHaveText('Over-assigned');
  await expect(page.locator('#assign-help')).toContainText('higher than budgeted income');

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
  await expect(page.locator('.bucket-target-btn').first()).toHaveText('$450');
  await page.click('#btn-prev-month');
  await expect(page.locator('.bucket-target-btn').first()).toHaveText('$600');
});

test('log, recategorize, and exclude a transaction', async ({ page }) => {
  await openApp(page);
  await page.click('#btn-open-log');
  await page.fill('#log-amount', '12.50');
  await page.fill('#log-note', 'Sample snack');
  await page.click('#btn-save-log');
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample snack' })).toBeVisible();

  await page.locator('#tx-list .tx-row', { hasText: 'Sample snack' }).click();
  await page.locator('#tx-category-pills .cat-pill', { hasText: 'Dining' }).click();
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample snack' })).toContainText('Dining');

  await page.locator('#tx-list .tx-row', { hasText: 'Sample snack' }).click();
  await page.click('#btn-toggle-exclude');
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample snack' })).toContainText('Excluded');
});

test('csv import adds synthetic rows', async ({ page }) => {
  await openApp(page);
  const csv = 'date,desc,amount\n2026-12-22,Sample paycheck,500\n2026-12-22,Sample market,-18.25\n';
  await page.setInputFiles('#csv-file-input', {
    name: 'sample-checking.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv)
  });
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample market' })).toBeVisible();
  await expect(page.locator('#plan-received')).toHaveText('$4,700');
});

test('sinking fund deposit updates saved amount', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Deposit to Car repair' }).click();
  await page.fill('#fund-adjust-amount', '50');
  await page.click('#btn-save-fund-adjust');
  await expect(page.locator('#funds-summary')).toContainText('$450');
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

test('failed income save keeps the sheet open', async ({ page, request }) => {
  await openApp(page);
  await request.post('/test/fail-next', { data: { action: 'income.save' } });
  await page.click('#btn-edit-income');
  await page.click('#sheet-income [data-income-mode="custom"]');
  await page.fill('#income-custom-amount', '4100');
  await page.click('#btn-save-income');
  await expect(page.locator('#income-error')).toContainText('Synthetic failure');
  await expect(page.locator('#sheet-income')).toBeVisible();
});
