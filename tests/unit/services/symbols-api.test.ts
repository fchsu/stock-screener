import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  parseTwseStockDayAll,
  parseWikipediaConstituentsHtml,
  resetSymbolsMemoryCache,
  GET,
} from '@/app/api/symbols/route'

describe('/api/symbols route & parsers', () => {
  beforeEach(() => {
    resetSymbolsMemoryCache()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('parses all TWSE stocks regardless of TradeVolume (including low-volume stocks)', () => {
    const rawTwse = [
      { Code: '2330', Name: '台積電', TradeVolume: '35,000,000' },
      { Code: '3008', Name: '大立光', TradeVolume: '120,000' }, // 成交量未滿 100 萬股仍須保留
    ]
    const parsed = parseTwseStockDayAll(rawTwse)
    expect(parsed).toEqual([
      { symbol: '2330.TW', name: '台積電', market: 'TWSE' },
      { symbol: '3008.TW', name: '大立光', market: 'TWSE' },
    ])
  })

  it('parses Wikipedia S&P constituent HTML table and normalizes dot tickers to hyphen', () => {
    const sampleHtml = `
      <table class="wikitable sortable">
        <thead>
          <tr><th>Symbol</th><th>Security</th><th>GICS Sector</th></tr>
        </thead>
        <tbody>
          <tr><td><a href="/wiki/Apple">AAPL</a></td><td><a href="/wiki/Apple_Inc.">Apple Inc.</a></td><td>Information Technology</td></tr>
          <tr><td>BRK.B</td><td>Berkshire Hathaway</td><td>Financials</td></tr>
        </tbody>
      </table>
    `
    const parsed = parseWikipediaConstituentsHtml(sampleHtml)
    expect(parsed).toEqual([
      { symbol: 'AAPL', name: 'Apple Inc.', market: 'US' },
      { symbol: 'BRK-B', name: 'Berkshire Hathaway', market: 'US' },
    ])
  })

  it('returns merged TWSE + US symbols with 24h CDN Cache-Control header and falls back gracefully on network failure', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network offline'))

    const res = await GET()
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe(
      'public, s-maxage=86400, stale-while-revalidate=604800'
    )

    const json = await res.json()
    expect(Array.isArray(json.symbols)).toBe(true)
    expect(json.symbols.some((s: { symbol: string }) => s.symbol === '2330.TW')).toBe(true)
    expect(json.symbols.some((s: { symbol: string }) => s.symbol === 'AAPL')).toBe(true)
  })
})
