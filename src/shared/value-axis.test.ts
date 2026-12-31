import { describe, it, expect } from 'vitest'
import type { Language } from './i18n'
import { valueTicks } from './value-axis'

const texts = (largest: number, lang: Language = 'en'): string[] => valueTicks(lang, largest).map((t) => t.text)

describe('valueTicks', () => {
  it.each([
    // The smallest step is one token
    [1, ['0', '1']],
    // Five labels is the limit, so one token more moves to the next step
    [6, ['0', '2', '4', '6']],
    [1_000, ['0', '200', '400', '600', '800', '1k']],
    [1_001, ['0', '500', '1k']],
    // Half steps are written exactly, never rounded onto their neighbour
    [2_500, ['0', '500', '1k', '1.5k', '2k', '2.5k']],
    [2_501, ['0', '1k', '2k']],
    [2_000_000_000, ['0', '500M', '1B', '1.5B', '2B']]
  ])('a largest day of %i', (largest, expected) => {
    expect(texts(largest)).toEqual(expected)
  })

  it.each([
    [2_500, ['0', '500', '1000', '1500', '2000', '2500']],
    [10_000, ['0', '2000', '4000', '6000', '8000', '1万']],
    [25_000, ['0', '5000', '1万', '1.5万', '2万', '2.5万']],
    [49_000_000, ['0', '1000万', '2000万', '3000万', '4000万']],
    [100_000_000, ['0', '2000万', '4000万', '6000万', '8000万', '1亿']],
    [250_000_000, ['0', '5000万', '1亿', '1.5亿', '2亿', '2.5亿']]
  ])('a largest day of %i, in Chinese', (largest, expected) => {
    expect(texts(largest, 'zh')).toEqual(expected)
  })

  it('each label carries the amount it is drawn at', () => {
    expect(valueTicks('en', 1_700).map((t) => t.value)).toEqual([0, 500, 1_000, 1_500])
  })

  it('no usage: no labels', () => {
    expect(valueTicks('en', 0)).toEqual([])
  })
})
