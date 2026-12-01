import { defineConfig } from '@playwright/test';

/** Runs against a live stack: `docker compose up` (or the three dev servers). */
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  use: {
    baseURL: process.env['WEB_URL'] ?? 'http://localhost:3000',
    trace: 'off',
    // Set CHROMIUM_PATH to reuse a preinstalled browser instead of `playwright install`.
    launchOptions: process.env['CHROMIUM_PATH'] ? { executablePath: process.env['CHROMIUM_PATH'] } : {},
  },
  reporter: 'list',
});
