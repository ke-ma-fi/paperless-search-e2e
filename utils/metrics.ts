export interface RunResult {
  ttfbMs: number
  resultCount: number | null
}

export interface PaginationResult {
  page: number
  ttfbMs: number
}

export interface TermMetrics {
  term: string
  runs: RunResult[]
  avgTtfb: number
  minTtfb: number
  maxTtfb: number
  resultCount: number
  paginationResults: PaginationResult[]
}

export interface BenchmarkSummary {
  overallAvgTtfb: number
  fastest: { term: string; ttfbMs: number } | null
  slowest: { term: string; ttfbMs: number } | null
}

export function computeStats(runs: RunResult[]): {
  avg: number
  min: number
  max: number
} {
  const times = runs.map((r) => r.ttfbMs)
  return {
    avg: Math.round(times.reduce((a, b) => a + b, 0) / times.length),
    min: Math.min(...times),
    max: Math.max(...times),
  }
}

export function computeSummary(results: TermMetrics[]): BenchmarkSummary {
  if (results.length === 0) {
    return { overallAvgTtfb: 0, fastest: null, slowest: null }
  }

  const allAvgs = results.map((r) => r.avgTtfb)
  const overallAvgTtfb = Math.round(
    allAvgs.reduce((a, b) => a + b, 0) / allAvgs.length
  )

  const fastest = results.reduce((best, r) =>
    r.minTtfb < best.minTtfb ? r : best
  )
  const slowest = results.reduce((worst, r) =>
    r.maxTtfb > worst.maxTtfb ? r : worst
  )

  return {
    overallAvgTtfb,
    fastest: { term: fastest.term, ttfbMs: fastest.minTtfb },
    slowest: { term: slowest.term, ttfbMs: slowest.maxTtfb },
  }
}
