// When Claude Code's usage command runs (plan-usage::REQ-014/AC-01, AC-02, AC-05, AC-06, REQ-013/AC-04), over a stand-in
// for the command and a clock of the test's. Finding and running the real one is command.test.ts; a scan's and a run's
// wiring to the card is e2e/plan-usage.spec.ts.
import { describe, expect, it } from 'vitest'
import type { PlanUsage, Snapshot } from '@shared/domain'
import { ClaudeRefresh, withLaterClaudeReading } from './refresh'

const MIN = 60_000
const T0 = Date.UTC(2026, 11, 17, 8, 0)
const reading = (recordedAt?: number): PlanUsage => ({ plan: 'Max (20x)', ...(recordedAt === undefined ? { windows: [] } : { recordedAt, windows: [{ kind: 'weekly_all', usedPercent: 5 }] }) })

type Outcome = 'ran' | 'missing' | Error
/** A command that records a reading at the present unless `records` is off */
function setup(opts: { enabled?: boolean; records?: boolean; outcome?: Outcome } = {}) {
  let now = T0
  let enabled = opts.enabled ?? true
  let records = opts.records ?? true
  let recorded: PlanUsage | undefined
  const runs: number[] = []
  const shown: (number | undefined)[] = []
  const log: string[] = []
  let timer: { at: number; fn: () => void } | null = null
  let held: Promise<void> | null = null
  const refresh = new ClaudeRefresh({
    enabled: () => enabled,
    now: () => now,
    setTimer: (fn, ms) => {
      const mine = { at: now + ms, fn }
      timer = mine
      return () => { if (timer === mine) timer = null }
    },
    run: async () => {
      runs.push(now)
      await held
      if (opts.outcome instanceof Error) throw opts.outcome
      if (records) recorded = reading(now)
      return opts.outcome ?? 'ran'
    },
    reread: () => { shown.push(recorded?.recordedAt); return Promise.resolve(recorded) },
    log: (line) => log.push(line)
  })
  const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))
  return {
    runs, shown, log,
    /** Lets `ms` go by, firing the timer when it falls due */
    async pass(ms: number): Promise<void> {
      const end = now + ms
      while (timer !== null && (timer as { at: number }).at <= end) {
        const due: { at: number; fn: () => void } = timer
        timer = null
        now = due.at
        due.fn()
        await settled()
      }
      now = end
    },
    async scan(usage: PlanUsage | undefined, activity: number | undefined): Promise<void> {
      recorded = usage
      refresh.scanned(usage, activity)
      await settled()
    },
    now: () => now,
    enable: (on: boolean) => { enabled = on },
    record: (on: boolean) => { records = on },
    hold(): () => void {
      let release: () => void = () => undefined
      held = new Promise((resolve) => { release = resolve })
      return () => { held = null; release() }
    },
    settled
  }
}

describe('when the usage command runs (plan-usage::REQ-014/AC-01)', () => {
  it('runs at once after use later than a reading 5 minutes old, and shows what it recorded', async () => {
    const s = setup()
    await s.scan(reading(T0 - 5 * MIN), T0 - 4 * MIN)
    expect(s.runs).toEqual([T0])
    expect(s.shown).toEqual([T0])
    expect(s.log).toEqual([])
  })

  it('waits out the rest of the 5 minutes without another scan', async () => {
    const s = setup()
    await s.scan(reading(T0 - 5 * MIN + 1), T0)
    expect(s.runs).toEqual([])
    await s.pass(1)
    expect(s.runs).toEqual([T0 + 1])
  })

  it.each<[string, PlanUsage | undefined, number | undefined]>([
    ['no use since the reading', reading(T0 - 60 * MIN), T0 - 60 * MIN],
    ['no Claude Code session', reading(T0 - 60 * MIN), undefined],
    ['neither a Claude Code session nor a reading time', reading(), undefined],
    ['neither a plan nor a limit window', undefined, T0]
  ])('does not run with %s', async (_what, usage, activity) => {
    const s = setup()
    await s.scan(usage, activity)
    await s.pass(120 * MIN)
    expect(s.runs).toEqual([])
  })

  it.each([['no reading time', undefined], ['a reading time later than the present', T0 + 24 * 60 * MIN]])('runs with %s', async (_what, at) => {
    const s = setup()
    await s.scan(reading(at), T0 - MIN)
    expect(s.runs).toEqual([T0])
  })

  it('never has two under way, and counts the 5 minutes from a run\'s start', async () => {
    const s = setup()
    const release = s.hold()
    await s.scan(reading(T0 - 10 * MIN), T0)
    await s.pass(6 * MIN)
    await s.scan(reading(T0 - 10 * MIN), T0 + 6 * MIN)
    expect(s.runs).toEqual([T0])
    s.record(false)
    release()
    await s.settled()
    await s.settled()
    // The run brought nothing newer, so the next is 10 minutes after the first one's start
    await s.pass(4 * MIN - 1)
    expect(s.runs).toHaveLength(1)
    await s.pass(1)
    expect(s.runs).toEqual([T0, T0 + 10 * MIN])
  })
})

it('doubles the wait after each run that brings nothing newer, up to an hour, and goes back to 5 minutes with a new reading (plan-usage::REQ-014/AC-02)', async () => {
  const s = setup({ records: false })
  await s.scan(reading(T0 - 5 * MIN), T0)
  await s.pass(195 * MIN)
  const minutes = s.runs.map((at) => (at - T0) / MIN)
  expect(minutes).toEqual([0, 10, 30, 70, 130, 190])
  expect(s.log).toHaveLength(6)
  expect(new Set(s.log)).toEqual(new Set(['claude usage: the usage command ran and recorded nothing newer']))

  // A reading Claude Code made by itself, then use after it
  const at = s.now()
  await s.scan(reading(at), at + 1)
  await s.pass(5 * MIN)
  expect(s.runs.at(-1)).toBe(at + 5 * MIN)
})

it('counts a run that fails to start as one that brought nothing newer, and logs why (plan-usage, Failure modes)', async () => {
  const s = setup({ outcome: new Error('spawn EACCES') })
  await s.scan(reading(T0 - 5 * MIN), T0)
  await s.pass(10 * MIN)
  expect(s.runs).toEqual([T0, T0 + 10 * MIN])
  expect(s.log[0]).toContain('spawn EACCES')
  expect(s.shown).toEqual([])
})

it('tries nothing again once no command was found, and says so once (plan-usage::REQ-014/AC-05)', async () => {
  const s = setup({ outcome: 'missing' })
  await s.scan(reading(T0 - 5 * MIN), T0)
  await s.pass(180 * MIN)
  await s.scan(reading(T0 - 5 * MIN), s.now())
  expect(s.runs).toEqual([T0])
  expect(s.log).toEqual([expect.stringContaining('no claude command was found')])
})

it.each<[string, number | undefined, number | undefined, number | undefined]>([
  ['the run\'s reading over a scan\'s earlier one', T0, T0 + 1, T0 + 1],
  ['the scan\'s over an earlier run\'s', T0 + 1, T0, T0 + 1],
  ['the scan\'s when no run brought one', T0, undefined, T0],
  ['the run\'s when the scan read the record before it had one', undefined, T0, T0],
  ['none when neither has one', undefined, undefined, undefined]
])('a scan shows %s (plan-usage::REQ-014/AC-06)', (_what, scanned, refreshed, shown) => {
  const snap = { sides: { claude: { planUsage: reading(scanned) }, codex: {} } } as unknown as Snapshot
  const after = withLaterClaudeReading(snap, refreshed === undefined ? undefined : reading(refreshed))
  expect(after.sides.claude.planUsage?.recordedAt).toBe(shown)
})

describe('the setting (plan-usage::REQ-013/AC-04)', () => {
  it('runs nothing while off, a wait begun before included, and counts from the next scan once on', async () => {
    const s = setup()
    await s.scan(reading(T0 - MIN), T0)
    s.enable(false)
    await s.pass(30 * MIN)
    await s.scan(reading(T0 - MIN), T0 + 30 * MIN)
    expect(s.runs).toEqual([])
    s.enable(true)
    await s.pass(30 * MIN)
    expect(s.runs).toEqual([])
    await s.scan(reading(T0 - MIN), T0 + 30 * MIN)
    expect(s.runs).toEqual([T0 + 60 * MIN])
  })

  it('uses the reading of a run under way when it was turned off', async () => {
    const s = setup()
    const release = s.hold()
    await s.scan(reading(T0 - 5 * MIN), T0)
    s.enable(false)
    release()
    await s.settled()
    await s.settled()
    expect(s.shown).toEqual([T0])
  })
})
