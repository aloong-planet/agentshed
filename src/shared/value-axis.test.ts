import { describe, it, expect } from 'vitest'
import { valueTicks } from './value-axis'

const texts = (largest: number): string[] => valueTicks(largest).map((t) => t.text)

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

  it('each label carries the amount it is drawn at', () => {
    expect(valueTicks(1_700).map((t) => t.value)).toEqual([0, 500, 1_000, 1_500])
  })

  it('no usage: no labels', () => {
    expect(valueTicks(0)).toEqual([])
  })
})
