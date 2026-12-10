// Seam: the plan usage view rules over a snapshot's record and a given present. Times are built from local calendar
// fields, so the reset's weekday and hour read the same in any zone the tests run in.
import { describe, expect, it } from 'vitest'
import type { PlanUsage, PlanWindow } from '@shared/domain'
import { age, countdown, fullName, planUsageView, shareLeft, windowName } from './plan-usage-view'

const MIN = 60_000
const NOW = new Date(2026, 11, 8, 23, 0).getTime()
const TUE_2AM = new Date(2026, 11, 15, 2, 0).getTime()

describe('the share left (plan-usage::REQ-003/AC-02)', () => {
  it.each([
    [-3, 100], [0, 100], [12.5, 87], [39.5, 60], [40, 60], [40.5, 59], [99.9, 0], [100, 0], [101, 0]
  ])('a share used of %s leaves %s', (used, left) => {
    expect(shareLeft(used)).toBe(left)
  })
})

describe('a window whose reset has passed (plan-usage::REQ-005/AC-01)', () => {
  it.each<[string, number, number, string]>([
    ['a moment before', TUE_2AM - 1, 60, '1m'],
    ['exactly at', TUE_2AM, 100, 'Not started'],
    ['a moment after', TUE_2AM + 1, 100, 'Not started']
  ])('%s its reset', (_when, now, left, label) => {
    const [ring] = planUsageView({ recordedAt: NOW, windows: [{ kind: 'weekly_all', usedPercent: 40, resetsAt: TUE_2AM }] }, 'claude', now, 'en').rings
    expect([ring.left, ring.label, ring.notStarted]).toEqual([left, label, label === 'Not started'])
  })
})

describe('the countdown (plan-usage::REQ-006/AC-01)', () => {
  it.each<[string, number, string, string]>([
    ['under a minute', 59_999, '1m', '1分钟'],
    ['a minute', MIN, '1m', '1分钟'],
    ['under an hour', 59 * MIN + 59_999, '59m', '59分钟'],
    ['an hour', 60 * MIN, '1h', '1小时'],
    ['an hour and a minute', 61 * MIN, '1h 1m', '1小时1分'],
    ['under a day', (24 * 60 - 1) * MIN + 59_999, '23h 59m', '23小时59分'],
    ['a day', 24 * 60 * MIN, '1d', '1天'],
    ['a day and a minute, the minute left out', (24 * 60 + 1) * MIN, '1d', '1天'],
    ['a day and an hour', 25 * 60 * MIN, '1d 1h', '1天1小时'],
    ['six days, three hours and some minutes', ((6 * 24 + 3) * 60 + 20) * MIN, '6d 3h', '6天3小时']
  ])('%s', (_what, ms, en, zh) => {
    expect([countdown('en', ms), countdown('zh', ms)]).toEqual([en, zh])
  })
})

describe('a window\'s name (plan-usage::REQ-004)', () => {
  it.each<[PlanWindow, string, string]>([
    [{ kind: 'session', usedPercent: 0 }, '5-hour', '5 小时'],
    [{ kind: 'weekly_all', usedPercent: 0 }, 'Weekly', '每周'],
    [{ kind: 'weekly_scoped', name: 'Fable', usedPercent: 0 }, 'Fable', 'Fable'],
    [{ kind: 'other', name: 'Claude Design', usedPercent: 0 }, 'Claude Design', 'Claude Design'],
    [{ kind: 'minutes', minutes: 300, usedPercent: 0 }, '5-hour', '5 小时'],
    [{ kind: 'minutes', minutes: 10080, usedPercent: 0 }, 'Weekly', '每周'],
    [{ kind: 'minutes', minutes: 4320, usedPercent: 0 }, '3-day', '3 天'],
    [{ kind: 'minutes', minutes: 120, usedPercent: 0 }, '2-hour', '2 小时'],
    [{ kind: 'minutes', minutes: 90, usedPercent: 0 }, '90-min', '90 分钟']
  ])('%o is "%s", in Chinese "%s"', (w, en, zh) => {
    expect([windowName('en', w), windowName('zh', w)]).toEqual([en, zh])
  })

  it.each<[PlanWindow, string, string]>([
    [{ kind: 'session', usedPercent: 0 }, '5-hour limit', '5 小时限额'],
    [{ kind: 'weekly_all', usedPercent: 0 }, 'Weekly limit (all models)', '每周限额(全部模型)'],
    [{ kind: 'weekly_scoped', name: 'Fable', usedPercent: 0 }, 'Fable weekly limit', 'Fable 每周限额'],
    [{ kind: 'other', name: 'Claude Design', usedPercent: 0 }, 'Claude Design', 'Claude Design'],
    [{ kind: 'minutes', minutes: 300, usedPercent: 0 }, '5-hour limit', '5 小时限额'],
    [{ kind: 'minutes', minutes: 10080, usedPercent: 0 }, 'Weekly limit (all models)', '每周限额(全部模型)'],
    [{ kind: 'minutes', minutes: 4320, usedPercent: 0 }, '3-day limit', '3 天限额']
  ])('plan-usage::REQ-007/AC-02: %o has the full name "%s", in Chinese "%s"', (w, en, zh) => {
    expect([fullName('en', w), fullName('zh', w)]).toEqual([en, zh])
  })
})

describe('a reading\'s age (plan-usage::REQ-007/AC-02)', () => {
  it.each<[number, string, string]>([
    [59_999, 'just now', '刚刚'],
    [MIN, '1 min ago', '1 分钟前'],
    [59 * MIN + 59_999, '59 min ago', '59 分钟前'],
    [60 * MIN, '1 h ago', '1 小时前'],
    [(24 * 60 - 1) * MIN, '23 h ago', '23 小时前'],
    [24 * 60 * MIN, '1 day ago', '1 天前'],
    [2 * 24 * 60 * MIN, '2 days ago', '2 天前']
  ])('%s ms reads "%s", in Chinese "%s"', (ms, en, zh) => {
    expect([age('en', ms), age('zh', ms)]).toEqual([en, zh])
  })
})

describe('the line under the rings (plan-usage::REQ-006/AC-02, AC-04)', () => {
  const at = (resetsAt?: number, usedPercent = 40): PlanWindow => ({ kind: 'weekly_all', usedPercent, ...(resetsAt === undefined ? {} : { resetsAt }) })
  const view = (windows: PlanWindow[], lang: 'en' | 'zh' = 'en'): ReturnType<typeof planUsageView> =>
    planUsageView({ recordedAt: NOW, windows }, 'claude', NOW, lang)

  it('windows whose labels read the same, a few microseconds apart as Claude Code\'s weekly ones are, share one line', () => {
    const v = view([at(TUE_2AM), at(TUE_2AM + 0.651)])
    expect(v.shared).toBe('Resets in 6d 3h')
    expect(view([at(TUE_2AM), at(TUE_2AM + 0.651)], 'zh').shared).toBe('6天3小时后重置')
    expect(view([at(TUE_2AM)]).shared).toBe('Resets in 6d 3h')
  })

  it('windows whose labels differ carry their own', () => {
    const v = view([at(TUE_2AM), at(NOW + 2 * 60 * MIN + 18 * MIN)])
    expect(v.shared).toBeUndefined()
    expect(v.rings.map(o => o.label)).toEqual(['6d 3h', '2h 18m'])
  })

  it('windows all not started share "Starts with your next use"', () => {
    expect(view([at(NOW - MIN), at(NOW)]).shared).toBe('Starts with your next use')
    expect(view([at(NOW - MIN), at(NOW)], 'zh').shared).toBe('下次使用时开始计时')
    // One started, one not: the labels differ
    expect(view([at(NOW - MIN), at(TUE_2AM)]).rings.map(o => o.label)).toEqual(['Not started', '6d 3h'])
  })

  it('a window with no reset time has no label, and the windows then never share a line', () => {
    const v = view([at(undefined), at(undefined)])
    expect(v.shared).toBeUndefined()
    expect(v.rings.map(o => 'label' in o)).toEqual([false, false])
    expect(view([at(TUE_2AM), at(undefined)]).rings.map(o => o.label)).toEqual(['6d 3h', undefined])
  })
})

describe('the tooltip of a ring (plan-usage::REQ-007, REQ-005/AC-02)', () => {
  const usage = (w: PlanWindow, recordedAt = NOW - 3 * MIN): PlanUsage => ({ plan: 'Max', recordedAt, windows: [w] })

  it('gives the full name with the shares, the reset with the countdown, and who recorded it how long ago', () => {
    const w: PlanWindow = { kind: 'weekly_all', usedPercent: 40, resetsAt: TUE_2AM }
    expect(planUsageView(usage(w), 'claude', NOW, 'en').rings[0].tip).toBe(
      'Weekly limit (all models): 60% left (40% used)\nResets Tuesday, Dec 15, 2:00 AM (in 6d 3h)\nClaude Code recorded this 3 min ago')
    expect(planUsageView(usage(w), 'claude', NOW, 'zh').rings[0].tip).toBe(
      '每周限额(全部模型)剩余 60%(已用 40%)\n12月15日星期二 2:00 重置(还有 6天3小时)\nClaude Code 3 分钟前记下这个数')
  })

  it('shows the agent\'s share used rounded up to a whole percent, below 0 as 0 and past 100 not held', () => {
    const tip = (usedPercent: number): string =>
      planUsageView(usage({ kind: 'session', usedPercent }), 'codex', NOW, 'en').rings[0].tip.split('\n')[0]
    expect([tip(12.5), tip(0.4), tip(40), tip(100.2), tip(-3)]).toEqual([
      '5-hour limit: 87% left (13% used)', '5-hour limit: 99% left (1% used)', '5-hour limit: 60% left (40% used)',
      '5-hour limit: 0% left (101% used)', '5-hour limit: 100% left (0% used)'])
  })

  it('leaves out the reset line for a window with no reset time (plan-usage::REQ-007/AC-03)', () => {
    expect(planUsageView(usage({ kind: 'weekly_scoped', name: 'Fable', usedPercent: 73 }), 'claude', NOW, 'en').rings[0].tip).toBe(
      'Fable weekly limit: 27% left (73% used)\nClaude Code recorded this 3 min ago')
  })

  it('for a window not started says when it reset, that no use is recorded since, when the next period starts, and the last record\'s age', () => {
    const w: PlanWindow = { kind: 'weekly_all', usedPercent: 40, resetsAt: TUE_2AM }
    const later = TUE_2AM + 60 * MIN
    expect(planUsageView(usage(w, NOW), 'claude', later, 'en').rings[0].tip).toBe(
      'Weekly limit (all models) reset Tuesday, Dec 15, 2:00 AM, and Claude Code has recorded no use since: 100% left\n' +
      'The next period starts with your next use\nThe last record was 6 days ago')
    expect(planUsageView(usage(w, NOW), 'claude', later, 'zh').rings[0].tip).toBe(
      '每周限额(全部模型)已于 12月15日星期二 2:00 重置,之后 Claude Code 没有记下用量:剩余 100%\n新一轮从下次使用时开始计时\n上一条记录是6 天前')
  })

  // The provider's Codex reading names OpenAI where a record names its agent (plan-usage::REQ-007/AC-01, REQ-005/AC-02)
  const read = (w: PlanWindow, recordedAt = NOW - 3 * MIN): PlanUsage => ({ ...usage(w, recordedAt), source: 'provider' })

  it('for the provider\'s reading, says it was read from OpenAI and how long ago', () => {
    const w: PlanWindow = { kind: 'minutes', minutes: 10080, usedPercent: 40, resetsAt: TUE_2AM }
    expect(planUsageView(read(w), 'codex', NOW, 'en').rings[0].tip).toBe(
      'Weekly limit (all models): 60% left (40% used)\nResets Tuesday, Dec 15, 2:00 AM (in 6d 3h)\nRead from OpenAI 3 min ago')
    expect(planUsageView(read(w), 'codex', NOW, 'zh').rings[0].tip.split('\n')[2]).toBe('3 分钟前从 OpenAI 读取')
  })

  it('for the provider\'s reading of a window not started, says no use was read since and the last reading\'s age', () => {
    const w: PlanWindow = { kind: 'minutes', minutes: 10080, usedPercent: 40, resetsAt: TUE_2AM }
    const later = TUE_2AM + 60 * MIN
    expect(planUsageView(read(w, NOW), 'codex', later, 'en').rings[0].tip).toBe(
      'Weekly limit (all models) reset Tuesday, Dec 15, 2:00 AM, and no use has been read since: 100% left\n' +
      'The next period starts with your next use\nThe last reading from OpenAI was 6 days ago')
    expect(planUsageView(read(w, NOW), 'codex', later, 'zh').rings[0].tip).toBe(
      '每周限额(全部模型)已于 12月15日星期二 2:00 重置,之后没有读到用量:剩余 100%\n新一轮从下次使用时开始计时\n上一次从 OpenAI 读取是6 天前')
  })

  it('a record marked as one reads as a record', () => {
    const w: PlanWindow = { kind: 'minutes', minutes: 300, usedPercent: 40 }
    expect(planUsageView({ ...usage(w), source: 'record' }, 'codex', NOW, 'en').rings[0].tip).toBe('5-hour limit: 60% left (40% used)\nCodex recorded this 3 min ago')
  })

  it.each([['a reading of its own', 'record'], ['the provider\'s reading', 'provider']] as const)(
    'while OpenAI refuses Codex\'s sign-in for good, each Codex ring\'s tooltip, on %s, ends by asking to sign in again (plan-usage::REQ-007/AC-04)', (_on, source) => {
      const going: PlanWindow = { kind: 'minutes', minutes: 300, usedPercent: 40, resetsAt: TUE_2AM }
      const done: PlanWindow = { kind: 'minutes', minutes: 10080, usedPercent: 40, resetsAt: NOW - MIN }
      const view = planUsageView({ recordedAt: NOW - 3 * MIN, windows: [going, done], source }, 'codex', NOW, 'en', true)
      expect(view.rings.map((r) => r.tip.split('\n').at(-1))).toEqual(['Sign in to Codex again to read its usage from OpenAI', 'Sign in to Codex again to read its usage from OpenAI'])
      expect(planUsageView({ recordedAt: NOW - 3 * MIN, windows: [going], source }, 'codex', NOW, 'zh', true).rings[0].tip.split('\n').at(-1))
        .toBe('重新登录 Codex 后，才能从 OpenAI 读取它的用量')
    })

  it('the refusal touches no other side\'s rings, and none while OpenAI has not refused', () => {
    const w: PlanWindow = { kind: 'session', usedPercent: 40 }
    expect(planUsageView(usage(w), 'claude', NOW, 'en', true).rings[0].tip).not.toMatch(/Sign in/)
    expect(planUsageView(usage(w), 'codex', NOW, 'en', false).rings[0].tip).not.toMatch(/Sign in/)
  })
})

describe('a ring\'s key (plan-usage::REQ-008/AC-02)', () => {
  const keys = (windows: PlanWindow[], lang: 'en' | 'zh' = 'en'): string[] =>
    planUsageView({ recordedAt: NOW, windows }, 'claude', NOW, lang).rings.map(o => o.key)

  it('differs for every window, a repeat included, and stays with its window across readings and languages', () => {
    const list: PlanWindow[] = [
      { kind: 'weekly_all', usedPercent: 1 }, { kind: 'weekly_scoped', name: 'Fable', usedPercent: 1 },
      { kind: 'weekly_scoped', name: 'Opus', usedPercent: 1 }, { kind: 'other', name: 'Fable', usedPercent: 1 },
      { kind: 'minutes', minutes: 300, usedPercent: 1 }, { kind: 'minutes', minutes: 10080, usedPercent: 1 },
      { kind: 'weekly_scoped', name: 'Fable', usedPercent: 9 }
    ]
    const before = keys(list)
    expect(new Set(before).size).toBe(list.length)
    expect(keys([{ kind: 'session', usedPercent: 1 }, ...list]).slice(1)).toEqual(before)
    // A window of a kind already listed, ahead of the others of that kind: another model's weekly window before Fable,
    // another length before the 5-hour one
    const inserted = keys([list[0], { kind: 'weekly_scoped', name: 'Sonnet', usedPercent: 1 }, ...list.slice(1, 4),
      { kind: 'minutes', minutes: 4320, usedPercent: 1 }, ...list.slice(4)])
    expect([inserted[0], ...inserted.slice(2, 5), ...inserted.slice(6)]).toEqual(before)
    expect(keys(list.map(w => ({ ...w, usedPercent: 50, resetsAt: TUE_2AM })))).toEqual(before)
    expect(keys(list, 'zh')).toEqual(before)
  })
})

describe('the plan name (plan-usage::REQ-002/AC-02)', () => {
  it('is carried with no windows, and absent with windows alone', () => {
    expect(planUsageView({ plan: 'Max (20x)', windows: [] }, 'claude', NOW, 'en')).toEqual({ plan: 'Max (20x)', rings: [] })
    expect('plan' in planUsageView({ recordedAt: NOW, windows: [{ kind: 'session', usedPercent: 1 }] }, 'claude', NOW, 'en')).toBe(false)
  })
})
