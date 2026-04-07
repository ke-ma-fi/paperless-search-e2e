import * as fs from 'fs'
import * as path from 'path'

export interface BenchmarkConfig {
  baseUrl: string
  runsPerTerm: number
  warmup: boolean
  pageSize: number
  paginationDepth: number
  waitForNetworkIdle: boolean
  outputDir: string
  searchTerms: string[]
  loginDetectionSelector: string | null
  headless: boolean
}

const DEFAULTS: BenchmarkConfig = {
  baseUrl: 'http://localhost:8000',
  runsPerTerm: 3,
  warmup: true,
  pageSize: 50,
  paginationDepth: 3,
  waitForNetworkIdle: true,
  outputDir: 'results',
  searchTerms: ['invoice', '2024', 'contract'],
  loginDetectionSelector: null,
  headless: false,
}

function loadSettingsFile(configPath?: string): Partial<BenchmarkConfig> {
  // BENCHMARK_CONFIG env var can point to an alternate settings file
  const target =
    configPath ||
    process.env.BENCHMARK_CONFIG ||
    path.resolve(__dirname, '..', 'settings.json')

  if (!fs.existsSync(target)) {
    if (configPath || process.env.BENCHMARK_CONFIG) {
      // User explicitly pointed to a file that doesn't exist — warn loudly
      console.warn(`[benchmark] Config file not found: ${target}`)
    }
    return {}
  }

  try {
    const raw = fs.readFileSync(target, 'utf-8')
    return JSON.parse(raw) as Partial<BenchmarkConfig>
  } catch (e) {
    console.error(`[benchmark] Failed to parse config file ${target}:`, e)
    return {}
  }
}

function parseEnvOverrides(): Partial<BenchmarkConfig> {
  const overrides: Partial<BenchmarkConfig> = {}

  if (process.env.BENCHMARK_URL) {
    overrides.baseUrl = process.env.BENCHMARK_URL
  }
  if (process.env.BENCHMARK_RUNS) {
    const n = parseInt(process.env.BENCHMARK_RUNS, 10)
    if (!isNaN(n) && n > 0) overrides.runsPerTerm = n
  }
  if (process.env.BENCHMARK_TERMS) {
    overrides.searchTerms = process.env.BENCHMARK_TERMS.split(',').map((t) =>
      t.trim()
    )
  }
  if (process.env.BENCHMARK_HEADLESS !== undefined) {
    overrides.headless = process.env.BENCHMARK_HEADLESS === 'true'
  }
  if (process.env.BENCHMARK_OUTPUT) {
    overrides.outputDir = process.env.BENCHMARK_OUTPUT
  }

  return overrides
}

// Singleton — loaded once, reused by all test files in the same worker
let _config: BenchmarkConfig | null = null

export function getConfig(): BenchmarkConfig {
  if (_config) return _config

  const fileSettings = loadSettingsFile()
  const envOverrides = parseEnvOverrides()

  _config = { ...DEFAULTS, ...fileSettings, ...envOverrides }
  return _config
}
