// Where a hit row starts when its keyword would be out of view (session-view::REQ-002): a pure function seam, given
// the question and the keyword → the text from the beginning, from 20 characters before the first occurrence, and from
// the occurrence itself, the last two after an ellipsis, none longer than a row is given. Which of them a row shows is
// decided by laying the row out, in the e2e cases.
import { describe, expect, it } from 'vitest'
import { hitWindow, ROW_TEXT } from './hit-window'

const THIRTY = '0123456789'.repeat(3)

describe('hitWindow', () => {
  it('starts 20 characters before the first occurrence, after an ellipsis (AC-02)', () => {
    expect(hitWindow(`${THIRTY}quokka and more`, 'quokka').before).toBe('…01234567890123456789quokka and more')
  })

  it('or at the occurrence itself, after an ellipsis (AC-03)', () => {
    expect(hitWindow(`${THIRTY}quokka and more`, 'quokka').at).toBe('…quokka and more')
  })

  it('moves nothing when the keyword opens the question, or is not in it', () => {
    expect(hitWindow('quokka first, then the rest', 'quokka')).toMatchObject({ before: null, at: null })
    expect(hitWindow('no such word here', 'quokka')).toMatchObject({ before: null, at: null })
    expect(hitWindow('anything', '')).toMatchObject({ before: null, at: null })
  })

  it('has no 20-character window when the keyword lies within the first 20 characters, but can still start at it', () => {
    expect(hitWindow('twelve chars quokka x', 'quokka')).toMatchObject({ before: null, at: '…quokka x' })
  })

  it('counts a character outside the basic plane once and never cuts one in two', () => {
    const smile = String.fromCodePoint(0x1f600)
    // 25 emoji and a space: counting code units, the 20-before cut would land inside an emoji
    const { before, at } = hitWindow(`${smile.repeat(25)} quokka`, 'quokka')
    expect(before).toBe(`…${smile.repeat(19)} quokka`)
    expect(at).toBe('…quokka')
    expect(before).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/)
  })

  it('takes the first occurrence, whatever its case', () => {
    expect(hitWindow('abcdefghijklmnopqrstuvwxyQuokka one, quokka two', 'quokka').before).toBe('…fghijklmnopqrstuvwxyQuokka one, quokka two')
  })

  it('finds an occurrence that differs from the keyword only in the case of a non-ASCII letter', () => {
    expect(hitWindow(`${THIRTY}Énergie x`, 'énergie').before).toBe('…01234567890123456789Énergie x')
  })

  it('counts its characters in the text itself when a letter before the occurrence lowers to two units', () => {
    // İ (U+0130) lowers to two units: an offset found in the lowered text lands one character late in the text
    expect(hitWindow(`İ${THIRTY}quokka and more`, 'quokka')).toMatchObject({
      before: '…01234567890123456789quokka and more',
      at: '…quokka and more'
    })
  })

  it('gives a short question whole, and a long one only as much as a row is given, with an ellipsis for the rest', () => {
    expect(hitWindow(`${THIRTY}quokka and more`, 'quokka').full).toBe(`${THIRTY}quokka and more`)
    const long = `${THIRTY}quokka ${'x'.repeat(100_000)}`
    const { full, before, at } = hitWindow(long, 'quokka')
    expect(full).toBe(`${long.slice(0, ROW_TEXT)}…`)
    expect(before).toBe(`…${long.slice(10, 10 + ROW_TEXT)}…`)
    expect(at).toBe(`…${long.slice(30, 30 + ROW_TEXT)}…`)
  })

  it('has no text from the beginning when the first occurrence does not end within what a row is given', () => {
    const before = (n: number): string => 'x'.repeat(n)
    expect(hitWindow(`${before(ROW_TEXT - 6)}quokka`, 'quokka').full).toBe(`${before(ROW_TEXT - 6)}quokka`)
    const past = hitWindow(`${before(ROW_TEXT - 5)}quokka`, 'quokka')
    expect(past).toEqual({ full: null, before: `…${before(20)}quokka`, at: '…quokka' })
  })

  it('never cuts a character outside the basic plane in two at the end either', () => {
    const smile = String.fromCodePoint(0x1f600)
    expect(hitWindow(`x${smile.repeat(ROW_TEXT)}`, 'x').full).toBe(`x${smile.repeat(ROW_TEXT / 2 - 1)}…`)
  })
})
