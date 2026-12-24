// Which request an operation waited for (operation-timings::REQ-002): the page's side and the main process's each keep the
// latest ones of a channel and pick by the same rule.
import { describe, expect, it } from 'vitest'
import { rememberRequest, requestWithin, type RequestSeen } from './timings'

describe('the request an operation waited for', () => {
  it('is the last one asked and answered between two moments, the moments themselves included', () => {
    const seen = [{ from: 99, to: 150 }, { from: 100, to: 120 }, { from: 130, to: 200 }, { from: 140, to: 201 }]
    expect(requestWithin(seen, 100, 200)).toEqual({ from: 130, to: 200 })
    expect(requestWithin(seen, 100, 199)).toEqual({ from: 100, to: 120 })
    expect(requestWithin(seen, 101, 129)).toBeUndefined()
  })

  it('is still known when seven others were answered after it', () => {
    const seen: RequestSeen[] = []
    for (let i = 0; i < 9; i++) rememberRequest(seen, { from: i * 10, to: i * 10 + 5 })
    expect(requestWithin(seen, 0, 9)).toBeUndefined()
    expect(requestWithin(seen, 10, 19)).toEqual({ from: 10, to: 15 })
    expect(requestWithin(seen, 80, 89)).toEqual({ from: 80, to: 85 })
  })
})
