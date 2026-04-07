# paperless-ngx Search Benchmark

A standalone Playwright-based performance benchmark suite for [paperless-ngx](https://github.com/paperless-ngx/paperless-ngx) instances. Measures real API Time-to-First-Byte (TTFB) for search and pagination against a live instance — no mocks, no HAR files.

Works with any paperless-ngx instance. No credentials are stored or committed.

---

## What it measures

- **Search TTFB**: Time from sending the search request to receiving the first byte of results, across multiple runs per term
- **Pagination TTFB**: Time to load pages 2, 3, ... N for searches with many results
- **Summary statistics**: avg, min, max per term; overall avg, fastest, and slowest

Results are saved as both a human-readable Markdown report and a machine-readable JSON file.

---

## Prerequisites

- [Node.js](https://nodejs.org/) 18 or later
- A running paperless-ngx instance (local or remote)

---

## Quick start

```bash
# 1. Install dependencies (from the e2e/ directory)
cd e2e
npm install          # or: pnpm install / yarn install
npm run install:browsers   # installs Chromium for Playwright

# 2. Configure
cp settings.example.json settings.json
# Edit settings.json: set baseUrl and searchTerms for your instance

# 3. Run
npm run benchmark    # or: pnpm benchmark / yarn benchmark
```

A browser window will open. Log in to your paperless instance, then press **Enter** in the terminal (or wait — the dashboard is detected automatically). The benchmark runs and saves reports to `results/`.

---

## Configuration

All configuration lives in `settings.json`. See `settings.example.json` for a fully documented reference.

| Key | Default | Description |
|-----|---------|-------------|
| `baseUrl` | `http://localhost:8000` | URL of your paperless-ngx instance |
| `runsPerTerm` | `3` | How many timed runs per search term |
| `warmup` | `true` | Run one un-timed warmup before measuring |
| `pageSize` | `50` | Your instance's page size (must match server config) |
| `paginationDepth` | `3` | Pages to benchmark beyond page 1 (0 = skip) |
| `waitForNetworkIdle` | `true` | Wait for all requests to settle between runs |
| `outputDir` | `results` | Where to save reports (relative to `e2e/`) |
| `searchTerms` | `["invoice","2024","contract"]` | Terms to benchmark |
| `loginDetectionSelector` | `null` | Custom CSS selector for post-login detection |
| `headless` | `false` | Run without a visible browser window |

### Environment variable overrides

You can override any setting with environment variables — useful for one-off runs without editing `settings.json`:

| Variable | Overrides |
|----------|-----------|
| `BENCHMARK_URL` | `baseUrl` |
| `BENCHMARK_RUNS` | `runsPerTerm` |
| `BENCHMARK_TERMS` | `searchTerms` (comma-separated) |
| `BENCHMARK_HEADLESS` | `headless` (`true`/`false`) |
| `BENCHMARK_OUTPUT` | `outputDir` |
| `BENCHMARK_CONFIG` | Path to an alternate settings JSON file |

Examples:

```bash
# Quick single-term run against a production instance
BENCHMARK_URL=https://paperless.example.com BENCHMARK_TERMS=invoice BENCHMARK_RUNS=1 npm run benchmark

# Use a custom settings file
BENCHMARK_CONFIG=./my-settings.json npm run benchmark

# Headless mode (requires a saved session from a previous headed run)
npm run benchmark:headless
```

---

## Authentication

The benchmark needs a logged-in session to call the API.

**First run:** A browser window opens and navigates to your paperless instance. If you're not already logged in, you'll be prompted to log in manually. After logging in, press **Enter** in the terminal (or wait up to 60 seconds for auto-detection). The session is saved to `playwright/.auth/user.json` for future runs.

**Subsequent runs:** If the saved session is still valid, login is skipped automatically. If the session has expired, you'll be prompted again.

**Headless runs:** Once a valid session is saved, you can run `npm run benchmark:headless` to skip the browser UI entirely.

> `playwright/.auth/` is gitignored — your session is never committed.

---

## Run scripts

| Script | Description |
|--------|-------------|
| `npm run benchmark` | Full benchmark with visible browser |
| `npm run benchmark:headless` | Headless run (requires saved session) |
| `npm run benchmark:custom` | Same as `benchmark`, use env vars for custom config |
| `npm run install:browsers` | Install the Playwright Chromium browser |

Any package manager works: replace `npm run` with `pnpm` or `yarn` as needed.

---

## Output

Reports are saved to `results/` (configurable via `outputDir`) after each run:

- `benchmark-{timestamp}.md` — Markdown tables with search and pagination results
- `benchmark-{timestamp}.json` — Full machine-readable results including per-run timings and config snapshot

### Comparing runs

The JSON format is designed for scripted comparison. Example with `jq`:

```bash
# Compare overall avg TTFB across two runs
jq '.summary.overallAvgTtfb' results/benchmark-*.json

# Show avg TTFB per term for the latest run
jq '.results[] | {term: .term, avg: .avgTtfb}' results/benchmark-2026-*.json | tail -1
```

---

## How it works

1. **Auth setup** (`tests/auth.setup.ts`): Validates or creates a browser session via the paperless login page. Saves session state for reuse.

2. **Search benchmark** (`tests/search-benchmark.spec.ts`): For each search term:
   - Navigates to the document list page (`/documents`)
   - Types the term into the search combobox (uses "Title & content" mode by default, which sends `text=` to the API)
   - Intercepts the `/api/documents/?text=...` response using Playwright's response event
   - Measures TTFB via `response.request().timing()` (wall-clock fallback if unavailable)
   - Repeats for `runsPerTerm` runs, then computes avg/min/max
   - If results exceed `pageSize`, benchmarks additional pages

3. **Reports** (`utils/reporter.ts`): Writes Markdown and JSON to `outputDir`.

### TTFB definition

TTFB here is `responseStart - requestStart` from Playwright's resource timing API — the time from when the HTTP request was sent to when the first byte of the response was received. This is the server-side processing time, excluding DNS and connection setup.

---

## Customising login detection

If your instance uses a non-standard route for the dashboard (e.g. a reverse proxy that changes URLs), set `loginDetectionSelector` in `settings.json` to a CSS selector for an element that only appears after successful login:

```json
{
  "loginDetectionSelector": "app-dashboard"
}
```

---

## Contributing new test scenarios

The `tests/` and `utils/` directories are structured to make new scenarios straightforward to add:

- Add a new `*.spec.ts` file in `tests/` that imports `getConfig()` and `writeReports()`
- Use the `captureSearchResponse` / `capturePaginationResponse` pattern in the existing spec as a template
- Add the new spec's `testMatch` pattern to a new project in `playwright.config.ts`

---

## Troubleshooting

**"Timeout waiting for search API response"**
The search combobox may use a debounce before firing the API request. Try increasing the `timeout` in `playwright.config.ts`, or check that `baseUrl` is correct.

**"Login not detected after Enter key pressed"**
Make sure you're on the dashboard page (URL contains `/dashboard`) before pressing Enter. If your instance uses a different URL, set `loginDetectionSelector` to a CSS selector for a post-login element.

**TTFB seems too low / zero**
Playwright's `response.request().timing()` may return `-1` in some configurations. The benchmark falls back to wall-clock timing in that case, which includes browser processing overhead. Results should still be comparable across runs.

**Session keeps expiring**
Paperless-ngx session length is configured server-side. If sessions expire between runs, re-run the benchmark with a visible browser to re-authenticate.
