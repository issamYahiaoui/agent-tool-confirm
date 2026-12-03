import { defineConfig } from '@playwright/test';

// Against the built site (node site/build.ts) on a local server, or against a deployed site when
// SITE_URL is set, as the post-deploy smoke test does.
const deployed = process.env['SITE_URL'];

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  use: {
    baseURL: deployed ?? 'http://localhost:4173',
    trace: 'off',
    // Set CHROMIUM_PATH to reuse a preinstalled browser instead of `playwright install`.
    launchOptions: process.env['CHROMIUM_PATH'] ? { executablePath: process.env['CHROMIUM_PATH'] } : {},
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 900 } } },
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  ...(deployed
    ? {}
    : {
        webServer: {
          command: 'node serve.ts 4173',
          url: 'http://localhost:4173/',
          reuseExistingServer: true,
        },
      }),
  reporter: 'list',
});
