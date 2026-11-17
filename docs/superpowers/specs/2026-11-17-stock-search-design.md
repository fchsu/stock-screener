# 全市場與 S&P 1500 股票搜尋與加入觀察清單架構設計規格書

- **日期**：2026-11-17
- **狀態**：已確認設計，待審閱規格書

---

## 1. 背景與目標

本功能旨在為「老余三問自動選股系統」新增**頂部快捷股票搜尋（支援 `⌘K` / `Ctrl+K`）**與**K 線圖標題列直接加入觀察清單**能力。
使用者除了瀏覽每日自動篩選出的中選標的外，還能直接以股票代號或公司名稱搜尋進入每日篩選母體的**台股全市場（TWSE 上市股票，不限成交量）**與**美股 S&P Composite 1500（S&P 500 + S&P 400 + S&P 600）成分股**，點選後立即於右側檢視 K 線圖（含 60K / 日K / 週K、週線關鍵支撐邊界與互動式畫線工具），並能直接在 K 線圖頂部標題列一鍵將喜歡的股票加入自選觀察清單。

所有設計嚴格遵守專案 [`AGENTS.md`](file:///Users/gavin/主要入口/coding/stock-screener/AGENTS.md) 之**零成本營運原則（\$0 成本）**：

- **免金鑰公開資料源**：台股全市場清單取自證交所 OpenAPI（`https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL`），美股 S&P 1500 成分股清單取自 Wikipedia（S&P 500 / 400 / 600 頁面表格之代號與公司名稱），完全無須付費 API 金鑰。
- **零資料庫容量與讀寫消耗（Supabase Free Tier）**：約 2,700 檔候選股清單不寫入 Supabase 資料表，改由具備 24 小時 Vercel CDN 快取之 `/api/symbols` 端點搭配專案內建靜態快照（Fallback JSON）供應，徹底節省資料庫空間與配額。
- **零打字請求風暴（Vercel Hobby Free Tier）**：前端透過 TanStack Query 一次性載入並快取完整候選股索引（`staleTime: 24h`），使用者輸入關鍵字時 100% 於瀏覽器記憶體內執行即時模糊搜尋與權重排序（耗時 `< 1ms`），不會因打字觸發任何 Serverless Function。

---

## 2. 功能需求與互動體驗

1. **可搜尋標的範圍（候選股母體池）**：
   - **台股（TWSE）**：TWSE `STOCK_DAY_ALL` 回傳之全體上市股票（不論當日成交量是否達 100 萬股皆列入），代號統一正規化為 `<Code>.TW`（如 `2330.TW`），名稱為中文簡稱（如 `台積電`），市場標記為 `'TWSE'`。
   - **美股（S&P Composite 1500）**：Wikipedia 之 S&P 500、S&P 400、S&P 600 全體成分股，代號將 `.` 正規化為 `-`（如 `BRK-B`、`AAPL`），名稱為英文公司名稱（如 `Apple Inc.`），市場標記為 `'US'`。
   - **合併當日與觀察清單標的**：搜尋池除了 `/api/symbols` 回傳的母體清單外，前端會自動合併當日篩選結果（`screening_results`）與使用者個人觀察清單（`watchlists`）中的標的並以 `symbol` 去重，確保任何已存在的標的皆可被搜尋。

2. **頂部獨立搜尋框 (`StockSearchBar.tsx`)**：
   - 放置於 [`ScreenerDashboard.tsx`](file:///Users/gavin/主要入口/coding/stock-screener/src/components/ScreenerDashboard.tsx) 頂部 Header 列。
   - **快捷鍵喚醒**：在非輸入框聚焦狀態下按下 `⌘K`（macOS）或 `Ctrl+K`（Windows/Linux）或 `/` 鍵，立即聚焦頂部搜尋輸入框。
   - **即時過濾與權重排序**：
     - 支援輸入代號（如 `2330`、`2330.TW`、`NVDA`）或名稱關鍵字（如 `台積`、`鴻海`、`apple`、`nvidia`，不分大小寫）。
     - 排序優先序：
       1. 代號完全吻合（不含 `.TW` 後綴或完整吻合，如輸入 `2330` 對應 `2330.TW`，或輸入 `AAPL` 對應 `AAPL`）。
       2. 代號前綴吻合（如輸入 `233` 優先排 `2330.TW`、`2331.TW`）。
       3. 名稱前綴吻合（如輸入 `台積` 優先排 `台積電`）。
       4. 名稱或代號子字串包含吻合。
     - 單次下拉選單最多顯示前 **20 筆**高相關結果，保持 DOM 極度輕量。
   - **鍵盤導覽**：搜尋下拉選單開啟時，支援 `ArrowDown` / `ArrowUp` 移動焦點項目、`Enter` 選取該標的、`Escape` 清空或關閉下拉選單（且在搜尋框聚焦時，方向鍵與數字鍵不會誤觸 `StockList` 的全局快捷鍵）。

3. **點選搜尋結果後的 K 線圖檢視行為**：
   - 點選任一搜尋結果後，自動關閉搜尋下拉選單，並將該標的設為當前檢視股票：
     - **情況 A（該標的正好在當前分頁或當日篩選結果中）**：直接沿用當日篩選結果中的 `StockAsset`（保留其 `strict` 🎯 標準圖 或 `momentum` 🌊 慣性改變 標籤與 `tradingDate`），若在台股或美股分頁中則自動切換至對應市場分頁並高亮左側列表項目。
     - **情況 B（該標的不在當日篩選結果中，或當日尚未執行篩選／假日無紀錄）**：建立 `matchLevel: 'search'` 之 `StockAsset` 傳入 `StockChart`，即使當日尚無篩選紀錄（例如 15:15 排程前或週末），畫面仍會呈現完整左側欄與右側 `StockChart` 檢視該搜尋標的之 K 線圖。
   - **標籤顯示規則 (`StockChart.tsx`)**：
     - `matchLevel === 'strict'`（或未定義）：顯示 `🎯 標準圖`（綠底標籤）。
     - `matchLevel === 'momentum'`：顯示 `🌊 慣性改變`（靛藍底標籤）。
     - `matchLevel === 'watchlist'`：顯示 `★ 觀察清單`（琥珀／藍底標籤）。
     - `matchLevel === 'search'`：顯示 `🔍 搜尋標的`（灰／紫底標籤）。

4. **K 線圖頂部直接加入觀察清單 (`StockChart.tsx`)**：
   - 當使用者已登入（`user != null`）時，在 `StockChart.tsx` 頂部工具列左側（股票名稱與代號標籤旁）直接渲染 [`AddToWatchlistMenu`](file:///Users/gavin/主要入口/coding/stock-screener/src/components/AddToWatchlistMenu.tsx)（`+` 按鈕與下拉選單）。
   - 使用者在搜尋出喜歡的股票並看完 K 線圖後，無須在左側列表翻找，即可直接點擊 K 線圖頂部的 `+` 按鈕將該股加入既有觀察清單，或當場輸入名稱建立新觀察清單並加入。

---

## 3. 後端 API 與靜態 Fallback 設計

### 3.1 符號資料型別 (`src/lib/types.ts` & `src/lib/symbol-search.ts`)

```ts
export type SearchableSymbol = {
  symbol: string // 台股為 "2330.TW"，美股為 "AAPL"、"BRK-B"
  name: string // 台股為 "台積電"，美股為 "Apple Inc."
  market: MarketType // 'TWSE' | 'US' | 'NASDAQ' | 'NYSE'
}
```

### 3.2 `/api/symbols/route.ts` 端點設計

- **HTTP Method**：`GET /api/symbols`
- **快取策略**：
  - 記憶體快取 `CACHE_TTL_MS = 1000 * 60 * 60 * 24`（24 小時）。
  - HTTP Header：`Cache-Control: public, s-maxage=86400, stale-while-revalidate=604800`（Vercel CDN 快取 24 小時，背景更新 7 天）。
- **資料抓取與合併流程**：
  1. **台股全市場 (`fetchTwseAllSymbols`)**：
     - 請求 `https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL`（Timeout 10 秒）。
     - 取出每一筆 `{ Code, Name }`（不設成交量門檻），轉換為 `{ symbol: `${Code.trim()}.TW`, name: Name.trim(), market: 'TWSE' }`。
  2. **美股 S&P 1500 (`fetchSp1500Symbols`)**：
     - 並行請求 Wikipedia 的 S&P 500、S&P 400、S&P 600 三個頁面（Timeout 10 秒）。
     - 解析 HTML `<table>` 中的成分股列，提取 `Symbol`（或 `Ticker symbol`）與公司名稱欄位（`Security` 或 `Company`），將代號中的 `.` 替換為 `-`，轉換為 `{ symbol, name, market: 'US' }`。
  3. **靜態 Fallback 容錯機制 (`src/data/fallback-symbols.json`)**：
     - 預先建立包含常見台股上市股票與美股 S&P 1500 代表性標的的 `src/data/fallback-symbols.json`。
     - 若動態抓取 TWSE 或 Wikipedia 某一方因網路波動失敗或回傳空陣列，自動以 `fallback-symbols.json` 中對應市場的清單補齊並去重，確保 `/api/symbols` 永遠回傳 `200 OK` 與完整可搜尋清單。

---

## 4. 前端元件與資料流架構

```mermaid
flowchart TD
    SD["ScreenerDashboard.tsx (頂部 Header 整合 StockSearchBar)"] --> SSB["StockSearchBar.tsx (⌘K 搜尋框 + 鍵盤導覽下拉選單)"]
    SSB --> SS["symbol-search.ts (searchSymbols 模糊比對與權重排序)"]
    SSB --> Q["queries.ts (useMarketSymbols: /api/symbols + fallback)"]
    SD --> SL["StockList.tsx (接收 searchedStock / 管理選取狀態與觀察清單 Mutations)"]
    SL --> SC["StockChart.tsx (K 線圖渲染 + 頂部 AddToWatchlistMenu)"]
    SC --> ATW["AddToWatchlistMenu.tsx (+ 加入觀察清單 / 新增清單)"]
```

### 4.1 模組拆分與職責

1. **`src/data/fallback-symbols.json`**：
   - 內建台股與美股 S&P 1500 基準候選清單，作為 SSR / 初始載入與 API 失敗時的零延遲保底資料。
2. **`src/lib/symbol-search.ts`**：
   - `normalizeSearchQuery(q: string): string`：清除頭尾空白並轉小寫。
   - `mergeSymbolPools(baseSymbols: SearchableSymbol[], extraAssets: StockAsset[]): SearchableSymbol[]`：將 API 候選池與當日篩選結果、觀察清單標的去重合併。
   - `searchSymbols(pool: SearchableSymbol[], query: string, limit = 20): SearchableSymbol[]`：純函式，實作代號精確吻合、代號前綴吻合、名稱前綴吻合、子字串包含吻合之四級權重排序。
   - `toStockAssetFromSearch(item: SearchableSymbol, existingAssets?: StockAsset[]): StockAsset`：若該 `symbol` 已存在於當日篩選結果中則直接回傳該筆 `StockAsset`；否則建立 `matchLevel: 'search'` 與對應 `tradingViewUrl` 之 `StockAsset`。
3. **`src/app/api/symbols/route.ts`**：
   - 實作 TWSE OpenAPI 全市場與 Wikipedia S&P 1500 抓取、HTML 表格解析、記憶體快取、Fallback 合併與 CDN Cache-Control。
4. **`src/services/queries.ts`**：
   - 新增 `fetchMarketSymbols()` 與 `useMarketSymbols()` Hook（設定 `staleTime: 1000 * 60 * 60 * 24`，並以 `fallbackSymbols` 作為 placeholder / fallback）。
5. **`src/components/StockSearchBar.tsx`**：
   - 獨立搜尋框元件，顯示放大鏡圖示、輸入框、清除按鈕與 `⌘K` 提示徽章。
   - 聚焦且有輸入文字時展開下拉結果面板，每列顯示：市場徽章（`台股` / `美股`）、股票名稱、股票代號，以及若該股已在觀察清單中的標記（如 `★ 已收藏`）。
6. **`src/components/ScreenerDashboard.tsx` & `src/components/StockList.tsx` & `src/components/StockChart.tsx`**：
   - `ScreenerDashboard.tsx`：在頂部 Header 放入 `StockSearchBar`，選取搜尋結果時傳遞 `externalSelectedStock` 給 `StockList`。
   - `StockList.tsx`：
     - 當 `externalSelectedStock` 傳入時，將該股設為當前檢視標的（若當日 `data` 為空，只要有 `selectedStock` 仍渲染雙欄檢視區而非整頁空白提示）。
     - 將 `watchlists`、`onAddToWatchlist`、`onCreateWatchlistAndAdd` 傳遞給 `StockChart`。
   - `StockChart.tsx`：
     - 頂部標題列支援根據 `stock.matchLevel` 顯示對應標籤（`strict` -> `🎯 標準圖`、`momentum` -> `🌊 慣性改變`、`watchlist` -> `★ 觀察清單`、`search` -> `🔍 搜尋標的`）。
     - 當 `user != null` 且傳入 `watchlists` 與新增回呼時，在頂部股票代號旁直接顯示 `AddToWatchlistMenu` 按鈕。

---

## 5. 錯誤處理與邊界情境

- **當日尚未執行篩選或假日無紀錄時搜尋**：
  - 原本 `StockList.tsx` 在 `!data || data.length === 0` 時會直接 early return「本日尚未執行篩選」或「該日無篩選紀錄」整頁卡片。
  - 修改後：若使用者透過搜尋選取了標的（或切換至已登入的「★ 清單」分頁），即使當日無篩選紀錄，依然正常渲染左側邊欄與右側 `StockChart`，僅在左側台股/美股列表區內顯示「本日尚未執行篩選」，確保全天候 24 小時皆可搜股看圖與加入觀察清單。
- **鍵盤快捷鍵隔離**：
  - 在 `StockSearchBar` 輸入框聚焦時，輸入數字 `1`、`2`、`3`（如搜尋 `2330`、`1101`）或按上下左右方向鍵，因為 `e.target.tagName === 'INPUT'`，既有的 `StockList` 全局快捷鍵會自動忽略，不會誤切時框或分頁。
- **重複加入觀察清單防護**：
  - `StockChart` 頂部的 `AddToWatchlistMenu` 直接複用 `canAddWatchlistItem` 檢查，若該搜尋標的已在某觀察清單中，選單內會顯示 `✓ 已加入` 並禁用重複點擊。

---

## 6. 測試策略（TDD）

1. **單元測試（`tests/unit/`，Vitest + Testing Library）**：
   - `symbol-search.test.ts`：測試 `searchSymbols` 的代號完全吻合、前綴吻合、中文/英文名稱模糊搜尋、大小寫忽略、20 筆上限截斷，以及 `toStockAssetFromSearch` 對既有篩選結果的保留與新搜尋標的之轉換。
   - `symbols-api.test.ts`：測試 `/api/symbols` 解析 TWSE JSON 與 Wikipedia HTML 表格、成交量不設限、以及當外部請求失敗時自動回退至 `fallback-symbols.json`。
   - `StockSearchBar.test.tsx`：測試輸入關鍵字顯示台美股結果、鍵盤 `ArrowDown` / `ArrowUp` / `Enter` 選取、`Escape` 關閉、`⌘K` / `Ctrl+K` 快捷鍵聚焦。
   - `StockChart.test.tsx` & `StockList.test.tsx`：測試搜尋選取非當日中選股時顯示 `🔍 搜尋標的` 標籤、當日無篩選資料時仍可透過搜尋查看 K 線圖、以及已登入時在 K 線圖頂部點擊 `+` 加入觀察清單。
2. **端對端測試（`tests/e2e/`，Playwright）**：
   - 驗證在頂部搜尋框輸入台股或美股代號/名稱、點選結果載入 K 線圖、並從 K 線圖頂部點擊 `+` 將搜尋到的股票加入觀察清單。
