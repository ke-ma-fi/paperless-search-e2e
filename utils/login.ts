import * as readline from 'readline'
import { Page } from '@playwright/test'
import { BenchmarkConfig } from './config'

/**
 * Ensures the browser is authenticated with the paperless-ngx instance.
 * If already on the dashboard, returns immediately.
 * Otherwise, prompts the user to log in manually and waits for either:
 *   (a) the user pressing Enter in the terminal, or
 *   (b) the dashboard URL being detected automatically (60s timeout)
 */
export async function ensureAuthenticated(
  page: Page,
  config: BenchmarkConfig
): Promise<void> {
  await page.goto(config.baseUrl, { waitUntil: 'domcontentloaded' })

  // Short wait to allow any redirect to settle
  await page.waitForTimeout(1000)

  if (isOnDashboard(page.url())) {
    console.log('[benchmark] Already on dashboard — skipping login.')
    return
  }

  console.log('\n' + '─'.repeat(60))
  console.log('[benchmark] Login required.')
  console.log('[benchmark] Please log in manually in the browser window.')
  console.log(
    '[benchmark] Press Enter here once you are on the dashboard,\n' +
      '[benchmark] or wait up to 60 seconds for auto-detection.'
  )
  console.log('─'.repeat(60) + '\n')

  await Promise.race([waitForEnterKey(), waitForDashboard(page, config, 60_000)])

  // Final sanity check — confirm we are actually on the dashboard
  const currentUrl = page.url()
  if (!isOnDashboard(currentUrl)) {
    throw new Error(
      `[benchmark] Expected to be on the dashboard after login, but current URL is: ${currentUrl}\n` +
        'Make sure you are on the dashboard page before pressing Enter.'
    )
  }

  console.log('[benchmark] Login detected. Saving session...')
}

function isOnDashboard(url: string): boolean {
  return url.includes('/dashboard')
}

async function waitForDashboard(
  page: Page,
  config: BenchmarkConfig,
  timeoutMs: number
): Promise<void> {
  if (config.loginDetectionSelector) {
    await page.waitForSelector(config.loginDetectionSelector, {
      timeout: timeoutMs,
      state: 'visible',
    })
  } else {
    await page.waitForURL((url) => url.toString().includes('/dashboard'), {
      timeout: timeoutMs,
    })
  }
}

function waitForEnterKey(): Promise<void> {
  return new Promise((resolve) => {
    // If we're not in an interactive terminal, stdin may end immediately (e.g. in Playwright UI mode).
    // By not resolving on 'end', we allow the waitForDashboard timeout to govern the wait.
    const rl = readline.createInterface({
      input: process.stdin,
      // terminal: false allows readline to work even in non-TTY environments
      terminal: false,
    })

    rl.once('line', () => {
      try {
        rl.close()
      } catch {
        // already closed
      }
      resolve()
    })
  })
}
