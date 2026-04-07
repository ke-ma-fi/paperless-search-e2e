import { defineConfig, devices } from '@playwright/test'
import { getConfig } from './utils/config'

const benchConfig = getConfig()

export default defineConfig({
  testDir: './tests',
  // Sequential execution is critical for accurate benchmarking
  fullyParallel: false,
  workers: 1,
  // No retries — a failed benchmark run should be visible, not silently retried
  retries: 0,
  // List reporter gives real-time per-test output
  reporter: 'list',
  use: {
    baseURL: benchConfig.baseUrl,
    headless: benchConfig.headless,
    // Disable Content Security Policy so response interception works reliably
    bypassCSP: true,
    // Ask the server not to serve cached responses
    extraHTTPHeaders: {
      'Cache-Control': 'no-cache, no-store',
      Pragma: 'no-cache',
    },
    // Disable Playwright's own tracing/screenshots — we only care about timing
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
  // 2-minute timeout per test (a full term with 10 runs + pagination can take a while)
  timeout: 120_000,
  projects: [
    {
      name: 'setup',
      testMatch: /auth\.setup\.ts/,
      use: {
        // Always show the browser for manual login
        headless: false,
        // No saved state — we're creating it
        storageState: undefined,
      },
    },
    {
      name: 'benchmark',
      testMatch: /search-benchmark\.spec\.ts/,
      dependencies: ['setup'],
      use: {
        ...devices['Desktop Chrome'],
        headless: benchConfig.headless,
        storageState: `playwright/.auth/user-${new URL(benchConfig.baseUrl).hostname}.json`,
      },
    },
  ],
})
