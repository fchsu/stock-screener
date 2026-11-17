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
