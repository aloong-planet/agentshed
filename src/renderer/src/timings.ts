// Operation timings (docs/specs/operation-timings.md), the page's side: when an operation the user waits for began, and
// when its result was drawn. The main process adds what only it sees, decides what counts and writes the line.
import { useLayoutEffect } from 'react'
import type { AskingOperation, SeenOperation, TimingReport } from '@shared/timings'

/** What the page's timings read and tell */
export interface TimingPorts {
  report: (seen: TimingReport) => void
  /** Milliseconds since 1970 */
  now: () => number
  /** The clock events are stamped by, in milliseconds since the page was made */
  elapsed: () => number
  /** Calls back once the next frame has been drawn */
  frame: (drawn: () => void) => void
}

/** An input on the page's clock, and the same moment since 1970 */
interface Input {
  at: number
  start: number
}

export class PageTimings {
  /** The last key or pointer button to go down, and the one before it */
  private pressedAt = -Infinity
  private pressedBefore = -Infinity
  /** The key held down */
  private keyAt: number | null = null
  /** The last click, or change of a text box */
  private inputAt = -Infinity
  /** The operation begun last, until its content is on the page */
  private waiting: { operation: AskingOperation; target: string; input: Input } | null = null
  private shownAt: number | undefined
  /** Where the snapshot the window took in last is from, until it is on the page */
  private taken: 'saved' | 'scan' | null = null
  private onPage: object | null = null
  private scanOnPage = false
  private firstFrame: number | undefined
  private savedShown: number | undefined

  constructor(private readonly ports: TimingPorts) {}

  /** Every press, release, click and change of a text box, before the page handles it */
  saw({ type, timeStamp }: Pick<Event, 'type' | 'timeStamp'>): void {
    if (type === 'keydown' || type === 'pointerdown') {
      this.pressedBefore = this.pressedAt
      this.pressedAt = timeStamp
    }
    if (type === 'keydown') this.keyAt = timeStamp
    else if (type === 'keyup' || type === 'blur') this.keyAt = null
    else if (type === 'click') this.inputAt = timeStamp
    // A change of a text box is stamped when the page gets to it; the key that makes it has the system's time
    else if (type === 'input') this.inputAt = this.keyAt ?? timeStamp
  }

  /** The input being handled begins an operation, which waits for `target`. What the page draws next may be on its way
   * already: with `onItsWay`, an input that asks for the target waited for leaves that operation running
   * (operation-timings::REQ-003/AC-05) */
  began(operation: AskingOperation, target: string, onItsWay = false): void {
    const w = this.waiting
    if (onItsWay && w?.operation === operation && w.target === target) {
      // Its own press was the last one, and does not count; one before it that came after the operation's input does
      if (this.pressedBefore <= w.input.at) w.input.at = this.inputAt
      return
    }
    this.waiting = { operation, target, input: this.input() }
  }

  /** `target` is on the page for the next frame, or has failed to come */
  ended(operation: AskingOperation, target: string, ok: boolean): void {
    const w = this.waiting
    if (w?.operation !== operation || w.target !== target) return
    this.waiting = null
    if (ok) this.finish(operation, w.input)
  }

  /** The input being handled folds or unfolds what the page holds, for the next frame */
  folded(): void {
    this.finish('fold', this.input())
  }

  /** The window has the focus */
  focused(): void {
    const start = this.ports.now()
    this.ports.frame(() => this.report('return', start))
  }

  /** The window is in view again */
  shown(): void {
    this.shownAt = this.ports.now()
  }

  /** The window takes in a snapshot: the one an earlier run saved, or a scan's */
  took(from: 'saved' | 'scan'): void {
    this.taken = from
  }

  /** What the page holds has changed for the next frame: its snapshot, or whether it shows a snapshot's figures at all */
  changed(snapshot: object | null, showsFigures: boolean): void {
    const came = snapshot === this.onPage ? null : this.taken
    this.onPage = snapshot
    if (came !== null) this.taken = null
    if (came === 'scan') this.scanOnPage = true
    this.ports.frame(() => {
      const at = this.ports.now()
      this.firstFrame ??= at
      if (!showsFigures) return
      if (came === 'scan') this.report('figures', at, { firstFrame: this.firstFrame, savedShown: this.savedShown })
      // A scan's figures can take the place of the saved ones before a frame shows them
      else if (came === 'saved' && !this.scanOnPage) this.savedShown = at
    })
  }

  private input(): Input {
    return { at: this.inputAt, start: this.ports.now() - (this.ports.elapsed() - this.inputAt) }
  }

  /** Reports an operation an input began once the next frame is drawn, unless something was pressed after that input
   * (operation-timings::REQ-003/AC-01) */
  private finish(operation: AskingOperation | 'fold', input: Input): void {
    this.ports.frame(() => {
      if (this.pressedAt <= input.at) this.report(operation, input.start)
    })
  }

  private report(operation: SeenOperation, start: number, moments: Partial<TimingReport> = {}): void {
    this.ports.report({ operation, start, end: this.ports.now(), shown: this.shownAt, ...moments })
  }
}

/** The page's timings in a run that keeps a record, null in any other (operation-timings::US-001/AC-02) */
export let timings: PageTimings | null = null

/** Starts them, before the page draws anything */
export function startTimings(): void {
  const report = window.agentshed.recordTiming
  if (report === null) return
  const started = new PageTimings({
    report,
    now: () => Date.now(),
    elapsed: () => performance.now(),
    // The callback runs before the frame is drawn, and a timer it sets after
    frame: (drawn) => requestAnimationFrame(() => setTimeout(drawn))
  })
  timings = started
  for (const type of ['keydown', 'keyup', 'pointerdown', 'click', 'input', 'blur']) {
    window.addEventListener(type, (e) => started.saw(e), true)
  }
  window.addEventListener('focus', () => started.focused())
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') started.shown()
  })
}

/** Ends the operation that waits for `target` once the page draws what came of it; undefined until it does */
export function useShown(operation: AskingOperation, target: string, result: { ok: boolean } | undefined): void {
  const ok = result?.ok
  useLayoutEffect(() => {
    if (ok !== undefined) timings?.ended(operation, target, ok)
  }, [operation, target, ok])
}
