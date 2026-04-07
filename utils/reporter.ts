import * as fs from 'fs'
import * as path from 'path'
import { BenchmarkConfig } from './config'
import { BenchmarkSummary, PaginationResult, TermMetrics, computeSummary } from './metrics'

export interface BenchmarkReport {
  timestamp: string
  config: BenchmarkConfig
  results: TermMetrics[]
  summary: BenchmarkSummary
}

export function writeReports(
  results: TermMetrics[],
  config: BenchmarkConfig
): void {
  // Resolve outputDir relative to the e2e/ directory (one level up from utils/)
  const outputDir = path.resolve(__dirname, '..', config.outputDir)

  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true })
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
  const summary = computeSummary(results)

  const report: BenchmarkReport = {
    timestamp: new Date().toISOString(),
    config,
    results,
    summary,
  }

  const jsonPath = path.join(outputDir, `benchmark-${timestamp}.json`)
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), 'utf-8')

  const mdPath = path.join(outputDir, `benchmark-${timestamp}.md`)
  fs.writeFileSync(mdPath, buildMarkdown(report), 'utf-8')

  console.log('\n' + '─'.repeat(60))
  console.log(`[benchmark] Reports saved:`)
  console.log(`  Markdown: ${mdPath}`)
  console.log(`  JSON:     ${jsonPath}`)
  console.log('─'.repeat(60))
}

function buildMarkdown(report: BenchmarkReport): string {
  const lines: string[] = []
  const { config, results, summary, timestamp } = report

  lines.push('# paperless-ngx Search Benchmark')
  lines.push('')
  lines.push(`**Date:** ${timestamp}`)
  lines.push(`**Instance:** ${config.baseUrl}`)
  lines.push(`**Runs per term:** ${config.runsPerTerm}`)
  lines.push(`**Warmup:** ${config.warmup ? 'yes' : 'no'}`)
  lines.push('')

  // Search performance table
  lines.push('## Search Performance')
  lines.push('')
  lines.push('| Term | Avg TTFB | Min | Max | Results |')
  lines.push('|------|----------|-----|-----|---------|')
  for (const r of results) {
    const count = r.resultCount != null ? String(r.resultCount) : 'N/A'
    lines.push(
      `| \`${r.term}\` | ${r.avgTtfb}ms | ${r.minTtfb}ms | ${r.maxTtfb}ms | ${count} |`
    )
  }
  lines.push('')

  // Pagination table (only terms that had pagination data)
  const withPagination = results.filter((r) => r.paginationResults.length > 0)
  if (withPagination.length > 0) {
    // Find the max page number across all terms to build the header
    const maxPage = Math.max(
      ...withPagination.flatMap((r) => r.paginationResults.map((p) => p.page))
    )
    const pageHeaders = Array.from(
      { length: maxPage - 1 },
      (_, i) => `Page ${i + 2}`
    )

    lines.push('## Pagination Performance')
    lines.push('')
    lines.push(`| Term | ${pageHeaders.join(' | ')} | Avg |`)
    lines.push(`|------|${pageHeaders.map(() => '---').join('|')}|-----|`)

    for (const r of withPagination) {
      const pageMap = new Map<number, number>(
        r.paginationResults.map((p) => [p.page, p.ttfbMs])
      )
      const pageCells = Array.from({ length: maxPage - 1 }, (_, i) => {
        const ttfb = pageMap.get(i + 2)
        return ttfb != null ? `${ttfb}ms` : '-'
      })
      const avg = Math.round(
        r.paginationResults.reduce((s, p) => s + p.ttfbMs, 0) /
          r.paginationResults.length
      )
      lines.push(`| \`${r.term}\` | ${pageCells.join(' | ')} | ${avg}ms |`)
    }
    lines.push('')
  }

  // Summary
  lines.push('## Summary')
  lines.push('')
  lines.push(`- **Overall avg TTFB:** ${summary.overallAvgTtfb}ms`)
  if (summary.fastest) {
    lines.push(
      `- **Fastest:** \`${summary.fastest.term}\` at ${summary.fastest.ttfbMs}ms`
    )
  }
  if (summary.slowest) {
    lines.push(
      `- **Slowest:** \`${summary.slowest.term}\` at ${summary.slowest.ttfbMs}ms`
    )
  }

  // Per-term run details (collapsible)
  lines.push('')
  lines.push('<details>')
  lines.push('<summary>Per-run details</summary>')
  lines.push('')
  for (const r of results) {
    lines.push(`### \`${r.term}\``)
    lines.push('')
    lines.push('| Run | TTFB |')
    lines.push('|-----|------|')
    r.runs.forEach((run, i) => {
      lines.push(`| ${i + 1} | ${run.ttfbMs}ms |`)
    })
    lines.push('')
  }
  lines.push('</details>')

  return lines.join('\n')
}
