'use client'

import { useState } from 'react'
import type { ActiveDrawingTool, ChartDrawing, DrawingLineStyle, DrawingStyle } from '@/lib/types'
import { canCreateDrawing, DRAWING_COLORS, MAX_DRAWINGS_PER_SYMBOL } from '@/lib/drawing-utils'

export interface ChartDrawingToolbarProps {
  activeTool: ActiveDrawingTool
  onSelectTool: (tool: ActiveDrawingTool) => void
  currentStyle: DrawingStyle
  onChangeStyle: (patch: Partial<DrawingStyle>) => void
  selectedDrawing: ChartDrawing | null
  drawingCount: number
  onDeleteSelected: () => void
  onClearAll: () => void
}

const LINE_WIDTH_OPTIONS: Array<1 | 2 | 3> = [1, 2, 3]

const LINE_STYLE_OPTIONS: Array<{ value: DrawingLineStyle; label: string; symbol: string }> = [
  { value: 'solid', label: '實線', symbol: '──' },
  { value: 'dashed', label: '虛線', symbol: '--' },
  { value: 'dotted', label: '點線', symbol: '··' },
]

export default function ChartDrawingToolbar({
  activeTool,
  onSelectTool,
  currentStyle,
  onChangeStyle,
  selectedDrawing,
  drawingCount,
  onDeleteSelected,
  onClearAll,
}: ChartDrawingToolbarProps) {
  const [isManualExpanded, setIsManualExpanded] = useState(false)
  const isQuotaAvailable = canCreateDrawing(drawingCount)
  const effectiveStyle = selectedDrawing ? selectedDrawing.style : currentStyle
  const isAutoExpanded = activeTool !== 'cursor' || Boolean(selectedDrawing)
  const isExpanded = isAutoExpanded || isManualExpanded

  const handleSelectTool = (tool: ActiveDrawingTool) => {
    onSelectTool(tool)
    setIsManualExpanded(false)
  }

  return (
    <div
      data-testid="chart-drawing-toolbar"
      className="flex flex-wrap items-center justify-end gap-1.5 rounded-lg border border-gray-200/90 bg-white/90 px-1.5 py-1 shadow-sm backdrop-blur-xs dark:border-gray-700/80 dark:bg-gray-900/90"
      role="toolbar"
      aria-label="K線畫線工具列"
    >
      {/* 畫線工具切換群組（常駐精簡版） */}
      <div className="inline-flex items-center gap-0.5">
        <button
          type="button"
          aria-label="選取游標"
          title="選取游標 (Esc)"
          onClick={() => handleSelectTool('cursor')}
          aria-pressed={activeTool === 'cursor'}
          className={`rounded px-1.5 py-0.5 text-xs font-medium transition-colors ${
            activeTool === 'cursor'
              ? 'bg-gray-100 text-blue-600 shadow-xs dark:bg-gray-800 dark:text-blue-400'
              : 'text-gray-600 hover:bg-gray-100/70 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800/70 dark:hover:text-gray-200'
          }`}
        >
          ↖
        </button>

        <button
          type="button"
          aria-label="水平線"
          disabled={!isQuotaAvailable}
          onClick={() => handleSelectTool('horizontal')}
          aria-pressed={activeTool === 'horizontal'}
          title={!isQuotaAvailable ? '已達每檔 50 條上限' : '水平線：點擊圖表繪製'}
          className={`rounded px-1.5 py-0.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
            activeTool === 'horizontal'
              ? 'bg-gray-100 text-blue-600 shadow-xs dark:bg-gray-800 dark:text-blue-400'
              : 'text-gray-600 hover:bg-gray-100/70 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800/70 dark:hover:text-gray-200'
          }`}
        >
          ─
        </button>

        <button
          type="button"
          aria-label="路徑"
          disabled={!isQuotaAvailable}
          onClick={() => handleSelectTool('path')}
          aria-pressed={activeTool === 'path'}
          title={!isQuotaAvailable ? '已達每檔 50 條上限' : '路徑：依序點擊繪製，按右鍵或雙擊完成'}
          className={`rounded px-1.5 py-0.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
            activeTool === 'path'
              ? 'bg-gray-100 text-blue-600 shadow-xs dark:bg-gray-800 dark:text-blue-400'
              : 'text-gray-600 hover:bg-gray-100/70 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800/70 dark:hover:text-gray-200'
          }`}
        >
          ╱╲
        </button>
      </div>

      <span className="h-3.5 w-px bg-gray-300 dark:bg-gray-700" aria-hidden="true" />

      {/* 游標且未選取畫線時提供手動展開預設樣式按鈕 */}
      {!isAutoExpanded && (
        <button
          type="button"
          aria-label={isExpanded ? '收合畫線樣式' : '展開畫線樣式'}
          aria-expanded={isExpanded}
          title={isExpanded ? '收合畫線樣式' : '展開畫線樣式'}
          onClick={() => setIsManualExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-gray-100"
        >
          <span
            className="h-2.5 w-2.5 rounded-full border border-black/10 dark:border-white/20"
            style={{ backgroundColor: effectiveStyle.color }}
          />
          <span className="font-mono">{effectiveStyle.lineWidth}px</span>
          <span className="text-[9px] opacity-70">{isExpanded ? '▴' : '▾'}</span>
        </button>
      )}

      {/* 情境展開：顏色、粗細與虛實線樣式控制區 */}
      {isExpanded && (
        <>
          <div className="inline-flex items-center gap-1" role="group" aria-label="畫線顏色">
            {DRAWING_COLORS.map((color) => {
              const isSelected = effectiveStyle.color.toLowerCase() === color.toLowerCase()
              return (
                <button
                  key={color}
                  type="button"
                  aria-label={`畫線顏色 ${color}`}
                  onClick={() => onChangeStyle({ color })}
                  style={{ backgroundColor: color }}
                  className={`h-3.5 w-3.5 rounded-full transition-transform ${
                    isSelected
                      ? 'scale-110 ring-2 ring-gray-900 ring-offset-1 dark:ring-white dark:ring-offset-gray-900'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                />
              )
            })}
          </div>

          <div className="inline-flex items-center gap-0.5" role="group" aria-label="畫線粗細">
            {LINE_WIDTH_OPTIONS.map((w) => {
              const isSelected = effectiveStyle.lineWidth === w
              return (
                <button
                  key={w}
                  type="button"
                  aria-label={`線寬 ${w}px`}
                  onClick={() => onChangeStyle({ lineWidth: w })}
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                    isSelected
                      ? 'bg-gray-100 text-blue-600 shadow-xs dark:bg-gray-800 dark:text-blue-400'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                  }`}
                >
                  {w}px
                </button>
              )
            })}
          </div>

          <div className="inline-flex items-center gap-0.5" role="group" aria-label="畫線樣式">
            {LINE_STYLE_OPTIONS.map((opt) => {
              const isSelected = effectiveStyle.lineStyle === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-label={opt.label}
                  title={opt.label}
                  onClick={() => onChangeStyle({ lineStyle: opt.value })}
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                    isSelected
                      ? 'bg-gray-100 text-blue-600 shadow-xs dark:bg-gray-800 dark:text-blue-400'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                  }`}
                >
                  {opt.symbol}
                </button>
              )
            })}
          </div>
        </>
      )}

      {/* 配額與刪除控制 */}
      <span className="font-mono text-[10px] text-gray-500 dark:text-gray-400">
        {drawingCount}/{MAX_DRAWINGS_PER_SYMBOL}
      </span>

      {selectedDrawing && (
        <button
          type="button"
          aria-label="刪除選取畫線"
          onClick={onDeleteSelected}
          className="rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-red-600 transition-colors hover:bg-red-100 dark:bg-red-950/70 dark:text-red-300"
        >
          刪除
        </button>
      )}

      {drawingCount > 0 && (
        <button
          type="button"
          aria-label="清除全部畫線"
          title="清除全部畫線"
          onClick={onClearAll}
          className="inline-flex items-center justify-center rounded p-1 text-gray-500 transition-colors hover:bg-gray-100 hover:text-red-600 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-red-400"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-3.5 w-3.5"
            aria-hidden="true"
          >
            <path d="M3 6h18" />
            <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
            <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
          </svg>
        </button>
      )}
    </div>
  )
}
