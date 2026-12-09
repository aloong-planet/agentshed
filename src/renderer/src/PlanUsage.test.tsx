// @vitest-environment jsdom
// The rings as the side card draws them, under the display clock: what they read changes with the clock alone, and an
// agent-given name is drawn as its text.
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PlanUsage } from '@shared/domain'
import { DisplayClock } from './DisplayClock'
import { LanguageProvider } from './language'
import { PlanUsageRings } from './PlanUsage'

const T0 = new Date(2026, 11, 9, 10, 0, 0).getTime()
const MIN = 60_000

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(T0)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function draw(usage: PlanUsage): HTMLElement {
  return render(
    <DisplayClock>
      <LanguageProvider lang="en">
        <PlanUsageRings usage={usage} side="claude" />
      </LanguageProvider>
    </DisplayClock>
  ).container
}

describe('PlanUsageRings', () => {
  it('plan-usage::REQ-009/AC-02: the label, the figure and the tooltip follow the clock past a minute and past a reset, with no new reading', () => {
    const resetsAt = T0 + 138 * MIN + 30_000
    const c = draw({ recordedAt: T0, windows: [{ kind: 'weekly_all', usedPercent: 40, resetsAt }] })
    const read = (): [string | null, string | null, string | null] =>
      [c.querySelector('.quota > .quota-reset')?.textContent ?? null, c.querySelector('.quota-pct')?.textContent ?? null,
        c.querySelector('.quota-w')?.getAttribute('title')?.split('\n').at(-1) ?? null]
    expect(read()).toEqual(['Resets in 2h 18m', '60%', 'Claude Code recorded this just now'])
    act(() => { vi.advanceTimersByTime(31_000) })
    expect(read()).toEqual(['Resets in 2h 17m', '60%', 'Claude Code recorded this just now'])
    act(() => { vi.advanceTimersByTime(138 * MIN) })
    expect(read()).toEqual(['Starts with your next use', '100%', 'The last record was 2 h ago'])
  })

  it('plan-usage::REQ-008/AC-02: a later reading that adds a window before the others keeps each drawn window\'s ring', () => {
    const tree = (usage: PlanUsage): JSX.Element => (
      <DisplayClock>
        <LanguageProvider lang="en">
          <PlanUsageRings usage={usage} side="claude" />
        </LanguageProvider>
      </DisplayClock>
    )
    const weekly = { kind: 'weekly_all', usedPercent: 40 } as const
    const fable = { kind: 'weekly_scoped', name: 'Fable', usedPercent: 73 } as const
    const { container: c, rerender } = render(tree({ recordedAt: T0, windows: [weekly, fable] }))
    for (const w of c.querySelectorAll('.quota-w'))
      w.querySelector('.quota-arc')?.setAttribute('data-drawn-for', w.querySelector('.quota-name')?.textContent ?? '')
    rerender(tree({ recordedAt: T0, windows: [{ kind: 'session', usedPercent: 5 }, weekly, fable] }))
    expect([...c.querySelectorAll('.quota-w')].map((w) =>
      [w.querySelector('.quota-name')?.textContent, w.querySelector('.quota-arc')?.getAttribute('data-drawn-for') ?? null]))
      .toEqual([['5-hour', null], ['Weekly', 'Weekly'], ['Fable', 'Fable']])
  })

  it('plan-usage::REQ-008/AC-02: a ring drawn again on the page\'s return starts at the share it last showed, with no sweep', () => {
    const tree = (usedPercent: number): JSX.Element => (
      <DisplayClock>
        <LanguageProvider lang="en">
          <PlanUsageRings usage={{ recordedAt: T0, windows: [{ kind: 'minutes', minutes: 300, usedPercent }] }} side="codex" />
        </LanguageProvider>
      </DisplayClock>
    )
    const arc = (c: HTMLElement): [string | undefined, string | undefined] => {
      const el = c.querySelector<SVGCircleElement>('.quota-arc')
      return [el?.getAttribute('class') ?? undefined, el?.style.strokeDashoffset]
    }
    // The window's first drawing sweeps; the part of the circumference not drawn, 2 * pi * 12 * (1 - 60 / 100)
    const first = render(tree(40))
    expect(arc(first.container)).toEqual(['quota-arc', '30.16'])
    first.unmount()
    // Drawn again with the same share: still, at that share
    const again = render(tree(40))
    expect(arc(again.container)).toEqual(['quota-arc quota-arc-still', '30.16'])
    again.unmount()
    // Drawn again after a new reading: still, first at the share it last showed, then at the new share once a frame
    // has passed; 2 * pi * 12 * (1 - 30 / 100)
    const moved = render(tree(70))
    expect(arc(moved.container)).toEqual(['quota-arc quota-arc-still', '30.16'])
    act(() => { vi.advanceTimersByTime(50) })
    expect(arc(moved.container)).toEqual(['quota-arc quota-arc-still', '52.78'])
  })

  it('plan-usage::REQ-006/AC-04: windows none of which has a reset time carry no label and keep no empty line for one', () => {
    const c = draw({ recordedAt: T0, windows: [{ kind: 'weekly_all', usedPercent: 40 }, { kind: 'session', usedPercent: 5 }] })
    expect(c.querySelectorAll('.quota-w')).toHaveLength(2)
    expect(c.querySelectorAll('.quota-reset, .quota-blank')).toHaveLength(0)
  })

  it('plan-usage, Failure modes: a model name holding markup is drawn as its text', () => {
    const name = '<b>Fable</b><a href="https://example.com">x</a><img src=x onerror="alert(1)">'
    const c = draw({ recordedAt: T0, windows: [{ kind: 'weekly_scoped', name, usedPercent: 1 }] })
    expect(c.querySelector('.quota-name')?.textContent).toBe(name)
    expect(c.querySelectorAll('.quota-w b, .quota-w a, .quota-w img')).toHaveLength(0)
    expect(c.querySelector('.quota-w')?.getAttribute('title')?.split('\n')[0]).toBe(`${name} weekly limit: 99% left (1% used)`)
  })
})
