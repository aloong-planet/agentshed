// The trend chart's vertical axis: which round amounts it labels and how a label is written (a pure function;
// token-stats::REQ-007/AC-02, token-stats::REQ-007/AC-04). Where a label sits is the chart's own business: it
// shares the bars' scale.

export interface ValueTick {
  value: number
  text: string
}

/** The most labels above 0: one more and they crowd at the chart's height */
const MAX_LABELS = 5

const UNITS: Array<[size: number, suffix: string]> = [
  [1_000_000_000, 'B'],
  [1_000_000, 'M'],
  [1_000, 'k']
]

/** Exact, unlike `fmtTok`, whose rounded thousands would write both 1500 and 2000 as 2k */
function tickText(n: number): string {
  const unit = UNITS.find(([size]) => n >= size)
  return unit ? `${n / unit[0]}${unit[1]}` : String(n)
}

function stepFor(largest: number): number {
  for (let power = 1; ; power *= 10) {
    const step = [power, 2 * power, 5 * power].find((s) => largest / s <= MAX_LABELS)
    if (step) return step
  }
}

/** The labels from 0 up, for a chart whose tallest bar is `largest` tokens; none when nothing was used */
export function valueTicks(largest: number): ValueTick[] {
  // A non-finite figure would never satisfy the search for a step
  if (!Number.isFinite(largest) || largest <= 0) return []
  const step = stepFor(largest)
  return Array.from({ length: Math.floor(largest / step) + 1 }, (_, i) => ({ value: i * step, text: tickText(i * step) }))
}
