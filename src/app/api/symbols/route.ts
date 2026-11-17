import { NextResponse } from 'next/server'
import fallbackSymbolsJson from '@/data/fallback-symbols.json'
import { mergeSymbolPools } from '@/lib/symbol-search'
import type { SearchableSymbol } from '@/lib/types'

const TWSE_OPENAPI_URL = 'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL'
const WIKIPEDIA_SP1500_URLS = [
  'https://en.wikipedia.org/wiki/List_of_S%26P_500_companies',
  'https://en.wikipedia.org/wiki/List_of_S%26P_400_companies',
  'https://en.wikipedia.org/wiki/List_of_S%26P_600_companies',
]

const CACHE_TTL_MS = 1000 * 60 * 60 * 24 // 24 小時記憶體快取
let memoryCache: { expiresAt: number; symbols: SearchableSymbol[] } | null = null

export function resetSymbolsMemoryCache(): void {
  memoryCache = null
}

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ')
    .trim()
}

export function parseTwseStockDayAll(data: unknown): SearchableSymbol[] {
  if (!Array.isArray(data)) return []
  const results: SearchableSymbol[] = []

  for (const row of data) {
    if (!row || typeof row !== 'object') continue
    const rec = row as Record<string, unknown>
    const code = typeof rec.Code === 'string' ? rec.Code.trim() : ''
    const name = typeof rec.Name === 'string' ? rec.Name.trim() : ''
    if (!code) continue
    results.push({
      symbol: `${code}.TW`,
      name: name || `${code}.TW`,
      market: 'TWSE',
    })
  }

  return results
}

export function parseWikipediaConstituentsHtml(html: string): SearchableSymbol[] {
  if (!html) return []
  const results: SearchableSymbol[] = []
  const tableRegex = /<table[\s\S]*?<\/table>/gi
  let tableMatch: RegExpExecArray | null

  while ((tableMatch = tableRegex.exec(html)) !== null) {
    const tableHtml = tableMatch[0]
    const trRegex = /<tr[\s\S]*?<\/tr>/gi
    const rows: string[] = []
    let trMatch: RegExpExecArray | null
    while ((trMatch = trRegex.exec(tableHtml)) !== null) {
      rows.push(trMatch[0])
    }
    if (rows.length < 2) continue

    // 解析表頭，找出 Symbol 與 Security/Company 欄位索引
    const headerCells: string[] = []
    const thRegex = /<th\b[^>]*>([\s\S]*?)<\/th>/gi
    let thMatch: RegExpExecArray | null
    while ((thMatch = thRegex.exec(rows[0])) !== null) {
      headerCells.push(stripHtmlTags(thMatch[1]).toLowerCase())
    }

    const symbolColIdx = headerCells.findIndex((h) =>
      ['symbol', 'ticker symbol', 'ticker'].includes(h)
    )
    if (symbolColIdx === -1) continue

    const nameColIdx = headerCells.findIndex((h) =>
      ['security', 'company', 'company name'].includes(h)
    )

    for (let i = 1; i < rows.length; i++) {
      const cells: string[] = []
      const tdRegex = /<td\b[^>]*>([\s\S]*?)<\/td>/gi
      let tdMatch: RegExpExecArray | null
      while ((tdMatch = tdRegex.exec(rows[i])) !== null) {
        cells.push(stripHtmlTags(tdMatch[1]))
      }

      if (cells.length <= symbolColIdx) continue
      const rawTicker = cells[symbolColIdx]
      if (!rawTicker || rawTicker.startsWith('—')) continue

      const symbol = rawTicker.replace(/\./g, '-').toUpperCase()
      const name = nameColIdx !== -1 && cells[nameColIdx] ? cells[nameColIdx] : symbol

      results.push({
        symbol,
        name,
        market: 'US',
      })
    }
    break
  }

  return results
}

async function fetchTwseAllSymbols(): Promise<SearchableSymbol[]> {
  try {
    const res = await fetch(TWSE_OPENAPI_URL, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      cache: 'no-store',
    })
    if (!res.ok) return []
    const json = await res.json()
    return parseTwseStockDayAll(json)
  } catch {
    return []
  }
}

async function fetchSp1500Symbols(): Promise<SearchableSymbol[]> {
  const lists = await Promise.all(
    WIKIPEDIA_SP1500_URLS.map(async (url) => {
      try {
        const res = await fetch(url, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          cache: 'no-store',
        })
        if (!res.ok) return []
        const html = await res.text()
        return parseWikipediaConstituentsHtml(html)
      } catch {
        return []
      }
    })
  )
  return lists.flat()
}

export async function GET() {
  if (memoryCache && memoryCache.expiresAt > Date.now()) {
    return NextResponse.json(
      { symbols: memoryCache.symbols },
      {
        status: 200,
        headers: {
          'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800',
        },
      }
    )
  }

  const [twseSymbols, usSymbols] = await Promise.all([fetchTwseAllSymbols(), fetchSp1500Symbols()])

  const fallback = fallbackSymbolsJson as SearchableSymbol[]
  const merged = mergeSymbolPools([...twseSymbols, ...usSymbols], fallback)

  memoryCache = {
    expiresAt: Date.now() + CACHE_TTL_MS,
    symbols: merged,
  }

  return NextResponse.json(
    { symbols: merged },
    {
      status: 200,
      headers: {
        // Vercel CDN 快取 24 小時，背景更新 7 天
        'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800',
      },
    }
  )
}
