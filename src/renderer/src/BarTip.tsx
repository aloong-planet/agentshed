// The hover tooltip of a trend chart's bar (token-stats::REQ-008/AC-04).
//
// It is a floating layer over a clipped pane and owes a floating layer's two obligations, as the action buttons'
// tooltip does: the shared surface's viewport positioning escapes the clipping, and the shared hook dismisses it when a
// scroll or a resize makes its measured position stale. It was once a pseudo-element of the bar, which the pane's
// body cut off at the top of a tall bar.
//
// Its size follows its text (a line for each provider), so it is measured before it is placed: it stands above its
// bar, centred on it, moved sideways to stay within the chart and down to stay within the window. Its arrow keeps
// pointing at the bar. It is instant: the native title waits about a second.
import { useLayoutEffect, useRef, useState, type JSX, type RefObject } from 'react'
import type { TrendBar } from '@shared/trend'
import { FloatingBox, TIP_LOOK } from './FloatingBox'
import { useAnchorInvalidation } from './useAnchorInvalidation'

/** Between the bar's top and the layer, which the arrow fills */
const OFFSET = 7
/** Kept between the layer and the window's top edge */
const MARGIN = 8

interface TipAt {
  left: number
  top: number
  /** The bar's middle, from the layer's left edge */
  arrow: number
}

export function BarTip({ chart, bars, day, text, onDismiss }: {
  chart: RefObject<HTMLElement | null>
  /** What the chart draws: a scan can change a bar's height under a resting pointer, and the tooltip's place with it */
  bars: TrendBar[]
  /** The bar's `data-day` */
  day: string
  text: string
  onDismiss: () => void
}): JSX.Element {
  const layer = useRef<HTMLDivElement | null>(null)
  const [at, setAt] = useState<TipAt | null>(null)
  useAnchorInvalidation(true, layer, { onResize: 'dismiss', dismiss: onDismiss })
  useLayoutEffect(() => {
    const box = chart.current?.getBoundingClientRect()
    const bar = chart.current?.querySelector(`.col[data-day="${day}"]`)?.getBoundingClientRect()
    const own = layer.current?.getBoundingClientRect()
    if (!box || !bar || !own) return
    const mid = bar.left + bar.width / 2
    const left = Math.max(box.left, Math.min(mid - own.width / 2, box.right - own.width))
    setAt({ left, top: Math.max(MARGIN, bar.top - OFFSET - own.height), arrow: mid - left })
  }, [chart, bars, day, text])
  return (
    <FloatingBox
      ref={layer}
      className="bar-tip"
      at={{ left: at?.left ?? 0, top: at?.top ?? 0 }}
      style={{ ...TIP_LOOK, visibility: at ? 'visible' : 'hidden' }}
    >
      <div data-testid="bar-tip">{text}</div>
      <i style={{ left: at?.arrow ?? 0 }} />
    </FloatingBox>
  )
}
