import { describe, it, expect } from 'vitest'
import {
  MAX_SEARCH_RESULTS,
  normalizeSearchQuery,
  mergeSymbolPools,
  searchSymbols,
  toStockAssetFromSearch,
} from '@/lib/symbol-search'
import type { SearchableSymbol, StockAsset } from '@/lib/types'

const samplePool: SearchableSymbol[] = [
  { symbol: '2330.TW', name: '台積電', market: 'TWSE' },
  { symbol: '2331.TW', name: '精英', market: 'TWSE' },
  { symbol: '2332.TW', name: '友訊', market: 'TWSE' },
  { symbol: '2454.TW', name: '聯發科', market: 'TWSE' },
  { symbol: '3008.TW', name: '大立光', market: 'TWSE' },
  { symbol: 'AAPL', name: 'Apple Inc.', market: 'US' },
  { symbol: 'NVDA', name: 'NVIDIA Corporation', market: 'US' },
  { symbol: 'BRK-B', name: 'Berkshire Hathaway Inc.', market: 'US' },
  { symbol: 'AMD', name: 'Advanced Micro Devices, Inc.', market: 'US' },
]

describe('symbol-search utilities', () => {
  it('ranks exact code match (with or without .TW, and dot-to-hyphen US tickers) first, then prefix, then substring', () => {
    expect(MAX_SEARCH_RESULTS).toBe(20)
    expect(normalizeSearchQuery('  2330  ')).toBe('2330')

    // 輸入 2330 時，2330.TW 必須排第一
    const twExact = searchSymbols(samplePool, '2330')
    expect(twExact[0].symbol).toBe('2330.TW')

    // 輸入 233 時，代號前綴吻合的 2330.TW, 2331.TW, 2332.TW 全部排在最前面
    const twPrefix = searchSymbols(samplePool, '233')
    expect(twPrefix.map((s) => s.symbol)).toEqual(['2330.TW', '2331.TW', '2332.TW'])

    // 輸入中文名稱關鍵字「台積」或「發科」
    expect(searchSymbols(samplePool, '台積')[0].symbol).toBe('2330.TW')
    expect(searchSymbols(samplePool, '發科')[0].symbol).toBe('2454.TW')

    // 輸入英文名稱或 BRK.B (自動正規化點號為連字號比對)
    expect(searchSymbols(samplePool, 'apple')[0].symbol).toBe('AAPL')
    expect(searchSymbols(samplePool, 'brk.b')[0].symbol).toBe('BRK-B')

    // 輸入 2330.t（準備輸入 2330.TW 的中間狀態）或 .tw 時，只應匹配台股而非美股
    expect(searchSymbols(samplePool, '2330.t').map((s) => s.symbol)).toEqual(['2330.TW'])
    const dotTwResults = searchSymbols(samplePool, '.tw')
    expect(dotTwResults.length).toBeGreaterThan(0)
    expect(dotTwResults.every((s) => s.symbol.endsWith('.TW'))).toBe(true)
  })

  it('deduplicates and merges extra assets into symbol pool and caps search results at limit', () => {
    const merged = mergeSymbolPools(samplePool, [
      { symbol: '2330.TW', name: '台積電', market: 'TWSE' },
      { symbol: '6669.TW', name: '緯穎', market: 'TWSE' },
    ])
    expect(merged.filter((s) => s.symbol === '2330.TW')).toHaveLength(1)
    expect(merged.find((s) => s.symbol === '6669.TW')?.name).toBe('緯穎')

    const largePool: SearchableSymbol[] = Array.from({ length: 35 }, (_, i) => ({
      symbol: `10${String(i).padStart(2, '0')}.TW`,
      name: `測試股${i}`,
      market: 'TWSE',
    }))
    expect(searchSymbols(largePool, '10')).toHaveLength(20)
  })

  it('preserves existing screened StockAsset metadata when matched, or builds a search StockAsset otherwise', () => {
    const existingAssets: StockAsset[] = [
      {
        symbol: '2330.TW',
        name: '台積電',
        market: 'TWSE',
        matchLevel: 'strict',
        tradingViewUrl: 'https://tw.tradingview.com/chart/eEagIIPe/?symbol=TWSE:2330',
        tradingDate: '2026-11-17',
      },
    ]

    // 已在當日中選清單內：保留 strict 與 tradingDate
    const matched = toStockAssetFromSearch(
      { symbol: '2330.TW', name: '台積電', market: 'TWSE' },
      existingAssets
    )
    expect(matched.matchLevel).toBe('strict')
    expect(matched.tradingDate).toBe('2026-11-17')

    // 不在當日中選清單內：建立 matchLevel = 'search'
    const searched = toStockAssetFromSearch(
      { symbol: '3008.TW', name: '大立光', market: 'TWSE' },
      existingAssets
    )
    expect(searched).toEqual({
      symbol: '3008.TW',
      name: '大立光',
      market: 'TWSE',
      matchLevel: 'search',
      tradingViewUrl: 'https://tw.tradingview.com/chart/eEagIIPe/?symbol=TWSE:3008',
    })
  })
})
