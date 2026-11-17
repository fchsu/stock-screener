'use client'

import { useState, useRef, useEffect, useMemo, type KeyboardEvent } from 'react'
import { searchSymbols, MAX_SEARCH_RESULTS } from '@/lib/symbol-search'
import type { SearchableSymbol } from '@/lib/types'

export interface StockSearchBarProps {
  symbols: SearchableSymbol[]
  onSelectSymbol: (item: SearchableSymbol) => void
  watchlistSymbols?: Set<string>
}

export default function StockSearchBar({
  symbols,
  onSelectSymbol,
  watchlistSymbols,
}: StockSearchBarProps) {
  const [query, setQuery] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(0)

  const containerRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([])

  const results = useMemo(() => searchSymbols(symbols, query, MAX_SEARCH_RESULTS), [symbols, query])

  const activeIndex = results.length > 0 ? Math.min(highlightedIndex, results.length - 1) : 0
  const showDropdown = isOpen && query.trim().length > 0

  // 支援全局 Ctrl+K / Cmd+K 快速聚焦搜尋框
  useEffect(() => {
    const handleGlobalKeyDown = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        inputRef.current?.focus()
        setIsOpen(true)
      }
    }
    window.addEventListener('keydown', handleGlobalKeyDown)
    return () => window.removeEventListener('keydown', handleGlobalKeyDown)
  }, [])

  // 點擊搜尋框外部時自動收合下拉選單
  useEffect(() => {
    if (!showDropdown) return
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [showDropdown])

  // 鍵盤切換高亮選項時自動捲動至可視區域
  useEffect(() => {
    if (!showDropdown) return
    optionRefs.current[activeIndex]?.scrollIntoView?.({ block: 'nearest' })
  }, [activeIndex, showDropdown])

  const handleSelect = (item: SearchableSymbol) => {
    onSelectSymbol(item)
    setQuery('')
    setIsOpen(false)
    setHighlightedIndex(0)
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // 防護中文輸入法（注音／倉頡）組字選字期間按 Enter 或方向鍵誤觸選取
    if (e.nativeEvent.isComposing || e.keyCode === 229) {
      return
    }

    if (e.key === 'Escape') {
      e.preventDefault()
      setIsOpen(false)
      return
    }

    if (!showDropdown || results.length === 0) return

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHighlightedIndex((prev) => (prev + 1) % results.length)
      return
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlightedIndex((prev) => (prev - 1 + results.length) % results.length)
      return
    }

    if (e.key === 'Enter') {
      e.preventDefault()
      const target = results[activeIndex]
      if (target) {
        handleSelect(target)
      }
    }
  }

  return (
    <div ref={containerRef} className="relative w-56 sm:w-64 md:w-72">
      <div className="relative flex items-center">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-gray-400"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M21 21l-4.35-4.35m1.85-5.15a7 7 0 11-14 0 7 7 0 0114 0z"
          />
        </svg>
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={showDropdown}
          aria-controls="stock-search-listbox"
          aria-autocomplete="list"
          aria-label="搜尋台股或美股"
          value={query}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value)
            setIsOpen(true)
            setHighlightedIndex(0)
          }}
          onKeyDown={handleKeyDown}
          placeholder="搜尋台股 / 美股代號或名稱..."
          className="w-full rounded-lg border border-gray-200 bg-gray-50 py-1 pr-12 pl-8 text-xs text-gray-900 transition-colors placeholder:text-gray-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-gray-800 dark:bg-gray-900 dark:text-gray-100 dark:focus:border-blue-400 dark:focus:bg-gray-950"
        />
        {query ? (
          <button
            type="button"
            aria-label="清除搜尋關鍵字"
            onClick={() => {
              setQuery('')
              setHighlightedIndex(0)
              inputRef.current?.focus()
            }}
            className="absolute right-2 rounded px-1 text-xs text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            ×
          </button>
        ) : (
          <kbd className="pointer-events-none absolute right-2 hidden rounded border border-gray-200 bg-white px-1 py-0.5 font-mono text-[10px] text-gray-400 sm:inline-block dark:border-gray-700 dark:bg-gray-800">
            ⌘K
          </kbd>
        )}
      </div>

      {showDropdown && (
        <div
          id="stock-search-listbox"
          role="listbox"
          aria-label="股票搜尋結果"
          className="absolute left-0 z-50 mt-1 max-h-72 w-full min-w-64 overflow-y-auto rounded-xl border border-gray-200 bg-white p-1.5 shadow-xl dark:border-gray-800 dark:bg-gray-950"
        >
          {results.length === 0 ? (
            <div className="px-3 py-3 text-center text-xs text-gray-400">找不到符合的股票標的</div>
          ) : (
            <ul className="space-y-0.5">
              {results.map((item, idx) => {
                const isTwse = item.market === 'TWSE' || item.symbol.endsWith('.TW')
                const isSaved = watchlistSymbols?.has(item.symbol) ?? false
                const isHighlighted = idx === activeIndex

                return (
                  <li key={item.symbol} role="none">
                    <button
                      ref={(el) => {
                        optionRefs.current[idx] = el
                      }}
                      type="button"
                      role="option"
                      aria-selected={isHighlighted}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => handleSelect(item)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                        isHighlighted
                          ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300'
                          : 'text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-900'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className={`shrink-0 rounded px-1 py-0.5 text-[10px] font-semibold ${
                            isTwse
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                              : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
                          }`}
                        >
                          {isTwse ? '台股' : '美股'}
                        </span>
                        <span className="truncate font-medium">{item.name}</span>
                        {isSaved && (
                          <span className="shrink-0 rounded bg-amber-100 px-1 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-950/70 dark:text-amber-300">
                            ★ 已收藏
                          </span>
                        )}
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-gray-500 dark:text-gray-400">
                        {item.symbol}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
