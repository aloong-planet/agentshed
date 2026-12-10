// The plan usage read ahead of a scan, apart from it (plan-usage::REQ-009/AC-03 and the failure mode "the reading ahead
// of the scan fails"). The wiring in doScan — the window and the held snapshot taking a reading — is proved by the e2e case
// in e2e/plan-usage.spec.ts; a failing read is not driven end to end, as no seam makes the scan worker's read fail.
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import type { EarlyPlanUsage } from '@shared/domain'
import { readPlanUsageAhead } from './plan-usage-ahead'

const early: EarlyPlanUsage = { codex: { plan: 'Pro 200', recordedAt: 1_000, windows: [{ kind: 'minutes', minutes: 300, usedPercent: 40 }] } }
/** Lets every settled promise's handlers run */
const drained = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

let error: MockInstance
beforeEach(() => {
  error = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  error.mockRestore()
})

describe('plan usage read ahead of a scan (plan-usage::REQ-009/AC-03)', () => {
  it('shows a reading that comes before the scan settles', async () => {
    const show = vi.fn()
    readPlanUsageAhead(() => Promise.resolve(early), show)
    await drained()
    expect(show.mock.calls).toEqual([[early]])
    expect(error).not.toHaveBeenCalled()
  })

  it('drops a reading that comes once the scan has settled', async () => {
    const show = vi.fn()
    let answer: (value: EarlyPlanUsage) => void = () => {}
    const ahead = readPlanUsageAhead(() => new Promise((resolve) => { answer = resolve }), show)
    ahead.settle()
    answer(early)
    await drained()
    expect(show).not.toHaveBeenCalled()
  })

  // The failure mode: nothing shows, it is logged, and the caller is given nothing to wait on, so the scan goes on
  it.each([
    ['fails later', () => Promise.reject(new Error('worker gone'))],
    ['fails at once', () => { throw new Error('worker gone') }],
    ['gives what the contract refuses', () => Promise.resolve({ grok: early.codex } as unknown as EarlyPlanUsage)]
  ])('shows nothing and logs when the read %s', async (_what, read) => {
    const show = vi.fn()
    const ahead = readPlanUsageAhead(read, show)
    expect(ahead).not.toBeInstanceOf(Promise)
    await drained()
    expect(show).not.toHaveBeenCalled()
    expect(error).toHaveBeenCalledTimes(1)
    expect(String(error.mock.calls[0]?.[0])).toContain('[plan-usage]')
  })
})
