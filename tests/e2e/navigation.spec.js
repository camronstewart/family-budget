const { test, expect } = require('@playwright/test');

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

async function assertNoHorizontalOverflow(page) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
}

test.beforeEach(async ({ request }) => {
  await request.post('/test/reset');
});

test('budget tab shows month totals, available to spend, and categories without long scrolling', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('#tab-budget')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#available-compact-amount')).toHaveText('$4,089.48');
  await expect(page.locator('#income-toggle-status')).toContainText('left');
  await expect(page.locator('#buckets-heading')).toBeVisible();
  await expect(page.locator('#tx-heading')).toBeHidden();
  await expect(page.locator('#funds-heading')).toBeHidden();
  await expect(page.locator('#btn-sync-csv')).toBeVisible();
  await expect(page.locator('#btn-open-log')).toBeVisible();
});

test('activity and funds are one tap away and keep the same month', async ({ page }) => {
  await openApp(page);
  await openTab(page, 'activity');
  await expect(page.locator('#tx-heading')).toBeVisible();
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample grocery store' })).toBeVisible();
  await expect(page.locator('#buckets-heading')).toBeHidden();
  await expect(page.locator('#month-label')).toHaveText('Dec 2026');

  await openTab(page, 'funds');
  await expect(page.locator('#funds-heading')).toBeVisible();
  await expect(page.locator('#funds-list')).toContainText('Car repair');
  await expect(page.locator('#btn-open-savings')).toBeVisible();
  await expect(page.locator('#tx-heading')).toBeHidden();

  await page.click('#btn-prev-month');
  await expect(page.locator('#month-label')).toHaveText('Nov 2026');
  await expect(page.locator('#tab-funds')).toHaveAttribute('aria-current', 'page');
  await openTab(page, 'budget');
  await expect(page.locator('#sum-planned')).toBeVisible();
});

test('tapping a category opens activity filtered to that category', async ({ page }) => {
  await openApp(page);
  await page.locator('.bucket-main-btn', { hasText: 'Groceries' }).click();
  await expect(page.locator('#tab-activity')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#btn-clear-filter')).toBeVisible();
  await expect(page.locator('#filter-chip-label')).toHaveText('Groceries');
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample grocery store' })).toBeVisible();
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample cafe' })).toHaveCount(0);
  await page.click('#btn-clear-filter');
  await expect(page.locator('#tx-list .tx-row', { hasText: 'Sample cafe' })).toBeVisible();
});

test('navigation stays usable at 390px and 320px', async ({ browser }) => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
    const context = await browser.newContext({
      viewport,
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(String(err)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    await openApp(page);
    await expect(page.locator('#available-compact-amount')).toBeVisible();
    await expect(page.locator('.tab-bar')).toBeVisible();
    await assertNoHorizontalOverflow(page);
    const budgetHeight = await page.evaluate(() => document.documentElement.scrollHeight);
    expect(budgetHeight).toBeLessThan(viewport.width === 320 ? 2000 : 1900);
    await expect(page.locator('#funds-heading')).toBeHidden();
    await expect(page.locator('#tx-heading')).toBeHidden();

    await openTab(page, 'activity');
    await assertNoHorizontalOverflow(page);
    await openTab(page, 'funds');
    await assertNoHorizontalOverflow(page);
    await expect(page.locator('#btn-open-log')).toBeVisible();
    expect(errors).toEqual([]);
    await context.close();
  }
});
