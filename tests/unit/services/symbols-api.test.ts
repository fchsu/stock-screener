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

  it('parses Wikipedia S&P constituent HTML table, strips footnote [1] refs, and normalizes dot tickers to hyphen', () => {
    const sampleHtml = `
      <table class="wikitable sortable">
        <thead>
          <tr><th>Symbol<sup class="reference">[1]</sup></th><th>Security</th><th>GICS Sector</th></tr>
        </thead>
        <tbody>
          <tr><td><a href="/wiki/Apple">AAPL</a><sup class="reference">[note 1]</sup></td><td><a href="/wiki/Apple_Inc.">Apple Inc.</a></td><td>Information Technology</td></tr>
          <tr><th scope="row">BRK.B</th><td>Berkshire Hathaway</td><td>Financials</td></tr>
        </tbody>
      </table>
    `
    const parsed = parseWikipediaConstituentsHtml(sampleHtml)
    expect(parsed).toEqual([
      { symbol: 'AAPL', name: 'Apple Inc.', market: 'US' },
      { symbol: 'BRK-B', name: 'Berkshire Hathaway', market: 'US' },
    ])
  })

  it('uses short 60s Cache-Control on partial/fallback network failure and 24h Cache-Control when both TWSE and US succeed with AbortSignal timeout', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network offline'))

    const fallbackRes = await GET()
    expect(fallbackRes.status).toBe(200)
    // 當外部來源失敗降級時，使用 60 秒短快取避免 24 小時快取污染
    expect(fallbackRes.headers.get('Cache-Control')).toBe(
      'public, s-maxage=60, stale-while-revalidate=300'
    )
    expect(fetchSpy.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({
        signal: expect.any(AbortSignal),
      })
    )

    const fallbackJson = await fallbackRes.json()
    expect(fallbackJson.symbols.some((s: { symbol: string }) => s.symbol === '2330.TW')).toBe(true)
    expect(fallbackJson.symbols.some((s: { symbol: string }) => s.symbol === 'AAPL')).toBe(true)

    // 當 TWSE 與 Wikipedia 皆成功回傳時，套用 24 小時 CDN 快取
    fetchSpy.mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('twse.com.tw')) {
        return new Response(JSON.stringify([{ Code: '2330', Name: '台積電' }]), { status: 200 })
      }
      return new Response(
        '<table><tr><th>Symbol</th><th>Security</th></tr><tr><td>AAPL</td><td>Apple Inc.</td></tr></table>',
        { status: 200 }
      )
    })

    const fullRes = await GET()
    expect(fullRes.headers.get('Cache-Control')).toBe(
      'public, s-maxage=86400, stale-while-revalidate=604800'
    )
  })
})
