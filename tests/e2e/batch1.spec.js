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

async function assertNoHorizontalOverflow(page) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
}

function collectConsoleErrors(page) {
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  return errors;
}

test.beforeEach(async ({ request }) => {
  await reset(request);
});

test('splitting a refund keeps both parts as refunds', async ({ page, request }) => {
  await request.post('/test/seed-release');
  await openApp(page);
  await openTab(page, 'activity');
  await page.locator('#tx-list .tx-row', { hasText: 'Sample shoe store refund' }).click();
  await page.locator('#tx-refund-pills .cat-pill', { hasText: 'Clothing' }).click();
  await page.click('#btn-mark-refund');
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample shoe store refund' })).toContainText('Refund');
  const spentBefore = await page.locator('#sum-spent').textContent();

  await openTab(page, 'activity');
  await page.locator('#tx-list .tx-row', { hasText: 'Sample shoe store refund' }).click();
  await page.click('#btn-toggle-split');
  await page.fill('#split-amount', '8');
  await page.locator('#split-cat1-pills .cat-pill', { hasText: 'Clothing' }).click();
  await page.locator('#split-cat2-pills .cat-pill', { hasText: 'Shopping & Family' }).click();
  await page.click('#btn-split-tx');

  const refundRows = page.locator('#tx-list .tx-row', { hasText: 'Sample shoe store refund' });
  await expect(refundRows).toHaveCount(2);
  await expect(refundRows.nth(0)).toContainText('Refund');
  await expect(refundRows.nth(1)).toContainText('Refund');
  await expect(refundRows.nth(0)).toContainText('−$');
  await expect(refundRows.nth(1)).toContainText('−$');
  await expect(page.locator('#sum-spent')).toHaveText(spentBefore);
});

test('returning a pending sinking-fund deposit leaves no ghost pending transfer', async ({ page, request }) => {
  await request.post('/test/seed-savings');
  await openApp(page);
  await openTab(page, 'funds');
  await page.getByRole('button', { name: 'Deposit to Family Trips' }).click();
  await page.fill('#fund-adjust-amount', '250');
  await page.click('#btn-save-fund-adjust');
  await expect(page.locator('#funds-list')).toContainText('$250.00 pending');

  await openTab(page, 'funds');
  await page.getByRole('button', { name: 'Spend or return from Family Trips' }).click();
  await page.click('#fund-adjust-modes [data-fund-mode="return"]');
  await page.fill('#fund-adjust-amount', '250');
  await page.click('#btn-save-fund-adjust');
  await expect(page.locator('#funds-list')).not.toContainText('$250.00 pending');
  await expandIncome(page);
  await expect(page.locator('#hero-amount')).toHaveText('$4,089.48');

  await openTab(page, 'funds');
  await page.click('#btn-open-savings');
  await expect(page.locator('#savings-view')).toContainText('$1,000');
  await expect(page.locator('#savings-view')).not.toContainText('pending transfer');
});

test('surplus sweep into a linked fund stays pending until transferred', async ({ page, request }) => {
  await request.post('/test/seed-savings');
  await openApp(page);
  await openTab(page, 'funds');
  await page.click('#btn-open-sweep');
  await page.fill('#sweep-amount', '100');
  await page.locator('#sweep-fund-pills .cat-pill', { hasText: 'Family Trips' }).click();
  await page.click('#btn-sweep-submit');
  await expect(page.locator('#funds-list')).toContainText('$100.00 pending');
  await expandIncome(page);
  await expect(page.locator('#hero-amount')).toHaveText('$3,989.48');
  await openTab(page, 'funds');
  await page.click('#btn-open-savings');
  await expect(page.locator('#savings-view')).toContainText('$100.00 is pending transfer');
});

test('deleting a fund with a historical balance does not raise available to spend', async ({ page }) => {
  await openApp(page);
  await expandIncome(page);
  await expect(page.locator('#hero-amount')).toHaveText('$4,089.48');
  await openTab(page, 'funds');
  await page.getByRole('button', { name: 'Edit Car repair sinking fund' }).click();
  await page.click('#btn-delete-fund');
  await expect(page.locator('#btn-delete-fund')).toContainText('earlier saved money is not added to Available to spend');
  await page.click('#btn-delete-fund');
  await expect(page.locator('#sheet-fund')).toBeHidden();
  await expect(page.locator('#hero-amount')).toHaveText('$4,089.48');
  await expect(page.locator('#funds-list')).not.toContainText('Car repair');
});

test('categorizing a transaction keeps the transactions scroll position', async ({ page, request }) => {
  for (let i = 1; i <= 24; i++) {
    const added = await request.post('/api', {
      data: {
        action: 'tx.add',
        session: 'test-session',
        amount: 3,
        category: 'Groceries',
        description: 'Sample scroll row ' + String(i).padStart(2, '0'),
        date: '2026-12-20'
      }
    });
    expect(added.ok()).toBeTruthy();
  }
  await openApp(page);
  await openTab(page, 'activity');
  const target = page.locator('#tx-list .tx-row', { hasText: 'Sample grocery store' });
  await target.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(80);
  await target.click();
  await page.locator('#tx-category-pills .cat-pill', { hasText: 'Dining' }).click();
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample grocery store' })).toContainText('Dining');
  const after = await page.evaluate(() => window.scrollY);
  expect(Math.abs(after - before)).toBeLessThan(40);
});

test('savings below minimum warns even when $0 is allocated', async ({ page, request }) => {
  await request.post('/test/seed-savings');
  await openApp(page);
  await openTab(page, 'funds');
  await page.click('#btn-open-savings');
  await page.getByRole('button', { name: /Fold Reserve balance/ }).click();
  await page.fill('#fold-balance-amount', '80');
  await page.fill('#fold-minimum-amount', '100');
  await page.click('#btn-save-fold-balance');
  await expect(page.locator('#savings-view')).toContainText('below the $100 minimum');
});

test('transaction sheet can edit amount, date, note, and income or expense', async ({ page }) => {
  await openApp(page);
  await openTab(page, 'activity');
  await page.locator('#tx-list .tx-row', { hasText: 'Sample grocery store' }).click();
  await expect(page.locator('#tx-edit-amount')).toHaveValue('86.42');
  await page.fill('#tx-edit-amount', '40.00');
  await page.fill('#tx-edit-date', '2026-12-11');
  await page.fill('#tx-edit-note', 'Sample grocery edit');
  await page.click('#btn-save-tx');
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample grocery edit' })).toContainText('$40.00');
  await expect(page.locator('#sum-spent')).toHaveText('$64.10');

  await openTab(page, 'activity');
  await page.locator('#tx-list .tx-row', { hasText: 'Sample grocery edit' }).click();
  await page.click('#tx-type-income');
  await page.click('#btn-save-tx');
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample grocery edit' })).toContainText('Income');
  await expect(page.locator('#plan-received-line')).toHaveText('Received $4,240');

  await openTab(page, 'activity');
  await page.locator('#tx-list .tx-row', { hasText: 'Sample grocery edit' }).click();
  await page.click('#tx-type-expense');
  await page.locator('#tx-category-pills .cat-pill', { hasText: 'Dining' }).click();
  await page.click('#btn-save-tx');
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample grocery edit' })).toContainText('Dining');
  await expect(page.locator('#plan-received-line')).toHaveText('Received $4,200');
});

test('already in savings opening balance does not reduce the month', async ({ page, request }) => {
  await request.post('/test/seed-savings');
  await openApp(page);
  await expandIncome(page);
  const before = await page.locator('#hero-amount').textContent();

  await openTab(page, 'funds');
  await page.click('#btn-add-fund');
  await page.fill('#fund-name', 'Sample insurance');
  await page.fill('#fund-saved', '200');
  await page.locator('#fund-saved').blur();
  await expect(page.locator('#fund-already-saved')).toBeChecked();
  await page.locator('#fund-account-pills .cat-pill', { hasText: 'Schwab Family Saving' }).click();
  await page.click('#btn-save-fund');
  await expect(page.locator('#funds-list')).toContainText('Sample insurance');
  await expect(page.locator('#funds-list')).not.toContainText('$200.00 pending');
  await expect(page.locator('#hero-amount')).toHaveText(before);

  await openTab(page, 'funds');
  await page.click('#btn-add-fund');
  await page.fill('#fund-name', 'Sample holiday cash');
  await page.fill('#fund-saved', '40');
  await page.locator('#fund-saved').blur();
  await expect(page.locator('#fund-already-saved')).toBeChecked();
  await page.locator('#fund-already-saved').uncheck({ force: true });
  await expect(page.locator('#fund-already-saved')).not.toBeChecked();
  await page.click('#btn-save-fund');
  await expect(page.locator('#funds-list')).toContainText('Sample holiday cash');
  await expect(page.locator('#hero-amount')).not.toHaveText(before);
});

test('iPhone viewports stay free of overflow and console errors', async ({ browser }) => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
    const context = await browser.newContext({
      viewport,
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2
    });
    const page = await context.newPage();
    const errors = collectConsoleErrors(page);
    await openApp(page);
    await assertNoHorizontalOverflow(page);
    await openTab(page, 'activity');
    await page.locator('#tx-list .tx-row', { hasText: 'Sample grocery store' }).click();
    await expect(page.locator('#sheet-tx')).toBeVisible();
    await expect(page.locator('#tx-edit-amount')).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.click('#sheet-tx .sheet-close');
    await openTab(page, 'funds');
    await page.click('#btn-add-fund');
    await expect(page.locator('#fund-already-box')).toBeVisible();
    await assertNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
    await context.close();
  }
});
