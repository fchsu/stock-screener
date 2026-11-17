# 全市場與 S&P 1500 股票搜尋與加入觀察清單 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在前端頂部新增支援 `⌘K` / `Ctrl+K` 快捷鍵的台股全市場（TWSE 不限成交量）與美股 S&P 1500 成分股即時搜尋框，點選搜尋結果即可在右側檢視 K 線圖（即使當日尚無篩選紀錄亦可檢視），並在 K 線圖頂部標題列直接提供「＋ 加入觀察清單」按鈕。

**Architecture:** 建立 `/api/symbols` 端點並行抓取 TWSE OpenAPI (`STOCK_DAY_ALL`) 全市場標的與 Wikipedia S&P Composite 1500 成分股表格，搭配 `Cache-Control: public, s-maxage=86400, stale-while-revalidate=604800` 與內建靜態 `fallback-symbols.json` 保底。前端透過 TanStack Query (`useMarketSymbols`, `staleTime: 24h`) 載入候選池並與當日篩選結果及觀察清單標的去重合併，在瀏覽器記憶體內執行四級權重排序搜尋；選取後將 `StockAsset` 交由 `StockList` 與 `StockChart` 渲染 K 線圖與頂部 `AddToWatchlistMenu`。

**Tech Stack:** Next.js 16 (App Router), React 19, TypeScript 5, TanStack Query v5, Tailwind CSS v4, Vitest + React Testing Library + MSW, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-17-stock-search-design.md`

## Global Constraints

- 零成本營運（`$0` 成本）：僅使用 TWSE OpenAPI 與 Wikipedia 免金鑰公開來源；嚴禁在每次打字時發送 API 請求，搜尋過濾必須 100% 在前端記憶體內完成。
- 候選股範圍：台股全市場（TWSE `STOCK_DAY_ALL` 全部代號，**不設成交量門檻**，代號格式 `<Code>.TW`）+ 美股 S&P Composite 1500（S&P 500 + 400 + 600，代號將 `.` 轉為 `-`）。
- 快取策略：`/api/symbols` 必須設定 `Cache-Control: public, s-maxage=86400, stale-while-revalidate=604800` 與 24 小時模組記憶體快取；前端 `useMarketSymbols` 設定 `staleTime: 1000 * 60 * 60 * 24`（24 小時）並以靜態 `fallback-symbols.json` 作為初始／降級資料。
- 搜尋結果上限与排序：單次最多回傳 `20` 筆（`MAX_SEARCH_RESULTS = 20`），依「代號完全吻合 > 代號前綴吻合 > 名稱前綴吻合 > 子字串包含吻合」四級權重排序。
- 全天候可看圖：即使當日 `screening_results` 為空（如 15:15 排程前或假日休市），只要使用者從搜尋框選取了股票，必須立即渲染 `StockChart` 顯示該股 K 線圖，不可被空白狀態頁擋住。
- 程式碼風格：遵守 `.prettierrc`（無分號、單引號、行寬 100）與台灣正體中文（`zh-TW`）規範。

## Review Focus

1. **台股無 `.TW` 後綴搜尋與美股 `.` 轉 `-` 代號搜尋**：使用者輸入 `2330` 必須被視為與 `2330.TW`「代號完全吻合（權重最高）」；使用者輸入 `BRK.B` 或 `brk-b` 都能匹配 `BRK-B`。
2. **當日尚未執行篩選（`data = []`）時搜尋看圖**：`StockList.tsx` 原本在 `!data || data.length === 0` 時會整頁提前 return「本日尚未執行篩選」而隱藏右側圖表區；當有搜尋選取的標的（`searchedStock != null`）時，必須進入雙欄檢視佈局（左側顯示尚未篩選提示，右側正常渲染搜尋標的之 `StockChart`）。
3. **搜尋選中當日已中選標的之屬性保留**：若使用者搜尋 `2330` 而 `2330.TW` 正好在當日篩選結果中（例如 `matchLevel: 'strict'`），必須保留其 `🎯 標準圖`（或 `🌊 慣性改變`）標籤與 `tradingDate`，而非覆蓋為 `🔍 搜尋標的`。
4. **搜尋框鍵盤事件與全局快捷鍵隔離**：在頂部搜尋框輸入 `1`、`2`、`3`（如 `2330`、`1101`）或按上下方向鍵瀏覽搜尋建議時，不可觸發 `StockList` 切換 60K/日K/週K 或切換左側列表選股。
5. **外部 API 失敗或 HTML 結構變動時的優雅降級**：當 TWSE OpenAPI 或 Wikipedia 請求逾時／回傳非預期格式時，`/api/symbols` 不得拋出 500，必須自動回退合併 `fallback-symbols.json` 並回傳 `200 OK`。

---

### Task 1: 搜尋型別定義、靜態 Fallback 候選池與搜尋排序純函式 (`symbol-search.ts`)

**Files:**

- Modify: `src/lib/database.types.ts`
- Modify: `src/lib/types.ts`
- Create: `src/data/fallback-symbols.json`
- Create: `src/lib/symbol-search.ts`
- Test: `tests/unit/services/symbol-search.test.ts`

**Interfaces:**

- Consumes: `MarketType`, `StockAsset` from `src/lib/types.ts`, `buildTradingViewUrl` from `src/lib/watchlist-utils.ts`
- Produces:
  - Type in `src/lib/database.types.ts` & re-exported in `src/lib/types.ts`:
    - `export type SearchableSymbol = { symbol: string; name: string; market: MarketType }`
  - JSON in `src/data/fallback-symbols.json`:
    - Array of `SearchableSymbol` covering representative TWSE stocks (including low/high volume stocks like `2330.TW` 台積電, `2317.TW` 鴻海, `2454.TW` 聯發科, `2014.TW` 中鴻, `3008.TW` 大立光, etc.) and US S&P 1500 stocks (`AAPL`, `NVDA`, `MSFT`, `AMZN`, `GOOGL`, `META`, `TSLA`, `BRK-B`, `AMD`, `AVGO`, `SMCI`, etc.).
  - Constants & Functions in `src/lib/symbol-search.ts`:
    - `export const MAX_SEARCH_RESULTS = 20`
    - `export function normalizeSearchQuery(query: string): string`
    - `export function mergeSymbolPools(baseSymbols: SearchableSymbol[], extraAssets?: Array<Pick<StockAsset, 'symbol' | 'name' | 'market'>>): SearchableSymbol[]`
    - `export function searchSymbols(pool: SearchableSymbol[], query: string, limit?: number): SearchableSymbol[]`
    - `export function toStockAssetFromSearch(item: SearchableSymbol, existingAssets?: StockAsset[]): StockAsset`

- [ ] **Step 1: Write the failing test in `tests/unit/services/symbol-search.test.ts`**

```typescript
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run tests/unit/services/symbol-search.test.ts`
Expected: FAIL with `Cannot find module '@/lib/symbol-search'`

- [ ] **Step 3: Update `src/lib/database.types.ts` & `src/lib/types.ts`, create `src/data/fallback-symbols.json`, and implement `src/lib/symbol-search.ts`**

1. Add `export type SearchableSymbol = { symbol: string; name: string; market: MarketType }` to `src/lib/database.types.ts` and re-export it in `src/lib/types.ts`.
2. Create `src/data/fallback-symbols.json` with representative TWSE and US S&P 1500 symbols.
3. Implement `src/lib/symbol-search.ts`:
   - In `searchSymbols`, normalize the query (trim, lowercase, and also prepare a dot-to-hyphen variant `qHyphen = q.replace(/\./g, '-')` and a stripped `.tw` variant `qBase = q.replace(/\.tw$/i, '')`).
   - Score each candidate `item`:
     - Tier 1 (`score = 100`): `rawCode === qBase` or `symbolLower === q` or `symbolLower === qHyphen` (where `rawCode` is `item.symbol.replace(/\.TW$/i, '').toLowerCase()`).
     - Tier 2 (`score = 80`): `rawCode.startsWith(qBase)` or `symbolLower.startsWith(qHyphen)`.
     - Tier 3 (`score = 60`): `nameLower.startsWith(q)`.
     - Tier 4 (`score = 40`): `nameLower.includes(q)` or `rawCode.includes(qBase)` or `symbolLower.includes(qHyphen)`.
   - Sort descending by `score`, then ascending by `item.symbol.length` and `item.symbol.localeCompare(b.symbol)`, and slice to `limit` (`MAX_SEARCH_RESULTS = 20`).

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run tests/unit/services/symbol-search.test.ts`
Expected: PASS (3 passed)

---

### Task 2: 全市場與 S&P 1500 候選股 API 端點 (`/api/symbols/route.ts`) 與前端快取 Hook (`queries.ts`)

**Files:**

- Create: `src/app/api/symbols/route.ts`
- Modify: `src/services/queries.ts`
- Modify: `tests/unit/msw/handlers.ts`
- Test: `tests/unit/services/symbols-api.test.ts`

**Interfaces:**

- Consumes: `SearchableSymbol` from `src/lib/types.ts`, `fallbackSymbols` from `src/data/fallback-symbols.json`, `mergeSymbolPools` from `src/lib/symbol-search.ts`
- Produces:
  - In `src/app/api/symbols/route.ts`:
    - `export function parseTwseStockDayAll(data: unknown): SearchableSymbol[]` (extracts all `{ Code, Name }` rows without any volume filter)
    - `export function parseWikipediaConstituentsHtml(html: string): SearchableSymbol[]` (extracts ticker and company name from Wikipedia S&P 500/400/600 HTML tables, replacing `.` with `-` in ticker)
    - `export function resetSymbolsMemoryCache(): void` (for unit testing)
    - `export async function GET(): Promise<Response>` returning `{ symbols: SearchableSymbol[] }` with header `Cache-Control: public, s-maxage=86400, stale-while-revalidate=604800`
  - In `src/services/queries.ts`:
    - `export const fetchMarketSymbols = async (): Promise<SearchableSymbol[]>`
    - `export const useMarketSymbols = () => UseQueryResult<SearchableSymbol[]>`

- [ ] **Step 1: Write the failing test in `tests/unit/services/symbols-api.test.ts`**

```typescript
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run tests/unit/services/symbols-api.test.ts`
Expected: FAIL with `Cannot find module '@/app/api/symbols/route'`

- [ ] **Step 3: Implement `src/app/api/symbols/route.ts`, add `useMarketSymbols` to `src/services/queries.ts`, and add `/api/symbols` handler to `tests/unit/msw/handlers.ts`**

1. Create `src/app/api/symbols/route.ts`:
   - `parseTwseStockDayAll(data: unknown): SearchableSymbol[]`: iterate array items, extract `Code` and `Name` strings, filter out empty codes, return `{ symbol: `${code}.TW`, name, market: 'TWSE' }`.
   - `parseWikipediaConstituentsHtml(html: string): SearchableSymbol[]`: locate `<table>` blocks whose `<th>` headers contain `Symbol` or `Ticker symbol` and `Security` or `Company`, parse each `<tr>`'s `<td>` cells (stripping HTML tags and decoding `&amp;` -> `&`), normalize `symbol = rawSymbol.replace(/\./g, '-')`, and return `{ symbol, name, market: 'US' }`.
   - `GET()`: check 24h module `memoryCache`; if expired, fetch TWSE (`https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL`) and Wikipedia S&P 500 / 400 / 600 URLs in parallel, merge with `fallbackSymbols` via `mergeSymbolPools`, store in `memoryCache`, and return `NextResponse.json({ symbols }, { status: 200, headers: { 'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800' } })`.
2. In `src/services/queries.ts`:
   - Add `fetchMarketSymbols` (fetches `/api/symbols`, falls back to `fallbackSymbols` on error) and `useMarketSymbols` (`useQuery` with `queryKey: ['marketSymbols']`, `staleTime: 1000 * 60 * 60 * 24`, `placeholderData: fallbackSymbols as SearchableSymbol[]`).
3. In `tests/unit/msw/handlers.ts`:
   - Add `http.get('*/api/symbols', ...)` returning `{ symbols: fallbackSymbols }`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run tests/unit/services/symbols-api.test.ts`
Expected: PASS (3 passed)

---

### Task 3: 頂部快捷股票搜尋框元件 (`StockSearchBar.tsx`)

**Files:**

- Create: `src/components/StockSearchBar.tsx`
- Test: `tests/unit/components/StockSearchBar.test.tsx`

**Interfaces:**

- Consumes: `SearchableSymbol` from `src/lib/types.ts`, `searchSymbols` from `src/lib/symbol-search.ts`
- Produces:
  - `export interface StockSearchBarProps`:
    - `symbols: SearchableSymbol[]`
    - `onSelectSymbol: (item: SearchableSymbol) => void`
    - `watchlistSymbols?: Set<string>` (optional set of symbols already in user's watchlists to show `★ 已收藏` badge)
  - `export default function StockSearchBar(props: StockSearchBarProps)`

- [ ] **Step 1: Write the failing test in `tests/unit/components/StockSearchBar.test.tsx`**

```typescript
import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import StockSearchBar from '@/components/StockSearchBar'
import type { SearchableSymbol } from '@/lib/types'

const sampleSymbols: SearchableSymbol[] = [
  { symbol: '2330.TW', name: '台積電', market: 'TWSE' },
  { symbol: '2317.TW', name: '鴻海', market: 'TWSE' },
  { symbol: '3008.TW', name: '大立光', market: 'TWSE' },
  { symbol: 'AAPL', name: 'Apple Inc.', market: 'US' },
  { symbol: 'NVDA', name: 'NVIDIA Corporation', market: 'US' },
]

describe('StockSearchBar', () => {
  it('focuses input on Ctrl+K / Cmd+K shortcut, filters TWSE and US stocks, and selects via click or keyboard ArrowDown + Enter', () => {
    const onSelectSymbol = vi.fn()
    render(
      <StockSearchBar
        symbols={sampleSymbols}
        onSelectSymbol={onSelectSymbol}
        watchlistSymbols={new Set(['2330.TW'])}
      />
    )

    const input = screen.getByRole('combobox', { name: /搜尋台股或美股/ })
    expect(input).not.toHaveFocus()

    // 按下 Ctrl+K 聚焦搜尋框
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    expect(input).toHaveFocus()

    // 輸入「23」應列出 2330.TW 與 2317.TW，且 2330.TW 顯示「★ 已收藏」
    fireEvent.change(input, { target: { value: '23' } })
    expect(screen.getByText('台積電')).toBeInTheDocument()
    expect(screen.getByText('鴻海')).toBeInTheDocument()
    expect(screen.getByText('★ 已收藏')).toBeInTheDocument()

    // 按 ArrowDown 切換至第 2 項（鴻海 2317.TW），按 Enter 選取
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(onSelectSymbol).toHaveBeenCalledWith({
      symbol: '2317.TW',
      name: '鴻海',
      market: 'TWSE',
    })
  })

  it('closes dropdown on Escape and shows empty state when no symbol matches', () => {
    const onSelectSymbol = vi.fn()
    render(<StockSearchBar symbols={sampleSymbols} onSelectSymbol={onSelectSymbol} />)

    const input = screen.getByRole('combobox', { name: /搜尋台股或美股/ })
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: 'ZZZZZ' } })

    expect(screen.getByText(/找不到符合的股票標的/)).toBeInTheDocument()

    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByText(/找不到符合的股票標的/)).not.toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run tests/unit/components/StockSearchBar.test.tsx`
Expected: FAIL with `Cannot find module '@/components/StockSearchBar'`

- [ ] **Step 3: Implement `src/components/StockSearchBar.tsx`**

Implement `StockSearchBar`:

- Render `<input role="combobox" aria-label="搜尋台股或美股" placeholder="搜尋台股 / 美股代號或名稱 (⌘K)..." />`.
- Listen for `window` `keydown` (`(e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k'`) to focus the input.
- When `query.trim().length > 0` and dropdown `isOpen` is true, compute `results = searchSymbols(symbols, query, 20)` and render a dropdown list (`role="listbox"`).
- Support `ArrowDown`, `ArrowUp`, `Enter`, and `Escape` on the input, plus mouse click on any option (`role="option"`), calling `onSelectSymbol(item)`, clearing `query`, and closing the dropdown.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run tests/unit/components/StockSearchBar.test.tsx`
Expected: PASS (2 passed)

---

### Task 4: K 線圖頂部加入觀察清單按鈕與搜尋標的檢視整合 (`StockChart.tsx`, `StockList.tsx`, `ScreenerDashboard.tsx`)

**Files:**

- Modify: `src/components/StockChart.tsx`
- Modify: `src/components/StockList.tsx`
- Modify: `src/components/ScreenerDashboard.tsx`
- Modify: `tests/unit/components/StockChart.test.tsx`
- Modify: `tests/unit/components/StockList.test.tsx`

**Interfaces:**

- Consumes: `StockSearchBar`, `AddToWatchlistMenu`, `useMarketSymbols`, `mergeSymbolPools`, `toStockAssetFromSearch`, `SearchableSymbol`, `WatchlistWithDetails`
- Produces:
  - Updated `StockChartProps` in `src/components/StockChart.tsx`:
    - `watchlists?: WatchlistWithDetails[]`
    - `onAddToWatchlist?: (watchlistId: string, stock: StockAsset) => void`
    - `onCreateWatchlistAndAdd?: (watchlistName: string, stock: StockAsset) => void`
  - Updated `StockList` props in `src/components/StockList.tsx`:
    - `searchedStock?: StockAsset | null`
    - `onClearSearchedStock?: () => void`

- [ ] **Step 1: Add failing test cases in `tests/unit/components/StockChart.test.tsx` and `tests/unit/components/StockList.test.tsx`**

1. In `tests/unit/components/StockChart.test.tsx`, add a test verifying:
   - When `stock.matchLevel === 'search'`, the badge displays `🔍 搜尋標的`.
   - When `user` is logged in and `watchlists` + `onAddToWatchlist` are passed to `StockChart`, the top header renders the `AddToWatchlistMenu` button (`加入觀察清單：${stock.name}`) and clicking a watchlist item calls `onAddToWatchlist(watchlistId, stock)`.
2. In `tests/unit/components/StockList.test.tsx`, add a test verifying:
   - When `searchedStock` is passed (e.g., `{ symbol: '3008.TW', name: '大立光', market: 'TWSE', matchLevel: 'search', tradingViewUrl: '...' }`), even if `useScreeningResult` returns empty `data: []` on today (`本日尚未執行篩選`), `StockList` still renders the `StockChart` for `3008.TW` (`大立光`) and allows adding it to a watchlist from the chart header.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm vitest run tests/unit/components/StockChart.test.tsx tests/unit/components/StockList.test.tsx`
Expected: FAIL (missing `🔍 搜尋標的` badge, missing `AddToWatchlistMenu` in `StockChart`, and `StockList` hiding chart when `data` is empty)

- [ ] **Step 3: Update `src/components/StockChart.tsx`, `src/components/StockList.tsx`, and `src/components/ScreenerDashboard.tsx`**

1. In `src/components/StockChart.tsx`:
   - Accept optional `watchlists = []`, `onAddToWatchlist`, and `onCreateWatchlistAndAdd` in `StockChartProps`.
   - Render badge by `stock.matchLevel`:
     - `'momentum'` -> `🌊 慣性改變`
     - `'watchlist'` -> `★ 觀察清單`
     - `'search'` -> `🔍 搜尋標的`
     - default (`'strict'` or empty) -> `🎯 標準圖`
   - When `user` and `onAddToWatchlist` are provided, render `<AddToWatchlistMenu stock={stock} watchlists={watchlists} onSelectStock={() => {}} onAddToWatchlist={onAddToWatchlist} onCreateWatchlistAndAdd={onCreateWatchlistAndAdd} />` right next to the stock symbol badge in the top header bar.
2. In `src/components/StockList.tsx`:
   - Accept `searchedStock?: StockAsset | null` and `onClearSearchedStock?: () => void`.
   - Compute `selectedStock`: if `searchedStock` is present, check if `orderedAssets` or any screening result in `data` contains `searchedStock.symbol` (if so, use that enriched asset; otherwise use `searchedStock`). When the user clicks any stock in the left sidebar or presses `ArrowUp` / `ArrowDown` / `ArrowLeft` / `ArrowRight` to switch selection, call `onClearSearchedStock?.()`.
   - When `!data || data.length === 0`: if `!searchedStock && activeMarket !== 'WATCHLIST'`, keep the existing full-width empty state card (`本日尚未執行篩選` / `該日無篩選紀錄`). If `searchedStock` is present (or `activeMarket === 'WATCHLIST'`), render the normal two-column layout (`<aside>` + `<section>`) so `StockChart` is visible on the right while `<aside>` shows the empty state notice inside the sidebar list area.
   - Pass `watchlists={watchlists}`, `onAddToWatchlist={handleAddToWatchlist}`, and `onCreateWatchlistAndAdd={(name, s) => void handleCreateWatchlistAndAdd(name, s)}` to `<StockChart />`.
3. In `src/components/ScreenerDashboard.tsx`:
   - Call `useMarketSymbols()` and `useWatchlists(user?.id)`.
   - Merge `marketSymbols` with all assets in `initialMultiData[currentDateStr]` (or cached screening results) and `watchlists` items via `mergeSymbolPools`.
   - Render `<StockSearchBar />` in the top `<header>`.
   - When a symbol is selected from `StockSearchBar`, convert it via `toStockAssetFromSearch(item, currentDayAssets)` and pass it as `searchedStock` to `<StockList />`.

- [ ] **Step 4: Run unit tests to verify they pass**

Run: `pnpm vitest run tests/unit/components/StockChart.test.tsx tests/unit/components/StockList.test.tsx`
Expected: PASS

---

### Task 5: 端對端（E2E）搜尋台美股看 K 線圖並加入觀察清單測試 (`tests/e2e/search.spec.ts`) 及全系統驗證

**Files:**

- Create: `tests/e2e/search.spec.ts`

**Interfaces:**

- Consumes: Full Next.js application (`ScreenerDashboard`, `StockSearchBar`, `StockList`, `StockChart`, `AddToWatchlistMenu`, `/api/symbols`)
- Produces: End-to-end Playwright verification of searching unscreeened TWSE & US S&P 1500 stocks, viewing their K-line charts, and adding them directly from the chart header to a watchlist.

- [ ] **Step 1: Write the E2E test in `tests/e2e/search.spec.ts`**

```typescript
import { test, expect } from '@playwright/test'

test.describe('Stock Search & Add to Watchlist Flow', () => {
  test('searches TWSE and US S&P 1500 stocks, renders K-line chart, and adds searched stock to watchlist from chart header', async ({
    page,
  }) => {
    await page.route('**/rest/v1/screening_results*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            id: 'e2e-twse-1',
            date: '2026-11-17',
            market: 'TWSE',
            status: 'completed',
            assets: [
              {
                symbol: '2330.TW',
                name: '台積電',
                market: 'TWSE',
                matchLevel: 'strict',
                tradingViewUrl: 'https://tw.tradingview.com/chart/eEagIIPe/?symbol=TWSE:2330',
                tradingDate: '2026-11-17',
              },
            ],
            updated_at: '2026-11-17T07:15:00Z',
          },
        ]),
      })
    })

    await page.route('**/api/symbols*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          symbols: [
            { symbol: '2330.TW', name: '台積電', market: 'TWSE' },
            { symbol: '3008.TW', name: '大立光', market: 'TWSE' },
            { symbol: 'AAPL', name: 'Apple Inc.', market: 'US' },
          ],
        }),
      })
    })

    await page.route('**/api/ohlcv*', async (route) => {
      const url = new URL(route.request().url())
      const symbol = url.searchParams.get('symbol') || '2330.TW'
      const interval = url.searchParams.get('interval') || '1d'
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          symbol,
          interval,
          bars: [
            { time: 1700000000, open: 2400, high: 2450, low: 2380, close: 2430, volume: 800000 },
            { time: 1700086400, open: 2430, high: 2500, low: 2420, close: 2485, volume: 950000 },
          ],
          supportBoundary: 2380,
        }),
      })
    })

    await page.route('**/auth/v1/token*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          access_token: 'mock-access-token',
          token_type: 'bearer',
          expires_in: 3600,
          refresh_token: 'mock-refresh-token',
          user: {
            id: 'owner-uuid-1',
            aud: 'authenticated',
            role: 'authenticated',
            email: 'owner@example.com',
          },
        }),
      })
    })

    const watchlistItems: Array<{
      id: string
      watchlist_id: string
      group_id: string | null
      symbol: string
      name: string
      market: string
      sort_order: number
      created_at: string
    }> = []

    await page.route('**/rest/v1/watchlists*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            id: 'wl-main',
            user_id: 'owner-uuid-1',
            name: '波段觀察',
            sort_order: 0,
            created_at: '2026-11-17T00:00:00Z',
            updated_at: '2026-11-17T00:00:00Z',
          },
        ]),
      })
    })

    await page.route('**/rest/v1/watchlist_groups*', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
    })

    await page.route('**/rest/v1/watchlist_items*', async (route) => {
      const method = route.request().method()
      if (method === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(watchlistItems),
        })
        return
      }
      if (method === 'POST') {
        const payload = JSON.parse(route.request().postData() || '{}')
        const created = {
          id: `item-${payload.symbol}`,
          watchlist_id: payload.watchlist_id ?? 'wl-main',
          group_id: null,
          symbol: payload.symbol,
          name: payload.name,
          market: payload.market,
          sort_order: payload.sort_order ?? 0,
          created_at: '2026-11-17T01:00:00Z',
        }
        watchlistItems.push(created)
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify(created),
        })
      }
    })

    await page.goto('/')

    // 1. 登入帳號
    await page.getByRole('button', { name: '登入' }).click()
    await page.getByLabel(/電子郵件|Email/i).fill('owner@example.com')
    await page.getByLabel(/密碼/i).fill('secret123')
    await page.getByRole('button', { name: '確認登入' }).click()
    await expect(page.getByText('owner@example.com')).toBeVisible()

    // 2. 在頂部搜尋框輸入未在當日篩選結果中的低量台股「3008」或「大立光」
    const searchInput = page.getByRole('combobox', { name: /搜尋台股或美股/ })
    await searchInput.fill('3008')
    await page.getByRole('option', { name: /大立光/ }).click()

    // 3. 驗證右側 K 線圖切換為「大立光 (3008.TW)」並顯示「🔍 搜尋標的」標籤
    const chartSection = page.locator('section')
    await expect(chartSection.getByRole('heading', { name: '大立光' })).toBeVisible()
    await expect(chartSection.getByText('3008.TW')).toBeVisible()
    await expect(chartSection.getByText('🔍 搜尋標的')).toBeVisible()

    // 4. 從 K 線圖頂部標題列點擊「+」加入「波段觀察」清單
    await chartSection.getByRole('button', { name: '加入觀察清單：大立光' }).click()
    await chartSection.getByRole('button', { name: /波段觀察/ }).click()

    // 5. 接著搜尋美股 S&P 1500 成分股「AAPL」並同樣加入觀察清單
    await searchInput.fill('AAPL')
    await page.getByRole('option', { name: /Apple Inc\./ }).click()
    await expect(chartSection.getByRole('heading', { name: 'Apple Inc.' })).toBeVisible()
    await chartSection.getByRole('button', { name: '加入觀察清單：Apple Inc.' }).click()
    await chartSection.getByRole('button', { name: /波段觀察/ }).click()

    // 6. 切換至左側「★ 清單」分頁，確認「大立光」與「Apple Inc.」皆已加入觀察清單
    const sidebar = page.locator('aside')
    await sidebar.getByRole('tab', { name: /清單/ }).click()
    await expect(sidebar.getByText('大立光')).toBeVisible()
    await expect(sidebar.getByText('Apple Inc.')).toBeVisible()
  })
})
```

- [ ] **Step 2: Run full test suite, linter, formatter, build, and Playwright E2E**

Run: `pnpm test && pnpm lint && pnpm format:check && pnpm build && pnpm test:e2e`
Expected: All unit tests PASS, 0 ESLint errors, Prettier check PASS, Next.js build succeeds, and all Playwright E2E tests PASS.
