// The provider's Codex reading (plan-usage::REQ-001/AC-04, REQ-011/AC-05, Failure modes). The reply's shape follows a
// live reply to Agentshed's own request on the owner's machine (2026-12-10, only the key names and the plan and window
// fields printed): top-level user_id, account_id, email, plan_type, rate_limit, code_review_rate_limit,
// additional_rate_limits, model_usage, credits, spend_control, rate_limit_reached_type, promo, rate_limit_reset_credits;
// rate_limit allowed, limit_reached, primary_window, secondary_window; a window used_percent, limit_window_seconds,
// reset_at, reset_after_seconds; secondary null.
import { describe, expect, it } from 'vitest'
import { providerPlanUsage } from './reply'

const AT = Date.UTC(2026, 11, 10, 8, 30)

/** A reply as OpenAI gave it, values made up, the e-mail and ids included */
function reply(over: Record<string, unknown> = {}, limits: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    user_id: 'user-made-up', account_id: 'acct-made-up', email: 'someone@example.com', plan_type: 'prolite',
    rate_limit: {
      allowed: false, limit_reached: true,
      primary_window: { used_percent: 100, limit_window_seconds: 604800, reset_at: 1796906586, reset_after_seconds: 15612 },
      secondary_window: null,
      ...limits
    },
    code_review_rate_limit: { primary_window: { used_percent: 3, limit_window_seconds: 604800, reset_at: 1796906586 } },
    additional_rate_limits: [], model_usage: {}, credits: { has_credits: false, balance: '0' }, spend_control: null,
    rate_limit_reached_type: 'primary', promo: null, rate_limit_reset_credits: null,
    ...over
  }
}

describe('a usage reply as the provider\'s Codex reading (plan-usage::REQ-001/AC-04)', () => {
  it('a live-shaped reply gives the plan by the record\'s table and one weekly window, read when the reply arrived, marked as the provider\'s, and nothing of the account', () => {
    const read = providerPlanUsage(reply(), AT)
    expect(read).toEqual({
      usage: { plan: 'Pro 100', recordedAt: AT, windows: [{ kind: 'minutes', minutes: 10080, usedPercent: 100, resetsAt: 1796906586000 }], source: 'provider' },
      problems: []
    })
    expect(JSON.stringify(read)).not.toMatch(/someone@example\.com|user-made-up|acct-made-up/)
  })

  it('the windows are primary then secondary', () => {
    const read = providerPlanUsage(reply({}, {
      primary_window: { used_percent: 12.5, limit_window_seconds: 18000, reset_at: 1796800000 },
      secondary_window: { used_percent: 40, limit_window_seconds: 604800, reset_at: 1796906586 }
    }), AT)
    expect(read.usage?.windows).toEqual([
      { kind: 'minutes', minutes: 300, usedPercent: 12.5, resetsAt: 1796800000000 },
      { kind: 'minutes', minutes: 10080, usedPercent: 40, resetsAt: 1796906586000 }
    ])
  })

  it.each([
    ['null', null], ['absent', undefined], ['of 0 seconds', { used_percent: 5, limit_window_seconds: 0, reset_at: 1796906586 }]
  ])('a secondary window that is %s is no limit window, and nothing is logged', (_what, secondary) => {
    const read = providerPlanUsage(reply({}, { secondary_window: secondary }), AT)
    expect(read.usage?.windows.map((w) => w.kind === 'minutes' && w.minutes)).toEqual([10080])
    expect(read.problems).toEqual([])
  })

  it.each([['0', 0], ['null', null], ['absent', undefined]])('a reset_at of %s is no reset time', (_what, reset) => {
    const read = providerPlanUsage(reply({}, { primary_window: { used_percent: 30, limit_window_seconds: 18000, reset_at: reset } }), AT)
    expect(read.usage?.windows).toEqual([{ kind: 'minutes', minutes: 300, usedPercent: 30 }])
  })
})

describe('a malformed usage reply (plan-usage, Failure modes)', () => {
  it.each([
    ['no object', 'a string'],
    ['an array', [1]],
    ['an object, no rate_limit', { plan_type: 'plus' }],
    ['a rate_limit that is no object', { plan_type: 'plus', rate_limit: 'busy' }]
  ])('a reply that is %s gives no reading, logged', (_what, body) => {
    const read = providerPlanUsage(body, AT)
    expect(read.usage).toBeUndefined()
    expect(read.problems).toHaveLength(1)
  })

  it.each([
    ['no object', 7, 'is no object'],
    ['a used_percent that is no number', { used_percent: '40', limit_window_seconds: 18000, reset_at: 1 }, 'has no numeric used_percent'],
    ['a length that is no whole number of minutes', { used_percent: 4, limit_window_seconds: 90, reset_at: 1 }, 'has no length in whole minutes'],
    ['a negative length', { used_percent: 4, limit_window_seconds: -60, reset_at: 1 }, 'has no length in whole minutes'],
    ['a length that is null', { used_percent: 4, limit_window_seconds: null, reset_at: 1 }, 'has no length in whole minutes'],
    ['a reset_at that is no number', { used_percent: 4, limit_window_seconds: 18000, reset_at: '2026-12-10' }, 'has a reset time that is no number of seconds']
  ])('a primary window with %s is left out and logged by name, and the secondary still shows', (_what, primary, reason) => {
    const read = providerPlanUsage(reply({}, { primary_window: primary, secondary_window: { used_percent: 40, limit_window_seconds: 604800, reset_at: 1796906586 } }), AT)
    expect(read.usage?.windows).toEqual([{ kind: 'minutes', minutes: 10080, usedPercent: 40, resetsAt: 1796906586000 }])
    expect(read.problems).toEqual([`the usage reply's primary_window ${reason}, so it is left out`])
  })

  it.each([
    ['null', null, undefined, []],
    ['empty', '', undefined, []],
    ['not in the table', 'galaxy', 'galaxy', []],
    ['no string', 3, undefined, ['the usage reply\'s plan_type is no string']]
  ])('a plan_type that is %s is read as the record\'s is: the windows show with that plan name', (_what, planType, plan, problems) => {
    const read = providerPlanUsage(reply({ plan_type: planType }), AT)
    expect(read.usage?.plan).toBe(plan)
    expect(read.usage?.windows).toHaveLength(1)
    expect(read.problems).toEqual(problems)
  })

  it('a reply with neither a plan nor a window gives no reading', () => {
    expect(providerPlanUsage(reply({ plan_type: null }, { primary_window: null }), AT)).toEqual({ problems: [] })
  })

  it('a reply with a plan and no window gives the plan alone, at the time the reply arrived', () => {
    expect(providerPlanUsage(reply({}, { primary_window: null }), AT).usage).toEqual({ plan: 'Pro 100', recordedAt: AT, windows: [], source: 'provider' })
  })
})
