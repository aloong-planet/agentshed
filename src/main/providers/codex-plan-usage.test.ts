// Codex's plan usage from its latest rate-limit record (plan-usage::REQ-001/AC-02, Implementation Decisions "Codex plan
// names", Failure modes). The record's shape follows Codex's `RateLimitSnapshot` as its rollouts write it — the key set
// counted over this machine's 70,016 records: limit_id, limit_name, primary, secondary, credits, plan_type,
// rate_limit_reached_type; a window `{used_percent, window_minutes, resets_at}`, a secondary of 0 minutes and a null
// primary both seen (research agent-plan-usage, local-sources).
import { describe, expect, it } from 'vitest'
import { codexPlanUsage } from './codex-plan-usage'

/** A record as Codex writes it, with the latest reading seen on this machine as its default */
function record(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    limit_id: 'codex',
    limit_name: null,
    primary: { used_percent: 42.0, window_minutes: 10080, resets_at: 1796906586 },
    secondary: null,
    credits: { has_credits: false, unlimited: false, balance: null },
    plan_type: 'prolite',
    rate_limit_reached_type: null,
    ...over
  }
}
const AT = Date.UTC(2026, 11, 7, 14, 52)

describe('a Codex reading as plan usage (plan-usage::REQ-001/AC-02)', () => {
  it('the windows are primary then secondary, by length, with the share used as given and the reset in ms; the reading is recorded at the event time', () => {
    const read = codexPlanUsage({
      at: AT,
      raw: record({
        primary: { used_percent: 12.5, window_minutes: 300, resets_at: 1796800000 },
        secondary: { used_percent: 140, window_minutes: 10080, resets_at: 1796906586 }
      })
    })
    expect(read).toEqual({
      usage: {
        plan: 'Pro 100',
        recordedAt: AT,
        windows: [
          { kind: 'minutes', minutes: 300, usedPercent: 12.5, resetsAt: 1796800000000 },
          { kind: 'minutes', minutes: 10080, usedPercent: 140, resetsAt: 1796906586000 }
        ]
      },
      problems: []
    })
  })

  it.each([
    ['a null window', null],
    ['a window of 0 minutes', { used_percent: 0, window_minutes: 0, resets_at: null }]
  ])('%s is no window', (_what, secondary) => {
    expect(codexPlanUsage({ at: AT, raw: record({ secondary }) }).usage?.windows).toEqual([
      { kind: 'minutes', minutes: 10080, usedPercent: 42, resetsAt: 1796906586000 }
    ])
  })

  it('a window with no reset time has none', () => {
    expect(codexPlanUsage({ at: AT, raw: record({ primary: { used_percent: 5, window_minutes: 10080, resets_at: null } }) }).usage?.windows).toEqual([
      { kind: 'minutes', minutes: 10080, usedPercent: 5 }
    ])
  })

  it.each([
    ['with no numeric used_percent', { window_minutes: 300, resets_at: 1 }, 'has no numeric used_percent'],
    ['with no length', { used_percent: 1, window_minutes: null, resets_at: 1 }, 'has no length in minutes'],
    ['with a negative length', { used_percent: 1, window_minutes: -300, resets_at: 1 }, 'has no length in minutes'],
    ['with a reset time that is no number', { used_percent: 1, window_minutes: 300, resets_at: '2026-12-10' }, 'has a reset time that is no number of seconds'],
    ['that is no object', 7, 'is no object']
  ])('a window %s is left out and logged; the other stays', (_what, primary, why) => {
    const read = codexPlanUsage({ at: AT, raw: record({ primary, secondary: { used_percent: 3, window_minutes: 10080, resets_at: null } }) })
    expect(read.usage?.windows).toEqual([{ kind: 'minutes', minutes: 10080, usedPercent: 3 }])
    expect(read.problems).toEqual([`the rate-limit record's primary window ${why}, so it is left out`])
  })

  it('no reading gives no plan usage (plan-usage, Failure modes: no rollout holds a record)', () => {
    expect(codexPlanUsage(null)).toEqual({ problems: [] })
  })
})

describe('the Codex plan name (plan-usage, Implementation Decisions "Codex plan names"; plan-usage::REQ-002/AC-02)', () => {
  it.each([
    ['free', 'Free'],
    ['go', 'Go'],
    ['plus', 'Plus'],
    ['pro', 'Pro 200'],
    ['prolite', 'Pro 100'],
    ['promax', 'Pro 500'],
    ['team', 'Business'],
    ['self_serve_business_usage_based', 'Business'],
    ['business', 'Enterprise'],
    ['self_serve_business_prolite', 'Business Premium'],
    ['enterprise_cbp_automation', 'Enterprise (Automation)'],
    ['enterprise', 'Enterprise'],
    ['ent26', 'Enterprise'],
    ['enterprise_cbp_usage_based', 'Enterprise'],
    ['edu', 'Edu'],
    ['edu_plus', 'Edu Plus'],
    ['edu_pro', 'Edu Pro'],
    ['sci', 'Academic Researchers'],
    ['sci_plus', 'Academic Researchers Plus']
  ])('%s reads "%s"', (code, name) => {
    expect(codexPlanUsage({ at: AT, raw: record({ plan_type: code }) }).usage?.plan).toBe(name)
  })

  it.each([
    ['a code not in the table is shown as given', 'ultra_new', 'ultra_new'],
    ['a code that names an object property is shown as given', 'constructor', 'constructor']
  ])('%s', (_what, code, name) => {
    expect(codexPlanUsage({ at: AT, raw: record({ plan_type: code }) }).usage?.plan).toBe(name)
  })

  it.each([
    ['a null plan_type', null, []],
    ['an empty plan_type', '', []],
    ['a plan_type that is no string', 7, ["the rate-limit record's plan_type is no string"]]
  ])('%s: the windows show without a plan name', (_what, plan_type, problems) => {
    const read = codexPlanUsage({ at: AT, raw: record({ plan_type }) })
    expect(read).toEqual({ usage: { recordedAt: AT, windows: [{ kind: 'minutes', minutes: 10080, usedPercent: 42, resetsAt: 1796906586000 }] }, problems })
  })

  it('a plan with no window shows the name alone', () => {
    expect(codexPlanUsage({ at: AT, raw: record({ primary: null }) }).usage).toEqual({ plan: 'Pro 100', recordedAt: AT, windows: [] })
  })
})
