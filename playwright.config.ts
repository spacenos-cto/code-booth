import { defineConfig } from '@playwright/test';

// Uses the Chrome already installed on the machine (no browser download).
export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  use: { baseURL: 'http://localhost:5179', channel: 'chrome', headless: true },
  webServer: { command: 'npx vite --port 5179 --strictPort', port: 5179, reuseExistingServer: true },
});
