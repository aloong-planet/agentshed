// When Claude Code's usage command runs (plan-usage::REQ-014/AC-01, AC-02, AC-05, AC-06, REQ-013/AC-04): one controller in
// the main process, told of each scan's end. What a run is, and where the command is found, is ./command.ts.
//
// Success is the recorded reading's time moving: the command exits 0 and prints the recorded figures when its own query
// fails, so its exit code and output tell nothing (plan-usage, Failure modes).
import type { PlanUsage, Snapshot } from '@shared/domain'
import { withEarlyPlanUsage } from '@shared/early-plan-usage'

/** The wait since the later of the reading and the last run (plan-usage::REQ-014/AC-01), doubling after each run that
 * brought nothing newer, up to the longest (AC-02) */
export const REFRESH_INTERVAL_MS = 5 * 60_000
export const LONGEST_WAIT_MS = 60 * 60_000

export interface ClaudeRefreshDeps {
  /** Whether the setting allows a run (plan-usage::REQ-013) */
  enabled(): boolean
  now(): number
  /** Calls `fn` once after `ms`; what it returns cancels that */
  setTimer(fn: () => void, ms: number): () => void
  /** Runs the command to its end; 'missing' when there is no command to run. Rejects when the run failed to start */
  run(): Promise<'ran' | 'missing'>
  /** Reads Claude Code's record again and shows it; resolves to that reading */
  reread(): Promise<PlanUsage | undefined>
  log(line: string): void
}

/**
 * A scan's snapshot with the reading a run brought while the scan was under way, when the scan read the record before the
 * run wrote it: its own reading is then earlier, or is none. `refreshed` is never from before the scan, whose own reading
 * of none would mean that the account signed in has changed or the record is gone.
 */
export function withLaterClaudeReading(snap: Snapshot, refreshed: PlanUsage | undefined): Snapshot {
  const at = snap.sides.claude.planUsage?.recordedAt
  return refreshed?.recordedAt !== undefined && (at === undefined || refreshed.recordedAt > at) ? withEarlyPlanUsage(snap, { claude: refreshed }) : snap
}

export class ClaudeRefresh {
  private usage: PlanUsage | undefined
  private activity: number | undefined
  private lastStart = -Infinity
  /** Runs in a row that brought no reading with another time */
  private fruitless = 0
  private running = false
  private missing = false
  private cancelTimer: (() => void) | null = null

  constructor(private readonly deps: ClaudeRefreshDeps) {}

  /** A scan ended: the Claude Code reading it holds and its latest Claude Code session activity */
  scanned(usage: PlanUsage | undefined, activity: number | undefined): void {
    this.take(usage)
    this.activity = activity
    this.consider()
  }

  private take(usage: PlanUsage | undefined): void {
    if (usage?.recordedAt !== this.usage?.recordedAt) this.fruitless = 0
    this.usage = usage
  }

  private consider(): void {
    this.cancelTimer?.()
    this.cancelTimer = null
    const { usage, activity } = this
    if (this.running || this.missing || usage === undefined || activity === undefined || !this.deps.enabled()) return
    const now = this.deps.now()
    const readAt = usage.recordedAt !== undefined && usage.recordedAt <= now ? usage.recordedAt : -Infinity
    if (activity <= readAt) return
    const wait = Math.min(REFRESH_INTERVAL_MS * 2 ** this.fruitless, LONGEST_WAIT_MS)
    const left = Math.max(readAt, this.lastStart) + wait - now
    if (left > 0) this.cancelTimer = this.deps.setTimer(() => this.consider(), left)
    else void this.refresh(now)
  }

  private async refresh(now: number): Promise<void> {
    this.running = true
    this.lastStart = now
    const before = this.usage?.recordedAt
    try {
      if (await this.deps.run() === 'missing') {
        this.missing = true
        this.deps.log('claude usage: no claude command was found, so its usage is not refreshed until Agentshed is launched again')
        return
      }
      const usage = await this.deps.reread()
      this.take(usage)
      if (usage?.recordedAt === before) {
        this.fruitless++
        this.deps.log('claude usage: the usage command ran and recorded nothing newer')
      }
    } catch (e) {
      this.fruitless++
      this.deps.log(`claude usage: the usage command could not be run: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      this.running = false
      this.consider()
    }
  }
}
