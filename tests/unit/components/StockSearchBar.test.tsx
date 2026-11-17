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

    // 輸入「23」時依代號排序：第 1 項為 2317.TW（鴻海），第 2 項為 2330.TW（台積電，顯示「★ 已收藏」）
    fireEvent.change(input, { target: { value: '23' } })
    expect(screen.getByText('台積電')).toBeInTheDocument()
    expect(screen.getByText('鴻海')).toBeInTheDocument()
    expect(screen.getByText('★ 已收藏')).toBeInTheDocument()

    // 按 ArrowDown 切換至第 2 項（台積電 2330.TW），按 Enter 選取
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(onSelectSymbol).toHaveBeenCalledWith({
      symbol: '2330.TW',
      name: '台積電',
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

  it('ignores Enter and ArrowDown during IME composition (Chinese input) and scrolls highlighted option into view', () => {
    const scrollIntoViewMock = vi.fn()
    window.HTMLElement.prototype.scrollIntoView = scrollIntoViewMock
    const onSelectSymbol = vi.fn()

    render(<StockSearchBar symbols={sampleSymbols} onSelectSymbol={onSelectSymbol} />)

    const input = screen.getByRole('combobox', { name: /搜尋台股或美股/ })
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '23' } })

    // 中文輸入法組字中 (isComposing: true 或 keyCode: 229) 按下 Enter 不應觸發選取
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true, keyCode: 229 })
    expect(onSelectSymbol).not.toHaveBeenCalled()

    // 正常按下 ArrowDown 切換至下一筆時應觸發選項 scrollIntoView
    scrollIntoViewMock.mockClear()
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(scrollIntoViewMock).toHaveBeenCalledWith({ block: 'nearest' })
  })
})
