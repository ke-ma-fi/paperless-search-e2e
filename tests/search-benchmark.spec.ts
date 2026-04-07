import { expect, test, type Page, type BrowserContext, type Response } from '@playwright/test'
import { getConfig } from '../utils/config'
import {
  computeStats,
  RunResult,
  TermMetrics,
  PaginationResult,
} from '../utils/metrics'
import { writeReports } from '../utils/reporter'

const config = getConfig()

// Accumulated across all term tests; written to disk in afterAll
const allResults: TermMetrics[] = []

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Returns a promise that resolves after `ms` milliseconds with a rejection. */
function timeoutReject<T>(ms: number, label: string): Promise<T> {
  return new Promise((_, reject) =>
    setTimeout(
      () => reject(new Error(`[benchmark] Timeout after ${ms}ms waiting for: ${label}`)),
      ms
    )
  )
}

/**
 * Intercepts the first /api/documents/ response that matches a text= search.
 * Must be called BEFORE the action that triggers the request.
 */
function captureSearchResponse(
  page: Page,
  wallStart: number
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    let settled = false

    const handler = async (response: Response) => {
      if (settled) return
      const url = response.url()

      // Match the document list API with a text search parameter
      // Exclude selection_data and other auxiliary endpoints
      if (
        url.includes('/api/documents/') &&
        (url.includes('text=') || url.includes('query=') || url.includes('title_content=')) &&
        !url.includes('/selection_data') &&
        !url.includes('/bulk_edit')
      ) {
        settled = true
        page.off('response', handler)

        const timing = response.request().timing()
        let ttfbMs: number

        if (timing.responseStart !== -1 && timing.requestStart !== -1) {
          // Playwright resource timing: both values are ms relative to request startTime
          ttfbMs = Math.round(timing.responseStart - timing.requestStart)
        } else {
          // Fallback: wall-clock time from before we triggered the action
          ttfbMs = Date.now() - wallStart
        }

        // Guard against bogus 0 or negative values
        if (ttfbMs <= 0) {
          ttfbMs = Date.now() - wallStart
        }

        let resultCount: number | null = null
        try {
          const body = (await response.json()) as { count?: number }
          resultCount = body.count ?? null
        } catch {
          // Body already consumed or not JSON — result count stays null
        }

        resolve({ ttfbMs, resultCount })
      }
    }

    page.on('response', handler)

    // Self-cleanup: remove listener if the promise is never resolved
    // (the outer Promise.race handles the timeout rejection)
  })
}

/**
 * Intercepts the /api/documents/ response for a specific page number.
 */
function capturePaginationResponse(
  page: Page,
  pageNum: number,
  wallStart: number
): Promise<number> {
  return new Promise((resolve) => {
    let settled = false

    const handler = async (response: Response) => {
      if (settled) return
      const url = response.url()

      if (
        url.includes('/api/documents/') &&
        (url.includes('text=') || url.includes('query=') || url.includes('title_content=')) &&
        url.includes(`page=${pageNum}`) &&
        !url.includes('/selection_data')
      ) {
        settled = true
        page.off('response', handler)

        const timing = response.request().timing()
        let ttfbMs: number

        if (timing.responseStart !== -1 && timing.requestStart !== -1) {
          ttfbMs = Math.round(timing.responseStart - timing.requestStart)
        } else {
          ttfbMs = Date.now() - wallStart
        }

        if (ttfbMs <= 0) ttfbMs = Date.now() - wallStart

        resolve(ttfbMs)
      }
    }

    page.on('response', handler)
  })
}

/** Clears the search combobox and waits for the list to reset. */
async function clearSearch(page: Page): Promise<void> {
  const searchBox = page.getByRole('main').getByRole('combobox').first()
  await searchBox.clear()
  if (config.waitForNetworkIdle) {
    await page.waitForLoadState('networkidle').catch(() => {
      // networkidle can time out on slow instances — not fatal here
    })
  }
}

/**
 * Types a search term into the combobox and captures the API response TTFB.
 * The combobox default mode is "Title & content", which sends `text=` to the API.
 */
async function runSearch(page: Page, term: string): Promise<RunResult> {
  const wallStart = Date.now()
  const responsePromise = captureSearchResponse(page, wallStart)

  const searchBox = page.getByRole('main').getByRole('combobox').first()
  await searchBox.click()
  await searchBox.fill(term)
  await searchBox.press('Enter')

  return Promise.race([
    responsePromise,
    timeoutReject<RunResult>(
      30_000,
      `search API response for term "${term}"`
    ),
  ])
}

/**
 * Navigates to a specific page of results and captures the API response TTFB.
 */
async function runPagination(
  page: Page,
  term: string,
  pageNum: number
): Promise<number> {
  const wallStart = Date.now()
  const responsePromise = capturePaginationResponse(page, pageNum, wallStart)

  // Click the specific page number in the pagination control
  // We use .pagination to scope it and getByText to find the exact page number link
  const pageButton = page.locator('.pagination').getByText(pageNum.toString(), { exact: true }).first()
  await pageButton.click()

  return Promise.race([
    responsePromise,
    timeoutReject<number>(
      30_000,
      `pagination API response for term "${term}" page ${pageNum}`
    ),
  ])
}

// ─── Tests ───────────────────────────────────────────────────────────────────

for (let termIndex = 0; termIndex < config.searchTerms.length; termIndex++) {
  const term = config.searchTerms[termIndex]
  const label = `[${termIndex + 1}/${config.searchTerms.length}]`

  test(`search benchmark: "${term}"`, async ({ page, context }) => {
    // Intercept outgoing API requests to add cache-busting headers,
    // ensuring the server processes each request fresh.
    await context.route('**/api/documents/**', async (route) => {
      await route.continue({
        headers: {
          ...route.request().headers(),
          'Cache-Control': 'no-cache, no-store',
          Pragma: 'no-cache',
        },
      })
    })

    // Navigate to the document list to start from a known state
    await page.goto(`${config.baseUrl}/documents`, {
      waitUntil: config.waitForNetworkIdle ? 'networkidle' : 'domcontentloaded',
    })

    // Wait for the search combobox to be ready
    const searchBox = page.getByRole('main').getByRole('combobox').first()
    await searchBox.waitFor({ state: 'visible', timeout: 15_000 })

    // ── Warmup run ────────────────────────────────────────────────────────
    if (config.warmup) {
      process.stdout.write(`${label} Searching "${term}"... warmup: `)
      const warmup = await runSearch(page, term)
      process.stdout.write(`${warmup.ttfbMs}ms\n`)
      await clearSearch(page)
    }

    // ── Benchmark runs ────────────────────────────────────────────────────
    const runs: RunResult[] = []

    for (let run = 1; run <= config.runsPerTerm; run++) {
      process.stdout.write(
        `${label} Searching "${term}"... run ${run}/${config.runsPerTerm}: `
      )

      const result = await runSearch(page, term)
      runs.push(result)

      const countStr =
        run === 1 && result.resultCount != null
          ? ` (${result.resultCount} results)`
          : ''
      process.stdout.write(`${result.ttfbMs}ms${countStr}\n`)

      if (run < config.runsPerTerm) {
        await clearSearch(page)
      }
    }

    const stats = computeStats(runs)
    const resultCount =
      runs.find((r) => r.resultCount != null)?.resultCount ?? 0

    console.log(
      `${label} "${term}" → avg: ${stats.avg}ms, min: ${stats.min}ms, max: ${stats.max}ms, results: ${resultCount}`
    )

    // ── Pagination benchmark ──────────────────────────────────────────────
    const paginationResults: PaginationResult[] = []

    if (resultCount > config.pageSize && config.paginationDepth > 0) {
      const pageTimes: string[] = []

      for (let pageNum = 2; pageNum <= config.paginationDepth + 1; pageNum++) {
        const ttfbMs = await runPagination(page, term, pageNum)
        paginationResults.push({ page: pageNum, ttfbMs })
        pageTimes.push(`page${pageNum}: ${ttfbMs}ms`)
      }

      const paginationAvg = Math.round(
        paginationResults.reduce((sum, r) => sum + r.ttfbMs, 0) /
          paginationResults.length
      )
      console.log(`  Pagination: ${pageTimes.join(', ')}, avg: ${paginationAvg}ms`)
    } else if (resultCount === 0) {
      console.log(`  Skipping pagination (0 results)`)
    } else if (resultCount <= config.pageSize) {
      console.log(
        `  Skipping pagination (${resultCount} results ≤ page size ${config.pageSize})`
      )
    }

    allResults.push({
      term,
      runs,
      avgTtfb: stats.avg,
      minTtfb: stats.min,
      maxTtfb: stats.max,
      resultCount,
      paginationResults,
    })
  })
}

// ─── Report generation ───────────────────────────────────────────────────────

test.afterAll(async () => {
  if (allResults.length === 0) return
  writeReports(allResults, config)
})
