const { test, expect } = require('@playwright/test');

test('iPhone WebKit installs the versioned shell cache and keeps the session', async ({ page, request }) => {
  await request.post('/test/reset');
  await page.addInitScript(() => {
    localStorage.setItem('fb_session_v1', 'test-session');
  });
  await page.goto('/');
  await expect(page.locator('#app-view')).toBeVisible();
  await expect(page.locator('#sum-remaining')).toHaveText('$2,789.48');
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const keys = await page.evaluate(() => caches.keys());
  expect(keys).toContain('family-budget-shell-v16');
  await page.reload();
  await expect(page.locator('#sum-remaining')).toHaveText('$2,789.48');
  expect(await page.evaluate(() => localStorage.getItem('fb_session_v1'))).toBe('test-session');
});
