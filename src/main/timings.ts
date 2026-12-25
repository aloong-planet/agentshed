// Operation timings (docs/specs/operation-timings.md): a record, on this machine alone, of how long the operations a user
// waits for take. It is kept only while the settings directory holds a folder named `timings`, which the app never makes.
// The page reports each operation it saw end; this module adds the moments only the main process sees, leaves out what
// does not count, and writes the line.
import { randomBytes } from 'node:crypto'
import { appendFile, readdir, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { ASKS_ON, rememberRequest, requestWithin, type RequestSeen, type TimingReport } from '@shared/timings'
import { regularTarget } from './source-identity'

/** Test seam: an unpackaged run records only with it, for e2e. A packaged build refuses a launch carrying it (ADR-0042) */
export const TIMINGS_SEAM = 'AGENTSHED_TIMINGS'

const DAY_MS = 86_400_000
const KEPT_DAYS = 14
const KEPT_BYTES = 20 * 1024 * 1024
const FILE_NAME = /^\d{4}-\d{2}-\d{2}\.jsonl$/
/** The page and this process read one system clock, each cutting it to a millisecond, so a message can seem to arrive just
 * before it was sent */
const CLOCK_SLACK_MS = 5

export interface TimingsOptions {
  /** The settings directory */
  dir: string
  version: string
  packaged: boolean
  env: NodeJS.ProcessEnv
  /** When the app's process was created, null when the system does not say */
  created: number | null
  now: () => number
  log: (line: string) => void
}

/** What a scan tells the record as it goes on */
export interface ScanTiming {
  usageRead: () => void
  read: () => void
  sent: () => void
}

type Moment = [name: string, at: number]
interface Operation {
  name: string
  start: number
  end: number
  moments: Moment[]
}

/** This run's record, or null when it keeps none (operation-timings::US-001/AC-02, CON-002). The app opens it ahead of all its
 * other work, which is what `ready` says */
export function openTimings(o: TimingsOptions): Timings | null {
  if (!o.packaged && o.env[TIMINGS_SEAM] !== '1') return null
  const folder = join(o.dir, 'timings')
  // A link to a folder is not one: old files are deleted here, and never from a folder elsewhere
  return regularTarget(folder, true) ? new Timings(folder, o) : null
}

export class Timings {
  /** The latest answers on each channel an operation asks on */
  private readonly answered = new Map<string, RequestSeen[]>(Object.values(ASKS_ON).map((channel) => [channel, []]))
  private scanned = false
  /** The scan whose figures went to the window last, until the page reports them drawn */
  private sent: { first: boolean; started: number; moments: Moment[] } | null = null
  /** When the window last lost the focus, until the page reports the frame after it came back */
  private lostAt: number | null = null
  /** When it came back since. The page can learn of it first, and even report before this is known */
  private focusedAt: number | null = null
  private suspendedAt = -Infinity
  private reloadedAt = -Infinity
  private ended = false
  private writing: Promise<void> = Promise.resolve()
  private readonly ready: number

  constructor(private readonly folder: string, private readonly o: TimingsOptions) {
    this.ready = o.now()
    void this.whileRecording(() => this.tidy())
  }

  /** A scan begins. One that fails never says it sent its figures, so it leaves no line, and the next is not the first */
  scan(): ScanTiming {
    const first = !this.scanned
    this.scanned = true
    const started = this.o.now()
    const moments: Moment[] = [['scan-started', started]]
    const pass = (name: string): void => { moments.push([name, this.o.now()]) }
    return {
      usageRead: () => pass('usage-read'),
      read: () => pass('scan-read'),
      sent: () => {
        pass('scan-sent')
        this.sent = { first, started, moments }
      }
    }
  }

  /** Runs a request's handler, noting on a channel an operation asks on when it began and when the answer was ready */
  handled<T>(channel: string, run: () => T): T {
    const answered = this.answered.get(channel)
    if (!answered) return run()
    const from = this.o.now()
    const note = (): void => rememberRequest(answered, { from, to: this.o.now() })
    const answer = run()
    // A refusal is no answer
    void Promise.resolve(answer).then(note, () => undefined)
    return answer
  }

  focused(): void {
    this.focusedAt = this.o.now()
  }

  blurred(): void {
    this.lostAt = this.o.now()
    this.focusedAt = null
  }

  suspended(): void {
    this.suspendedAt = this.o.now()
  }

  /** The window's page has been loaded anew */
  reloaded(): void {
    this.reloadedAt = this.o.now()
  }

  /** Writes the line of an operation the page saw end, unless it does not count; resolves once that is done */
  async record(r: TimingReport): Promise<void> {
    const op = this.operation(r)
    // The clock was set back
    if (op === null || op.end < op.start) return
    // operation-timings::REQ-003/AC-02, AC-07
    const cameIntoView = r.shown !== undefined && r.shown >= op.start
    const hadFocus = this.focusedAt !== null && this.focusedAt <= op.start
    const countsAnyway = op.name === 'return' || (op.name === 'refresh' && hadFocus)
    if ((cameIntoView && !countsAnyway) || this.suspendedAt >= op.start) return
    await this.whileRecording(async () => {
      await appendFile(join(this.folder, fileOf(this.o.now())), lineOf(this.o.version, op))
      await this.tidy()
    })
  }

  private operation(r: TimingReport): Operation | null {
    if (r.operation === 'figures') return this.figures(r)
    if (r.operation === 'return') return this.returned(r)
    const op: Operation = { name: r.operation, start: r.start, end: r.end, moments: [] }
    if (r.operation === 'fold' || r.requested === undefined || r.received === undefined) return op
    const seen = requestWithin(this.answered.get(ASKS_ON[r.operation]) ?? [], r.requested - CLOCK_SLACK_MS, r.received + CLOCK_SLACK_MS)
    if (seen) op.moments = [['requested', r.requested], ['handling', seen.from], ['handled', seen.to], ['received', r.received]]
    return op
  }

  /** A scan's figures drawn: the run's `launch` when they are the first scan's, a `refresh` otherwise */
  private figures(r: TimingReport): Operation | null {
    const scan = this.sent
    const sentAt = scan?.moments.at(-1)?.[1]
    if (!scan || sentAt === undefined || r.received === undefined || sentAt > r.received + CLOCK_SLACK_MS) return null
    this.sent = null
    // The page that drew them was not there yet as the scan began (operation-timings::REQ-003/AC-06)
    if (scan.started < this.reloadedAt) return null
    const moments: Moment[] = [...scan.moments, ['scan-received', r.received]]
    if (!scan.first) {
      if (r.shown !== undefined && r.shown > r.received) moments.push(['in-view', r.shown])
      return { name: 'refresh', start: scan.started, end: r.end, moments: moments.slice(1) }
    }
    if (this.o.created === null) return null
    if (r.firstFrame !== undefined) moments.push(['first-frame', r.firstFrame])
    if (r.savedShown !== undefined) moments.push(['saved-shown', r.savedShown])
    return { name: 'launch', start: this.o.created, end: r.end, moments: [['ready', this.ready], ...moments] }
  }

  /** The focus back. A report from before the window last lost it is of a focus that did not last until a frame
   * (operation-timings::REQ-003/AC-04) */
  private returned(r: TimingReport): Operation | null {
    if (this.lostAt === null || r.start < this.lostAt) return null
    this.lostAt = null
    const start = Math.min(this.focusedAt ?? r.start, r.start)
    const moments: Moment[] = [['noticed', r.start]]
    if (r.shown !== undefined && r.shown >= start) moments.push(['in-view', r.shown])
    return { name: 'return', start, end: r.end, moments }
  }

  /** One piece of work on the files after another, none once one has failed (operation-timings::US-001/AC-03) */
  private whileRecording(work: () => Promise<void>): Promise<void> {
    this.writing = this.writing.then(async () => {
      if (this.ended) return
      try {
        // Checked each time, as at the start: old files are deleted here, and never from a folder a link leads to
        if (!regularTarget(this.folder, true)) throw new Error('there is no folder named timings')
        await work()
      } catch (error) {
        this.ended = true
        this.o.log(`no more is recorded until the next start: ${String(error)}`)
      }
    })
    return this.writing
  }

  /** Deletes the files past their days, then the oldest until the rest hold no more than the limit
   * (operation-timings::REQ-004/AC-02) */
  private async tidy(): Promise<void> {
    const oldest = fileOf(this.o.now() - KEPT_DAYS * DAY_MS)
    const files = (await readdir(this.folder, { withFileTypes: true })).filter((e) => e.isFile() && FILE_NAME.test(e.name))
    let bytes = 0
    for (const name of files.map((e) => e.name).sort().reverse()) {
      const path = join(this.folder, name)
      bytes += (await stat(path)).size
      if (name < oldest || bytes > KEPT_BYTES) await unlink(path)
    }
  }
}

function fileOf(at: number): string {
  return `${new Date(at).toISOString().slice(0, 10)}.jsonl`
}

/** One TracesData message of the OpenTelemetry protocol in its JSON encoding, holding one span */
function lineOf(version: string, op: Operation): string {
  const nanos = (ms: number): string => `${Math.round(ms)}000000`
  const text = (key: string, stringValue: string): unknown => ({ key, value: { stringValue } })
  const span = {
    traceId: randomBytes(16).toString('hex'),
    spanId: randomBytes(8).toString('hex'),
    name: op.name,
    kind: 1,
    startTimeUnixNano: nanos(op.start),
    endTimeUnixNano: nanos(op.end),
    events: [...op.moments].sort((a, b) => a[1] - b[1]).map(([name, at]) => ({ timeUnixNano: nanos(at), name }))
  }
  return `${JSON.stringify({
    resourceSpans: [{
      resource: { attributes: [text('service.name', 'agentshed'), text('service.version', version)] },
      scopeSpans: [{ scope: { name: 'agentshed' }, spans: [span] }]
    }]
  })}\n`
}
