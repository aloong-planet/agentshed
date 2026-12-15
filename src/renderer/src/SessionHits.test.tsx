// @vitest-environment jsdom
// Which characters a hit row marks (session-view::REQ-002/AC-01): `Highlight` rendered, read back as its runs of
// text, each marked or plain. The keyword is found case-insensitively, as global search's `includes` finds it, and a
// mark covers the text's own characters, also when a letter lowers to a different number of UTF-16 units (İ U+0130
// lowers to i and U+0307).
//
// And that a card drawn again looks for the keyword in no row again: the cost is in the length of the questions, and the
// display clock draws every card each second. Counted on `occurrences`, since the drawn rows are the same either way.
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DisplayClock } from './DisplayClock'
import { LanguageProvider } from './language'
import { occurrences } from './occurrences'
import { Highlight, SessionHitCard } from './SessionHits'

vi.mock('./occurrences', async (original) => {
  const actual = await original<typeof import('./occurrences')>()
  return { ...actual, occurrences: vi.fn(actual.occurrences) }
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

/** The rendered runs as [text, marked] pairs, empty runs dropped */
function runs(text: string, needle: string): [string, boolean][] {
  const { container } = render(<Highlight text={text} needle={needle} />)
  return Array.from(container.childNodes)
    .filter((n) => (n.textContent ?? '') !== '')
    .map((n): [string, boolean] => [n.textContent ?? '', n.nodeName === 'MARK'])
}

const DOT_ABOVE = String.fromCharCode(0x307)

describe('Highlight', () => {
  it('marks a keyword that differs from the text only in the case of a non-ASCII letter', () => {
    expect(runs('Énergie du plan', 'énergie')).toEqual([
      ['Énergie', true],
      [' du plan', false]
    ])
  })

  it('marks the characters of the keyword itself when a letter before it lowers to two units', () => {
    expect(runs('İstanbul trip plan', 'plan')).toEqual([
      ['İstanbul trip ', false],
      ['plan', true]
    ])
  })

  it('marks the whole occurrence when a letter inside it lowers to two units', () => {
    expect(runs('Trip to İSTANBUL now', `i${DOT_ABOVE}stanbul`)).toEqual([
      ['Trip to ', false],
      ['İSTANBUL', true],
      [' now', false]
    ])
  })

  it('marks every occurrence after a letter that lowers to two units', () => {
    expect(runs('a İ a', 'a')).toEqual([
      ['a', true],
      [' İ ', false],
      ['a', true]
    ])
  })

  it('marks an occurrence among characters outside the basic plane without cutting one in two', () => {
    const smile = String.fromCodePoint(0x1f600)
    expect(runs(`${smile}plan${smile}`, `plan${smile}`)).toEqual([
      [smile, false],
      [`plan${smile}`, true]
    ])
  })
})

describe('SessionHitCard', () => {
  it('looks for the keyword in no row again when the clock ticks or the card is drawn with the same hits', () => {
    vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} })
    vi.useFakeTimers()
    // Asked half a second short of a day ago, which is where "today" ends
    const at = Date.now() - 86_400_000 + 500
    const card = (needle: string): JSX.Element => (
      <LanguageProvider lang="en">
        <DisplayClock>
          <SessionHitCard
            side="claude"
            title="Plan"
            forkState="none"
            hits={[{ i: 1, text: 'the plan for today', at }, { i: 2, text: 'a body with the plan', at, inBody: true }]}
            needle={needle}
            onOpen={() => {}}
            onOpenHit={() => {}}
          />
        </DisplayClock>
      </LanguageProvider>
    )
    const looked = vi.mocked(occurrences)
    const { container, rerender } = render(card('plan'))
    const times = (): (string | null)[] => [...container.querySelectorAll('.hit .d')].map((el) => el.textContent)
    expect(times()).toEqual(['today', 'today'])

    looked.mockClear()
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    // The tick did draw the card again
    expect(times()).toEqual(['yesterday', 'yesterday'])
    rerender(card('plan'))
    expect(looked).not.toHaveBeenCalled()

    rerender(card('the'))
    expect(looked).toHaveBeenCalled()
    expect([...container.querySelectorAll('mark')].map((el) => el.textContent)).toEqual(['the', 'the'])
  })
})
