// The page's side of operation timings: when an operation began and when its result was drawn. How the page's listeners,
// panes and frames reach these is the assembled app's (e2e/operation-timings.spec.ts).
import { describe, expect, it } from 'vitest'
import type { TimingReport } from '@shared/timings'
import { PageTimings } from './timings'

/** When the page was made: events are stamped from then on, the rest counts from 1970 */
const MADE = 500_000

function page() {
  let now = MADE
  const frames: (() => void)[] = []
  const reports: TimingReport[] = []
  const timings = new PageTimings({
    report: (seen) => reports.push(seen),
    now: () => now,
    elapsed: () => now - MADE,
    frame: (drawn) => frames.push(drawn)
  })
  return {
    timings,
    reports,
    /** An event stamped with one moment, which the page gets to at another */
    event: (type: string, stamped: number, handled = stamped): void => {
      now = handled
      timings.saw({ type, timeStamp: stamped - MADE })
    },
    at: (moment: number): void => { now = moment },
    /** The next frame, with everything on the page so far */
    draw: (moment: number): void => {
      now = moment
      for (const drawn of frames.splice(0)) drawn()
    }
  }
}

describe('an operation an input begins', () => {
  it('runs from the click, however late the page gets to it, until the frame with what it waits for', () => {
    const p = page()
    p.event('pointerdown', 599_900, 600_240)
    p.event('click', 600_000, 600_250)
    p.timings.began('open-session', 'a.jsonl')
    p.at(600_400)
    p.timings.ended('open-session', 'a.jsonl', true)
    p.draw(600_416)
    expect(p.reports).toEqual([{ operation: 'open-session', start: 600_000, end: 600_416 }])
  })

  it.each([
    ['the key pressed for it', [['keydown', 600_000], ['input', 600_250]], 600_000],
    ['itself with no key held', [['keydown', 599_000], ['keyup', 599_100], ['input', 600_250]], 600_250],
    ['itself when the key was let go in another window', [['keydown', 599_000], ['blur', 599_100], ['input', 600_250]], 600_250]
  ] as const)('starts, for a change of a text box, with %s', (_name, events, start) => {
    const p = page()
    for (const [type, stamped] of events) p.event(type, stamped)
    p.timings.began('search-all', 'word')
    p.timings.ended('search-all', 'word', true)
    p.draw(600_500)
    expect(p.reports).toEqual([{ operation: 'search-all', start, end: 600_500 }])
  })

  it('ends with its own content only, counting from its last beginning', () => {
    const p = page()
    p.event('click', 600_000)
    p.timings.began('open-project', '/a')
    p.event('click', 601_000)
    p.timings.began('open-project', '/b')
    p.timings.ended('open-project', '/a', true)
    p.timings.ended('open-session', '/b', true)
    p.draw(601_100)
    expect(p.reports).toEqual([])
    p.timings.ended('open-project', '/b', true)
    p.draw(601_200)
    // On the page still, and waited for no more
    p.timings.ended('open-project', '/b', true)
    p.draw(601_300)
    expect(p.reports).toEqual([{ operation: 'open-project', start: 601_000, end: 601_200 }])
  })

  // operation-timings::REQ-003/AC-01
  it.each(['keydown', 'pointerdown'])('is not reported with a %s before its result is drawn', (press) => {
    const p = page()
    p.event('keydown', 600_000)
    p.event('click', 600_000)
    p.timings.began('open-turn', 'a.jsonl#0')
    p.timings.ended('open-turn', 'a.jsonl#0', true)
    p.event(press, 600_001)
    p.draw(600_016)
    expect(p.reports).toEqual([])
  })

  // operation-timings::REQ-003/AC-05
  it.each<[string, [pressed: 'a' | 'a with Enter' | 'b' | 'a search for a' | 'Shift', at: number, onItsWay?: boolean][], number | null]>([
    ['runs from the first time it was asked for, however often it is asked for again on its way', [['a', 600_000], ['a', 600_200, true], ['a', 601_000, true]], 600_000],
    ['runs from the first time it was asked for with a key as well, whose click has the time of the key', [['a with Enter', 600_000], ['a with Enter', 600_200, true]], 600_000],
    ['is not reported with something else pressed before it was asked for again', [['a', 600_000], ['Shift', 600_100], ['a', 600_200, true]], null],
    ['is not reported with something else pressed after it was asked for again', [['a', 600_000], ['a', 600_200, true], ['Shift', 600_300]], null],
    ['runs from the last time it was asked for when it was not on its way any more', [['a', 600_000], ['a', 600_200]], 600_200],
    ['runs from when it was asked for with something else on its way', [['b', 600_000], ['a', 600_200, true]], 600_200],
    ['runs from when it was asked for though a search for its name was waited for', [['a search for a', 600_000], ['a', 600_200, true]], 600_200]
  ])('%s', (_name, inputs, start) => {
    const p = page()
    for (const [pressed, at, onItsWay] of inputs) {
      const byKey = pressed === 'Shift' || pressed === 'a with Enter'
      p.event(byKey ? 'keydown' : 'pointerdown', byKey ? at : at - 50)
      if (pressed === 'Shift') continue
      p.event('click', at)
      if (pressed === 'a search for a') p.timings.began('search-all', 'a')
      else p.timings.began('open-session', pressed === 'b' ? 'b' : 'a', onItsWay)
    }
    p.timings.ended('open-session', 'a', true)
    p.draw(601_500)
    expect(p.reports).toEqual(start === null ? [] : [{ operation: 'open-session', start, end: 601_500 }])
  })

  // operation-timings::REQ-003/AC-03
  it('is not reported when its content fails to come, nor once the content comes after all', () => {
    const p = page()
    p.event('click', 600_000)
    p.timings.began('open-turn', 'a.jsonl#0')
    p.timings.ended('open-turn', 'a.jsonl#0', false)
    p.draw(600_100)
    p.timings.ended('open-turn', 'a.jsonl#0', true)
    p.draw(600_200)
    expect(p.reports).toEqual([])
  })

  it('that folds or unfolds what the page holds waits for the next frame alone', () => {
    const p = page()
    p.event('click', 600_000, 600_020)
    p.timings.folded()
    p.draw(600_032)
    expect(p.reports).toEqual([{ operation: 'fold', start: 600_000, end: 600_032 }])
  })
})

describe('the window', () => {
  it('reports the focus as it comes, with the next frame', () => {
    const p = page()
    p.at(600_000)
    p.timings.focused()
    p.draw(600_016)
    expect(p.reports).toEqual([{ operation: 'return', start: 600_000, end: 600_016 }])
  })

  // operation-timings::REQ-003/AC-02, which the main process judges
  it('says with every operation when it last came into view', () => {
    const p = page()
    p.at(600_000)
    p.timings.shown()
    p.at(601_000)
    p.timings.shown()
    p.event('click', 602_000)
    p.timings.folded()
    p.draw(602_016)
    expect(p.reports).toEqual([{ operation: 'fold', start: 602_000, end: 602_016, shown: 601_000 }])
  })
})

describe("a snapshot's figures", () => {
  const saved = { from: 'an earlier run' }
  const scanned = { from: 'a scan' }

  it("are reported with the first frame and the saved figures' once a scan's are drawn", () => {
    const p = page()
    p.timings.changed(null, true)
    p.draw(600_000)
    p.timings.took('saved')
    p.timings.changed(saved, true)
    p.draw(600_100)
    p.timings.took('scan')
    p.timings.changed(scanned, true)
    p.draw(603_000)
    // Still on the page: going from one page to another is no scan, nor is a change to the snapshot by itself
    p.timings.changed(scanned, true)
    p.draw(604_000)
    p.timings.changed({ ...scanned, usage: 'read since' }, true)
    p.draw(605_000)
    expect(p.reports).toEqual([{ operation: 'figures', start: 603_000, end: 603_000, firstFrame: 600_000, savedShown: 600_100 }])
  })

  it('leave out the saved ones that a scan replaced before a frame showed them', () => {
    const p = page()
    p.timings.took('saved')
    p.timings.changed(saved, true)
    p.timings.took('scan')
    p.timings.changed(scanned, true)
    p.draw(600_000)
    expect(p.reports).toEqual([{ operation: 'figures', start: 600_000, end: 600_000, firstFrame: 600_000 }])
  })

  it('are drawn with the change that puts them on the page, whatever else it brings, and not with one before it', () => {
    const p = page()
    p.timings.changed(saved, false)
    p.timings.took('scan')
    p.timings.changed(saved, true)
    p.draw(600_000)
    p.timings.changed({ ...scanned, and: 'more' }, true)
    p.draw(600_100)
    expect(p.reports).toEqual([{ operation: 'figures', start: 600_100, end: 600_100, firstFrame: 600_000 }])
  })

  // operation-timings::REQ-003/AC-06
  it('that no page showed as they came are never reported', () => {
    const p = page()
    p.timings.took('saved')
    p.timings.changed(saved, false)
    p.draw(600_000)
    p.timings.took('scan')
    p.timings.changed(scanned, false)
    p.draw(600_100)
    p.timings.changed(scanned, true)
    p.draw(660_000)
    expect(p.reports).toEqual([])
    p.timings.took('scan')
    p.timings.changed({ from: 'the next scan' }, true)
    p.draw(900_000)
    expect(p.reports).toEqual([{ operation: 'figures', start: 900_000, end: 900_000, firstFrame: 600_000 }])
  })
})
