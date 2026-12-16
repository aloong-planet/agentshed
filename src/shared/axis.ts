// Trend chart x axis label layout (a pure function shared by both ends, unit testable with measurement
// injected):
// label bars with usage only (total > 0 under the current view) with no evenly spaced filler; a label's text
// depends on the visible label before it (`axisText` in ./trend-labels); when space runs out, thin from right
// to left; labels are pinned to bar centres and clamped at the ends.

export interface AxisLabel {
  /** The corresponding bar index (an index into bars) */
  index: number
  text: string
  /** The label's left edge in x relative to the axis container (px) */
  left: number
}

/** The minimum clear gap between adjacent labels (px) */
export const AXIS_MIN_GAP = 4

export function layoutAxisLabels(
  /** Each bar's first day and its amount */
  bars: Array<{ day: string; total: number }>,
  centers: number[],
  width: number,
  measure: (text: string) => number,
  /** A label's text, given its bar's day and the day of the visible label before it (null for the first) */
  textOf: (day: string, prev: string | null) => string
): AxisLabel[] {
  interface Cand extends AxisLabel {
    day: string
    w: number
  }
  const act: Cand[] = []
  bars.forEach((b, index) => {
    if (b.total <= 0) return
    act.push({ index, day: b.day, text: '', w: 0, left: 0 })
  })
  // The text depends on the previous visible label, and thinning changes the text width →
  // layout and removal iterate to a fixed point.
  // Termination is guaranteed: each round either exits with no removal or removes at least one, so act
  // shrinks monotonically.
  for (;;) {
    let prev: string | null = null
    for (const c of act) {
      c.text = textOf(c.day, prev)
      c.w = measure(c.text)
      // Pinned to the bar centre, with the ends clamped to the edge (leaving a 1px margin)
      c.left = Math.min(Math.max(centers[c.index] - c.w / 2, 1), width - 1 - c.w)
      prev = c.day
    }
    let removed = false
    for (;;) {
      let conflictAt = -1
      for (let i = 1; i < act.length; i++) {
        if (act[i].left < act[i - 1].left + act[i - 1].w + AXIS_MIN_GAP) {
          conflictAt = i
          break
        }
      }
      if (conflictAt < 0) break
      act.splice(conflictAt, 1)
      removed = true
    }
    if (!removed) break
  }
  return act.map((c) => ({ index: c.index, text: c.text, left: c.left }))
}
