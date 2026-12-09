// Seam: claudePlanUsage over a parsed ~/.claude.json. The fixture follows the shape Claude Code 2.1.327 writes, as the
// research note ~/research/agent-plan-usage/local-sources.md records it from the binary's schema and this machine's
// file read by script: the account's identifying keys beside the plan name, the cache's `utilization` holding the
// older per-window objects (`five_hour` null when the account has none), `extra_usage`, and `limits` entries with
// `group`, `severity`, `is_active`, a `scope` and microsecond `+00:00` reset times.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ERR } from '@shared/errors'
import { claudePlanUsage } from './claude-plan-usage'
import { scan } from './scan'

const ACCOUNT = '5f0c2a8e-1b7d-4c39-9e61-0a4d3b2c1f88'
const EMAIL = 'someone@example.com'
const ORG_NAME = 'Someone Example Org'
const ORG_ID = 'b7e1d2c3-0f4a-4e5b-8c6d-7a8b9c0d1e2f'
const PERSON = 'Some One'
const FETCHED = 1_797_100_000_000
const RESET_WEEK = '2026-12-14T17:59:59.651423+00:00'
const RESET_WEEK_MS = Date.UTC(2026, 11, 14, 17, 59, 59, 651)
const RESET_SESSION = '2026-12-09T22:00:00.000001Z'
const RESET_SESSION_MS = Date.UTC(2026, 11, 9, 22, 0, 0, 0)

function account(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    accountUuid: ACCOUNT, emailAddress: EMAIL, organizationUuid: ORG_ID, organizationName: ORG_NAME, organizationRole: 'admin',
    displayName: PERSON, organizationType: 'claude_max', planDisplayName: 'Ultra', hasExtraUsageEnabled: false, ...over
  }
}
function config(utilization: Record<string, unknown>, over: { cache?: Record<string, unknown>; account?: Record<string, unknown> } = {}): Record<string, unknown> {
  return {
    numStartups: 412,
    projects: { '/w/p': { allowedTools: [], hasTrustDialogAccepted: true } },
    oauthAccount: account(over.account),
    cachedUsageUtilization: { fetchedAtMs: FETCHED, accountUuid: ACCOUNT, utilization, ...over.cache }
  }
}
/** The `utilization` body as this machine's held it: no five-hour window, a weekly one, extra usage off */
function body(limits: unknown): Record<string, unknown> {
  return {
    five_hour: null, seven_day: { utilization: 40, resets_at: RESET_WEEK }, seven_day_oauth_apps: null, seven_day_opus: null,
    seven_day_sonnet: null, extra_usage: { is_enabled: false, monthly_limit: null, used_credits: null, utilization: null }, limits
  }
}
const limit = (kind: unknown, percent: unknown, extra: Record<string, unknown> = {}): Record<string, unknown> =>
  ({ kind, group: 'weekly', percent, resets_at: RESET_WEEK, severity: 'normal', is_active: true, scope: null, ...extra })

describe('claudePlanUsage', () => {
  it('plan-usage::REQ-001/AC-01: gives the plan name, the reading time and every limit in the order recorded', () => {
    const read = claudePlanUsage(config(body([
      limit('weekly_scoped', 73, { severity: 'warning', scope: { model: { display_name: 'Fable' } } }),
      limit('session', 12.5, { group: 'session', resets_at: RESET_SESSION }),
      limit('weekly_all', 40, { resets_at: null })
    ])))
    expect(read).toEqual({
      usage: {
        plan: 'Ultra', recordedAt: FETCHED, windows: [
          { kind: 'weekly_scoped', name: 'Fable', usedPercent: 73, resetsAt: RESET_WEEK_MS },
          { kind: 'session', usedPercent: 12.5, resetsAt: RESET_SESSION_MS },
          { kind: 'weekly_all', usedPercent: 40 }
        ]
      },
      problems: []
    })
  })

  it.each<[string, unknown]>([['absent', undefined], ['null', null]])(
    'plan-usage::REQ-001/AC-01: a cache whose limits list is %s gives its five-hour and weekly windows, in that order', (_how, limits) => {
      const utilization = body(limits)
      if (limits === undefined) delete utilization['limits']
      utilization['five_hour'] = { utilization: 12.5, resets_at: RESET_SESSION }
      utilization['seven_day'] = { utilization: 40, resets_at: null }
      expect(claudePlanUsage(config(utilization)).usage?.windows).toEqual([
        { kind: 'session', usedPercent: 12.5, resetsAt: RESET_SESSION_MS },
        { kind: 'weekly_all', usedPercent: 40 }
      ])
    })

  it('plan-usage::REQ-001/AC-01: of that pair, a window the account does not have, null as this machine\'s five-hour one, is no window', () => {
    const weekOnly = body(undefined)
    delete weekOnly['limits']
    expect(claudePlanUsage(config(weekOnly))).toEqual({
      usage: { plan: 'Ultra', recordedAt: FETCHED, windows: [{ kind: 'weekly_all', usedPercent: 40, resetsAt: RESET_WEEK_MS }] }, problems: []
    })
  })

  it.each<[string, { cache?: Record<string, unknown>; account?: Record<string, unknown> }]>([
    ['recorded for another account', { cache: { accountUuid: 'another-account' } }],
    ['naming no account', { cache: { accountUuid: undefined } }],
    ['beside a sign-in naming no account', { account: { accountUuid: undefined } }]
  ])('plan-usage::REQ-002/AC-02: a cache %s gives the plan name alone', (_how, over) => {
    expect(claudePlanUsage(config(body([limit('weekly_all', 40)]), over))).toEqual({ usage: { plan: 'Ultra', windows: [] }, problems: [] })
  })

  it('plan-usage::REQ-002/AC-02: a cache for the account signed in with no plan name gives the windows alone', () => {
    for (const planDisplayName of [undefined, null, '']) {
      expect(claudePlanUsage(config(body([limit('weekly_all', 40)]), { account: { planDisplayName } }))).toEqual({
        usage: { recordedAt: FETCHED, windows: [{ kind: 'weekly_all', usedPercent: 40, resetsAt: RESET_WEEK_MS }] }, problems: []
      })
    }
  })

  it('plan-usage, Failure modes: signed out, or used with an API key, there is no plan usage', () => {
    // A cache left behind by the last sign-in
    const signedOut = config(body([limit('weekly_all', 40)]))
    delete signedOut['oauthAccount']
    expect(claudePlanUsage(signedOut)).toEqual({ problems: [] })
    const apiKey = { ...signedOut }
    delete apiKey['cachedUsageUtilization']
    expect(claudePlanUsage(apiKey)).toEqual({ problems: [] })
  })

  it.each<[string, Record<string, unknown>, string]>([
    ['a cache that is no object', { ...config(body([])), cachedUsageUtilization: ['weekly_all'] }, 'the usage cache is no object'],
    ['a cache with no reading time', config(body([limit('weekly_all', 40)]), { cache: { fetchedAtMs: '1797100000000' } }),
      'the usage cache has no reading time'],
    ['a cache whose utilization is no object', config(body([]), { cache: { utilization: 'ok' } }), 'the usage cache\'s utilization is no object'],
    ['a limits that is no list', config(body({ weekly_all: limit('weekly_all', 40) })), 'the usage cache\'s limits is no list']
  ])('plan-usage, Failure modes: %s gives no windows and a problem, and the plan name still shows', (_what, file, problem) => {
    expect(claudePlanUsage(file)).toEqual({ usage: { plan: 'Ultra', windows: [] }, problems: [problem] })
  })

  it('plan-usage, Failure modes: an entry that cannot be read is left out with a problem, and the others show', () => {
    const read = claudePlanUsage(config(body([
      limit('weekly_all', 40),
      limit('weekly_all', null),
      limit('weekly_all', '40'),
      'weekly_all',
      limit(7, 40),
      limit('weekly_scoped', 73, { scope: { surface: { display_name: 'Web' } } }),
      limit('daily', 10, { group: '', scope: {} }),
      limit('session', 12, { resets_at: 'next week' }),
      limit('session', 12, { resets_at: '2026-12-14 17:59:59' }),
      limit('session', 12, { resets_at: 1_797_271_199 }),
      limit('weekly_scoped', 73, { scope: { model: { display_name: 'Fable' } } })
    ])))
    expect(read.usage?.windows).toEqual([
      { kind: 'weekly_all', usedPercent: 40, resetsAt: RESET_WEEK_MS },
      { kind: 'weekly_scoped', name: 'Fable', usedPercent: 73, resetsAt: RESET_WEEK_MS }
    ])
    const left = (i: number, why: string): string => `the usage cache's limits entry ${i} ${why}, so it is left out`
    expect(read.problems).toEqual([
      left(1, 'has no numeric percent'), left(2, 'has no numeric percent'), left(3, 'is no object'), left(4, 'has no kind'),
      left(5, 'is a weekly window for one model with no model name'), left(6, 'has no model, surface or group name'),
      left(7, 'has a reset time that is no ISO 8601 time with its zone'), left(8, 'has a reset time that is no ISO 8601 time with its zone'),
      left(9, 'has a reset time that is no ISO 8601 time with its zone')
    ])
  })

  it('plan-usage, Failure modes: a five-hour or weekly window that cannot be read is left out with a problem', () => {
    const utilization = body(undefined)
    delete utilization['limits']
    utilization['five_hour'] = { utilization: '12', resets_at: RESET_SESSION }
    utilization['seven_day'] = { utilization: 40, resets_at: 'Monday' }
    const read = claudePlanUsage(config(utilization))
    expect(read.usage).toEqual({ plan: 'Ultra', windows: [] })
    expect(read.problems).toEqual(['five_hour', 'seven_day'].map(k =>
      `the usage cache's ${k} is no window with a numeric utilization and a reset time, so it is left out`))
  })

  it('plan-usage::REQ-004/AC-01: another kind is named by its model, else its surface, else its group, each as given', () => {
    const read = claudePlanUsage(config(body([
      limit('daily', 1, { group: 'daily', scope: { model: { display_name: 'Fable' }, surface: { display_name: 'Web' } } }),
      limit('daily', 2, { group: 'daily', scope: { surface: { display_name: 'Claude Design' } } }),
      limit('daily', 3, { group: 'Design & Code', scope: { model: null } }),
      limit('weekly_scoped', 4, { scope: { model: { display_name: 'Fable 5.2' }, surface: { display_name: 'Web' } } })
    ])))
    expect(read.usage?.windows.map(w => [w.kind, 'name' in w ? w.name : null])).toEqual([
      ['other', 'Fable'], ['other', 'Claude Design'], ['other', 'Design & Code'], ['weekly_scoped', 'Fable 5.2']
    ])
  })

  it('plan-usage, Failure modes: neither the account\'s identifying keys nor any value of a malformed file leaves the reader', () => {
    const leaks = [EMAIL, ORG_NAME, ORG_ID, PERSON, ACCOUNT, 'claude_max', 'admin']
    const good = claudePlanUsage(config(body([limit('weekly_all', 40)])))
    // The ones that may leave, so the check below reads a result that holds something
    expect(good.usage?.plan).toBe('Ultra')
    const bad = claudePlanUsage(config(body([limit(EMAIL, ORG_NAME, { resets_at: ORG_ID }), limit('weekly_scoped', 1, { scope: PERSON })]),
      { account: { planDisplayName: { name: EMAIL } } }))
    expect(bad.problems).toHaveLength(3)
    for (const read of [good, bad]) for (const leak of leaks) expect(JSON.stringify(read)).not.toContain(leak)
  })
})

// The reader as a scan runs it: the log line, what reaches the snapshot, and the other sides
describe('Claude Code\'s plan usage in a scan', () => {
  const dirs: string[] = []
  afterEach(() => {
    vi.restoreAllMocks()
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  })
  function home(claudeJson: string): { roots: Parameters<typeof scan>[0]; codexProject: string } {
    const dir = mkdtempSync(join(tmpdir(), 'agentshed-plan-'))
    dirs.push(dir)
    writeFileSync(join(dir, '.claude.json'), claudeJson)
    const codexProject = join(dir, 'work', 'codex-side')
    mkdirSync(codexProject, { recursive: true })
    mkdirSync(join(dir, '.codex'), { recursive: true })
    writeFileSync(join(dir, '.codex', 'config.toml'), `[projects."${codexProject}"]\ntrust_level = "trusted"\n`)
    return {
      codexProject,
      roots: { claudeHome: join(dir, '.claude'), claudeConfigFile: join(dir, '.claude.json'), codexHome: join(dir, '.codex'),
        geminiHome: join(dir, '.gemini'), grokHome: join(dir, '.grok'), antigravityHome: join(dir, '.gemini', 'antigravity-cli'),
        agentsSkillsDir: join(dir, '.agents', 'skills') }
    }
  }

  it('plan-usage, Failure modes: a malformed cache logs a line naming the problem and none of the file, and the other sides are unaffected', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { roots, codexProject } = home(JSON.stringify({ ...config(body([])), cachedUsageUtilization: EMAIL }))
    const snap = await scan(roots, { now: () => 1 })
    expect(snap.sides.claude.planUsage).toEqual({ plan: 'Ultra', windows: [] })
    expect(warn.mock.calls).toEqual([['[plan-usage] Claude Code: the usage cache is no object']])
    expect(snap.projects.map(p => [p.path, p.sides])).toEqual([['/w/p', ['claude']], [codexProject, ['codex']]])
    expect(snap.sides.codex).toEqual({ detected: true })
    for (const leak of [EMAIL, ORG_NAME, ORG_ID, PERSON, ACCOUNT]) expect(JSON.stringify([snap, warn.mock.calls])).not.toContain(leak)
  })

  it('plan-usage, Failure modes: a ~/.claude.json that does not parse shows the registry error and no plan usage', async () => {
    const whole = JSON.stringify(config(body([limit('weekly_all', 40)])))
    const { roots } = home(whole.slice(0, -2))
    const snap = await scan(roots, { now: () => 1 })
    expect(snap.sides.claude).toEqual({ detected: true, error: { code: ERR.registryParseFailed, params: { path: roots.claudeConfigFile } } })
  })
})
