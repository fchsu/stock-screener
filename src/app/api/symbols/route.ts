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

const WIKIPEDIA_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

const FETCH_TIMEOUT_MS = 8000
const CACHE_TTL_MS = 1000 * 60 * 60 * 24 // 24 小時記憶體快取
const FULL_CACHE_HEADER = 'public, s-maxage=86400, stale-while-revalidate=604800'
const FALLBACK_CACHE_HEADER = 'public, s-maxage=60, stale-while-revalidate=300'

let memoryCache: { expiresAt: number; symbols: SearchableSymbol[] } | null = null

export function resetSymbolsMemoryCache(): void {
  memoryCache = null
}

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/\[[^\]]*\]/g, '')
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
      const cellRegex = /<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi
      let cellMatch: RegExpExecArray | null
      while ((cellMatch = cellRegex.exec(rows[i])) !== null) {
        cells.push(stripHtmlTags(cellMatch[1]))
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
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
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
          headers: { 'User-Agent': WIKIPEDIA_USER_AGENT },
          cache: 'no-store',
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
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
          'Cache-Control': FULL_CACHE_HEADER,
        },
      }
    )
  }

  const [twseSymbols, usSymbols] = await Promise.all([fetchTwseAllSymbols(), fetchSp1500Symbols()])

  const fallback = fallbackSymbolsJson as SearchableSymbol[]
  const merged = mergeSymbolPools([...twseSymbols, ...usSymbols], fallback)
  const isComplete = twseSymbols.length > 0 && usSymbols.length > 0

  if (isComplete) {
    memoryCache = {
      expiresAt: Date.now() + CACHE_TTL_MS,
      symbols: merged,
    }
  }

  return NextResponse.json(
    { symbols: merged },
    {
      status: 200,
      headers: {
        // 雙市場皆成功抓取時快取 24 小時；若有外部來源失敗降級則僅快取 60 秒避免快取污染
        'Cache-Control': isComplete ? FULL_CACHE_HEADER : FALLBACK_CACHE_HEADER,
      },
    }
  )
}
