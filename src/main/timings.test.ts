// Operation timings (docs/specs/operation-timings.md): which operations leave a line, what the line holds, and which files
// stay. What the page reports and what the main process passes go in as the preload and index.ts give them, and the files
// are read back as written. That each operation of the app gets here is e2e/operation-timings.spec.ts's to show.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, truncateSync, writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TimingReport } from '@shared/timings'
import { openTimings, type Timings, type TimingsOptions } from './timings'

/** 2026-03-05T10:00:00.000Z */
const T = 1_772_704_800_000
const DAY = 86_400_000

let dir: string
let folder: string
let clock: number
let logged: string[]
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'agentshed-timings-'))
  folder = join(dir, 'timings')
  clock = T + 400
  logged = []
})
afterEach(() => {
  if (existsSync(folder)) chmodSync(folder, 0o755)
  rmSync(dir, { recursive: true, force: true })
})

const at = (ms: number): void => { clock = T + ms }
/** Takes each step at its own time, the earliest first */
async function inTurn(steps: [ms: number, step: () => unknown][]): Promise<void> {
  for (const [ms, step] of [...steps].sort((a, b) => a[0] - b[0])) { at(ms); await step() }
}
/** As the app does first of all its work, which is at T+400 here */
const open = (o: Partial<TimingsOptions> = {}): Timings | null =>
  openTimings({ dir, version: '1.2.3', packaged: true, env: {}, created: T, now: () => clock, log: (line) => logged.push(line), ...o })
/** The record of an installed copy whose user has made the folder */
function recording(o: Partial<TimingsOptions> = {}): Timings {
  mkdirSync(folder, { recursive: true })
  const timings = open(o)
  if (!timings) throw new Error('this run keeps no record')
  return timings
}
/** A report with its times counted from T, as the ones below are */
function report(operation: TimingReport['operation'], times: Omit<TimingReport, 'operation'>): TimingReport {
  return { operation, ...(Object.fromEntries(Object.entries(times).map(([k, ms]) => [k, T + ms])) as typeof times) }
}
const fold = (start = 1_000, end = 1_020): TimingReport => report('fold', { start, end })
/** A scan that runs from `ms` and whose figures the page then reports drawn */
async function scanDrawn(timings: Timings, ms: number, more: Partial<TimingReport> = {}): Promise<void> {
  at(ms)
  const scan = timings.scan()
  at(ms + 80)
  scan.read()
  at(ms + 90)
  scan.sent()
  await timings.record({ ...report('figures', { start: ms + 95, end: ms + 120, received: ms + 95 }), ...more })
}

interface Line { name: string; start: number; end: number; moments: [string, number][] }
/** Every line of every file, oldest file first, with its times counted from T */
function lines(): Line[] {
  const ms = (nanos: string): number => Number(nanos.replace(/000000$/, '')) - T
  return readdirSync(folder).sort().flatMap((file) => readFileSync(join(folder, file), 'utf8').split('\n').slice(0, -1)).map((line) => {
    const { name, startTimeUnixNano, endTimeUnixNano, events } = (JSON.parse(line) as {
      resourceSpans: [{ scopeSpans: [{ spans: [{ name: string; startTimeUnixNano: string; endTimeUnixNano: string; events: { timeUnixNano: string; name: string }[] }] }] }]
    }).resourceSpans[0].scopeSpans[0].spans[0]
    return { name, start: ms(startTimeUnixNano), end: ms(endTimeUnixNano), moments: events.map((e) => [e.name, ms(e.timeUnixNano)]) }
  })
}

describe('whether a run keeps a record', () => {
  it.each<[string, () => void, Partial<TimingsOptions>]>([
    ['without the folder (US-001/AC-02)', () => undefined, {}],
    ['with a file of that name', () => writeFileSync(folder, ''), {}],
    ['with a link of that name, to a folder elsewhere', () => { mkdirSync(join(dir, 'elsewhere')); symlinkSync(join(dir, 'elsewhere'), folder) }, {}],
    ['in a development run, with the folder (CON-002)', () => mkdirSync(folder), { packaged: false }]
  ])('keeps none, and makes nothing, %s', (_, prepare, o) => {
    prepare()
    const before = readdirSync(dir)
    expect(open(o)).toBeNull()
    expect(readdirSync(dir)).toEqual(before)
  })
})

describe('the figures of a scan', () => {
  it('leave one line of the OpenTelemetry protocol, the first scan\'s as launch (REQ-001/AC-01, AC-10)', async () => {
    const timings = recording({ created: T + 0.4 })
    at(500)
    const scan = timings.scan()
    at(700)
    scan.usageRead()
    at(2_000)
    scan.read()
    at(2_100)
    scan.sent()
    await timings.record(report('figures', { start: 2_150, end: 2_300, received: 2_150, firstFrame: 650, savedShown: 680 }))
    expect(readdirSync(folder)).toEqual(['2026-03-05.jsonl'])
    const text = readFileSync(join(folder, '2026-03-05.jsonl'), 'utf8')
    expect(text).toMatch(/^[^\n]+\n$/)
    expect(JSON.parse(text)).toStrictEqual({
      resourceSpans: [{
        resource: { attributes: [
          { key: 'service.name', value: { stringValue: 'agentshed' } },
          { key: 'service.version', value: { stringValue: '1.2.3' } }
        ] },
        scopeSpans: [{
          scope: { name: 'agentshed' },
          spans: [{
            traceId: expect.stringMatching(/^[0-9a-f]{32}$/) as unknown,
            spanId: expect.stringMatching(/^[0-9a-f]{16}$/) as unknown,
            name: 'launch',
            kind: 1,
            startTimeUnixNano: '1772704800000000000',
            endTimeUnixNano: '1772704802300000000',
            events: [
              { timeUnixNano: '1772704800400000000', name: 'ready' },
              { timeUnixNano: '1772704800500000000', name: 'scan-started' },
              { timeUnixNano: '1772704800650000000', name: 'first-frame' },
              { timeUnixNano: '1772704800680000000', name: 'saved-shown' },
              { timeUnixNano: '1772704800700000000', name: 'usage-read' },
              { timeUnixNano: '1772704802000000000', name: 'scan-read' },
              { timeUnixNano: '1772704802100000000', name: 'scan-sent' },
              { timeUnixNano: '1772704802150000000', name: 'scan-received' }
            ]
          }]
        }]
      }]
    })
  })

  it('leave out the moments that did not come (REQ-001)', async () => {
    await scanDrawn(recording(), 500)
    expect(lines()).toEqual([{ name: 'launch', start: 0, end: 620, moments: [
      ['ready', 400], ['scan-started', 500], ['scan-read', 580], ['scan-sent', 590], ['scan-received', 595]] }])
  })

  it('leave a refresh for a later scan, from its own start (REQ-001/AC-02)', async () => {
    const timings = recording()
    await scanDrawn(timings, 500)
    at(60_000)
    const scan = timings.scan()
    at(60_010)
    scan.usageRead()
    at(60_080)
    scan.read()
    at(60_090)
    scan.sent()
    // The page still says when its first frame and the saved figures were drawn: they are the launch's
    await timings.record(report('figures', { start: 60_095, end: 60_120, received: 60_095, firstFrame: 450, savedShown: 460 }))
    expect(lines()[1]).toEqual({ name: 'refresh', start: 60_000, end: 60_120, moments: [
      ['usage-read', 60_010], ['scan-read', 60_080], ['scan-sent', 60_090], ['scan-received', 60_095]] })
  })

  it('leave no launch when the first scan failed, and a refresh for the next (REQ-003/AC-03)', async () => {
    const timings = recording()
    timings.scan()
    await scanDrawn(timings, 60_000)
    expect(lines().map((l) => l.name)).toEqual(['refresh'])
  })

  it('leave nothing for the first scan when the system does not say when the process was created', async () => {
    const timings = recording({ created: null })
    await scanDrawn(timings, 500)
    expect(lines()).toEqual([])
    await scanDrawn(timings, 60_000)
    expect(lines().map((l) => l.name)).toEqual(['refresh'])
  })

  it('leave one line, however often the page reports them, and none for a scan not yet sent when they arrived', async () => {
    const timings = recording()
    await scanDrawn(timings, 500)
    await timings.record(report('figures', { start: 595, end: 640, received: 595 }))
    at(60_000)
    timings.scan().sent()
    // Drawn late: these are still the first scan's
    await timings.record(report('figures', { start: 595, end: 60_030, received: 595 }))
    expect(lines().map((l) => l.name)).toEqual(['launch'])
  })

  // operation-timings::REQ-003/AC-06
  it.each<[string, number, string[]]>([
    ['while the first scan runs, leave no line for that one', 501, ['refresh']],
    ['just before a later one begins, leave a line for each', 60_000, ['launch', 'refresh']],
    ['while a later one runs, leave no line for that one', 60_001, ['launch']],
    ['once a later one has sent them, leave no line for that one', 60_200, ['launch']]
  ])('with the window loaded anew %s', async (_, ms, left) => {
    const timings = recording()
    let sent = (): void => undefined
    const scan = (from: number): [number, () => unknown][] => [
      [from, () => { sent = timings.scan().sent }],
      [from + 90, () => sent()],
      [from + 400, () => timings.record(report('figures', { start: from + 400, end: from + 420, received: from + 400 }))]
    ]
    await inTurn([[ms, () => timings.reloaded()], ...scan(500), ...scan(60_000)])
    expect(lines().map((l) => l.name)).toEqual(left)
  })

  it('are the scan\'s though the page has them 5 ms before they were sent, by its reading of the clock, and no earlier', async () => {
    for (const early of [6, 5]) {
      const timings = recording()
      at(500)
      timings.scan().sent()
      await timings.record(report('figures', { start: 500 - early, end: 520, received: 500 - early }))
      expect(lines()).toHaveLength(early === 5 ? 1 : 0)
    }
  })
})

describe('coming back to the window (REQ-001/AC-03)', () => {
  // As a window of Electron 43 on macOS 27 did it: the page learns of the focus first, and is mostly out of view as it does
  it.each<[string, { page: number; main: number; shown: number; drawn: number }]>([
    ['under another app\'s', { page: 7_665, main: 7_673, shown: 7_701, drawn: 7_702 }],
    ['in the Dock', { page: 13_892, main: 13_897, shown: 13_892, drawn: 13_892 }],
    ['hidden with its app', { page: 19_682, main: 19_694, shown: 19_690, drawn: 19_693 }]
  ])('that was %s is measured until its next frame, with the moment it comes into view', async (_, { page, main, shown, drawn }) => {
    const timings = recording()
    at(3_623)
    timings.blurred()
    at(main)
    timings.focused()
    await timings.record(report('return', { start: page, end: drawn, shown }))
    expect(lines()).toEqual([{ name: 'return', start: page, end: drawn, moments: [['noticed', page], ['in-view', shown]] }])
  })

  it('is measured from the page learning of the focus when its report is here before the window\'s own word', async () => {
    const timings = recording()
    // The focus the window opens with, which has nothing to do with the one that comes back
    at(100)
    timings.focused()
    at(900)
    timings.blurred()
    await timings.record(report('return', { start: 1_000, end: 1_002 }))
    expect(lines()).toEqual([{ name: 'return', start: 1_000, end: 1_002, moments: [['noticed', 1_000]] }])
  })

  it('is measured from the window getting the focus when the page learns of it late, and has no moment of coming into view when it was in view', async () => {
    const timings = recording()
    at(900)
    timings.blurred()
    at(1_000)
    timings.focused()
    await timings.record(report('return', { start: 1_030, end: 1_050, shown: 999 }))
    expect(lines()).toEqual([{ name: 'return', start: 1_000, end: 1_050, moments: [['noticed', 1_030]] }])
  })

  // operation-timings::REQ-003/AC-04
  it('leaves no line when the window loses the focus again before the frame, and one for the next time', async () => {
    const timings = recording()
    at(900)
    timings.blurred()
    at(1_000)
    timings.focused()
    at(1_040)
    timings.blurred()
    at(5_008)
    timings.focused()
    // The frame both waited for
    await timings.record(report('return', { start: 1_030, end: 5_016 }))
    expect(lines()).toEqual([])
    await timings.record(report('return', { start: 5_000, end: 5_016 }))
    expect(lines()).toEqual([{ name: 'return', start: 5_000, end: 5_016, moments: [['noticed', 5_000]] }])
  })

  it('leaves one line for each time the focus was lost, and none for a focus that was not, as when the window opens', async () => {
    const timings = recording()
    at(500)
    timings.focused()
    await timings.record(report('return', { start: 500, end: 520 }))
    expect(lines()).toEqual([])
    at(900)
    timings.blurred()
    for (const start of [1_000, 1_100]) {
      at(start)
      timings.focused()
      await timings.record(report('return', { start, end: start + 20 }))
    }
    expect(lines().map((l) => l.start)).toEqual([1_000])
  })
})

describe('a refresh the window comes into view during (REQ-003/AC-07)', () => {
  /** A scan from T+60,000 whose figures reach the page at T+60,095 and are drawn at T+60,120, with the window's focus coming and
   * going at its own times */
  async function refreshed(focus: ['focused' | 'blurred', number][], shown: number): Promise<Line[]> {
    const timings = recording()
    timings.scan()
    let sent = (): void => undefined
    await inTurn([
      ...focus.map(([event, ms]): [number, () => void] => [ms, () => timings[event]()]),
      [60_000, () => { sent = timings.scan().sent }],
      [60_090, () => sent()]
    ])
    await timings.record(report('figures', { start: 60_095, end: 60_120, received: 60_095, shown }))
    return lines()
  }
  const refresh = (...inView: [string, number][]): Line[] =>
    [{ name: 'refresh', start: 60_000, end: 60_120, moments: [['scan-sent', 60_090], ['scan-received', 60_095], ...inView] }]

  // As a window under another app's comes back: it has the focus, the app starts the scan at once, and it is in view after
  it.each<[string, number, Line[]]>([
    ['before the figures have reached it, which leaves no moment', 60_028, refresh()],
    ['after the figures have reached it, with that moment', 60_100, refresh(['in-view', 60_100])]
  ])('is recorded with the focus there from the start: %s', async (_, shown, line) => {
    expect(await refreshed([['blurred', 59_000], ['focused', 60_000]], shown)).toEqual(line)
  })

  it.each<[string, ['focused' | 'blurred', number][]]>([
    ['the focus came after the scan had begun', [['blurred', 59_000], ['focused', 60_001]]],
    ['the focus was away for a while', [['focused', 59_000], ['blurred', 60_040], ['focused', 60_050]]],
    ['the focus was gone before the figures were drawn', [['focused', 59_000], ['blurred', 60_110]]]
  ])('is not recorded when %s', async (_, focus) => {
    expect(await refreshed(focus, 60_028)).toEqual([])
  })
})

describe('an operation that waits for content (REQ-002)', () => {
  /** The main process answering a request on a channel, from one moment to another */
  async function answer(timings: Timings, channel: string, from: number, to: number, how: 'resolve' | 'reject' = 'resolve'): Promise<unknown> {
    let settle = (): void => undefined
    at(from)
    const answered = timings.handled(channel, () => new Promise((resolve, reject) => {
      settle = () => how === 'resolve' ? resolve('the page') : reject(new Error('refused'))
    })).catch((e: unknown) => e)
    at(to)
    settle()
    return answered
  }

  it.each<[TimingReport['operation'], string]>([
    ['search-project', 'agentshed:search-sessions'],
    ['search-all', 'agentshed:global-search'],
    ['open-turn', 'agentshed:get-session-turn'],
    ['open-project', 'agentshed:get-project-detail'],
    ['open-session', 'agentshed:get-session-page']
  ])('holds the four moments of the request %s was answered by', async (operation, channel) => {
    const timings = recording()
    await answer(timings, channel, 800, 900)
    await answer(timings, channel, 1_010, 1_090)
    await answer(timings, channel, 1_150, 1_160)
    await timings.record(report(operation, { start: 1_000, end: 1_200, requested: 1_005, received: 1_100 }))
    expect(lines()).toEqual([{ name: operation, start: 1_000, end: 1_200, moments: [
      ['requested', 1_005], ['handling', 1_010], ['handled', 1_090], ['received', 1_100]] }])
  })

  it.each([[5, ['handling', 'requested', 'received', 'handled']], [6, []]])(
    'holds them for a request handled up to 5 ms outside the page\'s moments, by the main process\'s reading of the clock: %i ms', async (ms, held) => {
      const timings = recording()
      await answer(timings, 'agentshed:get-session-page', 1_100 - ms, 1_200 + ms)
      await timings.record(report('open-session', { start: 1_000, end: 1_300, requested: 1_100, received: 1_200 }))
      expect(lines()[0].moments.map(([name]) => name)).toEqual(held)
    })

  it('holds none of them when the page did not wait for a request', async () => {
    const timings = recording()
    await answer(timings, 'agentshed:get-session-page', 1_010, 1_090)
    await timings.record(report('open-session', { start: 1_000, end: 1_200 }))
    expect(lines()).toEqual([{ name: 'open-session', start: 1_000, end: 1_200, moments: [] }])
  })

  it('gives the page the answer, or the refusal, of every channel as it is', async () => {
    const timings = recording()
    expect(await answer(timings, 'agentshed:get-session-page', 1_010, 1_090)).toBe('the page')
    expect(await answer(timings, 'agentshed:get-session-page', 1_110, 1_190, 'reject')).toEqual(new Error('refused'))
    expect(await answer(timings, 'agentshed:read-memory-file', 1_210, 1_290)).toBe('the page')
    // A refusal is no answer to have waited for
    await timings.record(report('open-session', { start: 1_100, end: 1_200, requested: 1_105, received: 1_195 }))
    expect(lines()[0].moments).toEqual([])
  })
})

describe('what is not recorded (REQ-003/AC-02)', () => {
  it('is an operation the window was hidden during, with the focus or without, and not one it was shown again before', async () => {
    const timings = recording()
    timings.focused()
    await scanDrawn(timings, 500, { shown: T + 300 })
    await timings.record({ ...fold(), shown: T + 1_010 })
    expect(lines()).toEqual([])
    await timings.record({ ...fold(), shown: T + 999 })
    expect(lines()).toHaveLength(1)
  })

  it('is an operation the computer slept during, and not one begun after', async () => {
    const timings = recording()
    at(1_010)
    timings.suspended()
    await timings.record(fold(1_000, 9_000))
    expect(lines()).toEqual([])
    await timings.record(fold(1_011, 1_030))
    expect(lines()).toHaveLength(1)
  })

  it('is an operation that would end before it started, the clock having been set back', async () => {
    const timings = recording()
    await timings.record(fold(1_000, 999))
    expect(lines()).toEqual([])
  })
})

describe('the files (REQ-004)', () => {
  /** A file of the record named for a day, holding `bytes` */
  const dayFile = (day: string, bytes = 1): void => { writeFileSync(join(folder, `${day}.jsonl`), ''); truncateSync(join(folder, `${day}.jsonl`), bytes) }
  const MIB_20 = 20_971_520

  it('are one a day, named for the day in UTC a line is written on, each line with ids of its own (AC-01)', async () => {
    const timings = recording()
    clock = Date.parse('2026-03-05T23:59:59.999Z')
    await Promise.all([timings.record(fold()), timings.record(fold())])
    clock = Date.parse('2026-03-06T00:00:00.000Z')
    await timings.record(fold())
    expect(readdirSync(folder).sort()).toEqual(['2026-03-05.jsonl', '2026-03-06.jsonl'])
    const text = readFileSync(join(folder, '2026-03-05.jsonl'), 'utf8')
    expect(new Set(text.match(/"traceId":"[0-9a-f]+"/g)).size).toBe(2)
    expect(lines()).toHaveLength(3)
  })

  it('stay for fourteen days, those past them leaving as a run starts and as a line is added (AC-02)', async () => {
    mkdirSync(folder)
    for (const day of ['2025-12-31', '2026-02-18', '2026-02-19', '2026-02-20']) dayFile(day)
    const timings = recording()
    await vi.waitFor(() => expect(readdirSync(folder)).toEqual(['2026-02-19.jsonl', '2026-02-20.jsonl']))
    clock = T + DAY
    await timings.record(fold())
    expect(readdirSync(folder)).toEqual(['2026-02-20.jsonl', '2026-03-06.jsonl'])
  })

  it('hold 20 MiB together, the oldest leaving as a run starts and as a line is added (AC-02)', async () => {
    mkdirSync(folder)
    dayFile('2026-03-02')
    dayFile('2026-03-03')
    dayFile('2026-03-04', MIB_20 - 1)
    const timings = recording()
    await vi.waitFor(() => expect(readdirSync(folder)).toEqual(['2026-03-03.jsonl', '2026-03-04.jsonl']))
    rmSync(join(folder, '2026-03-04.jsonl'))
    await timings.record(fold())
    const line = statSync(join(folder, '2026-03-05.jsonl')).size
    dayFile('2026-03-03', MIB_20 - 2 * line)
    await timings.record(fold())
    expect(readdirSync(folder)).toEqual(['2026-03-03.jsonl', '2026-03-05.jsonl'])
    await timings.record(fold())
    expect(readdirSync(folder)).toEqual(['2026-03-05.jsonl'])
  })

  it('are looked through for one line after another, so that two at once do not both delete the same file', async () => {
    const timings = recording()
    await timings.record(fold())
    for (let day = 10; day < 30; day++) dayFile(`2026-01-${day}`)
    await Promise.all([timings.record(fold()), timings.record(fold())])
    expect(logged).toEqual([])
    expect(lines()).toHaveLength(3)
  })

  it('are the only thing counted or deleted in the folder (AC-03)', async () => {
    mkdirSync(folder)
    const others = ['2025-01-01.json', '2025-01-01.jsonl.bak', 'a2025-01-01.jsonl', 'notes.txt']
    for (const name of others) { writeFileSync(join(folder, name), ''); truncateSync(join(folder, name), MIB_20) }
    mkdirSync(join(folder, '2025-01-02.jsonl'))
    symlinkSync(join(folder, 'notes.txt'), join(folder, '2025-01-03.jsonl'))
    await recording().record(fold())
    expect(readdirSync(folder).sort()).toEqual([...others, '2025-01-02.jsonl', '2025-01-03.jsonl', '2026-03-05.jsonl'].sort())
  })

  it.each<[string, () => void, () => void]>([
    ['the folder is gone (US-001/AC-03)', () => rmSync(folder, { recursive: true }), () => {
      expect(existsSync(folder)).toBe(false)
      mkdirSync(folder)
    }],
    ['a link to a folder elsewhere is in the folder\'s place', () => {
      rmSync(folder, { recursive: true })
      mkdirSync(join(dir, 'elsewhere'))
      writeFileSync(join(dir, 'elsewhere', '2025-01-01.jsonl'), '')
      symlinkSync(join(dir, 'elsewhere'), folder)
    }, () => {
      expect(readdirSync(join(dir, 'elsewhere'))).toEqual(['2025-01-01.jsonl'])
      rmSync(folder)
      mkdirSync(folder)
    }],
    ['a line cannot be written', () => chmodSync(folder, 0o555), () => chmodSync(folder, 0o755)],
    ['an old file cannot be deleted', () => { dayFile('2026-03-05', 0); dayFile('2025-01-01'); chmodSync(folder, 0o555) }, () => chmodSync(folder, 0o755)]
  ])('take no more lines until the next start once %s, and the log says so once', async (_, breaks, mend) => {
    const timings = recording()
    await timings.record(fold())
    rmSync(join(folder, '2026-03-05.jsonl'))
    breaks()
    await timings.record(fold())
    expect(logged).toHaveLength(1)
    mend()
    rmSync(join(folder, '2026-03-05.jsonl'), { force: true })
    await timings.record(fold())
    expect(existsSync(join(folder, '2026-03-05.jsonl'))).toBe(false)
    expect(logged).toHaveLength(1)
  })
})
