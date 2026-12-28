const { defineConfig, devices } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests/e2e',
  timeout: 30000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'off'
  },
  webServer: {
    command: 'node tests/server.js',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 15000
  },
  projects: [
    {
      name: 'iphone-webkit',
      testIgnore: /sw-http-cache\.spec\.js/,
      use: {
        ...devices['iPhone 13'],
        browserName: 'webkit',
        viewport: { width: 390, height: 844 }
      }
    },
    {
      // Playwright WebKit does not honor Cache-Control max-age, so the
      // GitHub Pages stale-cache update is checked in Chromium.
      name: 'sw-http-cache-chromium',
      testMatch: /sw-http-cache\.spec\.js/,
      use: {
        browserName: 'chromium',
        viewport: { width: 390, height: 844 }
      }
    }
  ]
});
