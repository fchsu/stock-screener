import type { SearchableSymbol, StockAsset } from './types'
import { buildTradingViewUrl } from './watchlist-utils'

export const MAX_SEARCH_RESULTS = 20

export function normalizeSearchQuery(query: string): string {
  return query.trim().toLowerCase()
}

export function mergeSymbolPools(
  baseSymbols: SearchableSymbol[],
  extraAssets?: Array<Pick<StockAsset, 'symbol' | 'name' | 'market'>>
): SearchableSymbol[] {
  const map = new Map<string, SearchableSymbol>()

  for (const item of baseSymbols) {
    if (!item.symbol) continue
    map.set(item.symbol.toUpperCase(), {
      symbol: item.symbol,
      name: item.name || item.symbol,
      market: item.market,
    })
  }

  if (extraAssets) {
    for (const asset of extraAssets) {
      if (!asset.symbol) continue
      const key = asset.symbol.toUpperCase()
      if (!map.has(key)) {
        map.set(key, {
          symbol: asset.symbol,
          name: asset.name || asset.symbol,
          market: asset.market,
        })
      }
    }
  }

  return Array.from(map.values())
}

export function searchSymbols(
  pool: SearchableSymbol[],
  query: string,
  limit: number = MAX_SEARCH_RESULTS
): SearchableSymbol[] {
  const q = normalizeSearchQuery(query)
  if (!q) return []

  const qHyphen = q.replace(/\./g, '-')
  const qBase = q.replace(/\.tw$/i, '')
  const hasBase = qBase.length > 0

  const scored: Array<{ item: SearchableSymbol; score: number }> = []

  for (const item of pool) {
    const symbolLower = item.symbol.toLowerCase()
    const rawCode = item.symbol.replace(/\.TW$/i, '').toLowerCase()
    const nameLower = item.name.toLowerCase()

    let score = 0
    if ((hasBase && rawCode === qBase) || symbolLower === q || symbolLower === qHyphen) {
      score = 100
    } else if (
      (hasBase && rawCode.startsWith(qBase)) ||
      symbolLower.startsWith(q) ||
      symbolLower.startsWith(qHyphen)
    ) {
      score = 80
    } else if (nameLower.startsWith(q)) {
      score = 60
    } else if (
      nameLower.includes(q) ||
      (hasBase && rawCode.includes(qBase)) ||
      symbolLower.includes(q) ||
      symbolLower.includes(qHyphen)
    ) {
      score = 40
    }

    if (score > 0) {
      scored.push({ item, score })
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    if (a.item.symbol.length !== b.item.symbol.length) {
      return a.item.symbol.length - b.item.symbol.length
    }
    return a.item.symbol.localeCompare(b.item.symbol)
  })

  return scored.slice(0, limit).map((entry) => entry.item)
}

export function toStockAssetFromSearch(
  item: SearchableSymbol,
  existingAssets?: StockAsset[]
): StockAsset {
  if (existingAssets && existingAssets.length > 0) {
    const found = existingAssets.find((a) => a.symbol.toUpperCase() === item.symbol.toUpperCase())
    if (found) {
      return found
    }
  }

  return {
    symbol: item.symbol,
    name: item.name,
    market: item.market,
    matchLevel: 'search',
    tradingViewUrl: buildTradingViewUrl(item.symbol, item.market),
  }
}
