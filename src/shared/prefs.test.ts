// Cross-process contract validation for the preferences. Note this has different semantics from
// PrefsStore's file-read degradation:
// here anything not meeting the contract is refused wholesale (the protocol is broken), while there one
// bad field degrades only itself (see prefs-store.test.ts).
import { describe, it, expect } from 'vitest'
import { parsePrefs, DEFAULT_PREFS } from './prefs'

/** The other fields of the trend choice, where a case is about another preference */
const OTHER_UNITS = { trendUnit: 'day', trendWeeks: 13, trendMonths: 12 } as const

describe('parsePrefs (cross-process entry validation)', () => {
  it('the defaults: purple + follow the system language + follow the system appearance', () => {
    expect(DEFAULT_PREFS).toEqual({ theme: 'purple', language: 'system', mode: 'system', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true })
  })

  it('accepts a valid object and drops extra fields', () => {
    expect(parsePrefs({ theme: 'blue', language: 'en', mode: 'dark', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: false, codexUsageOnline: true, claudeUsageRefresh: true })).toEqual({
      theme: 'blue',
      language: 'en',
      mode: 'dark', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: false, codexUsageOnline: true, claudeUsageRefresh: true
    })
    expect(parsePrefs({ theme: 'purple', language: 'system', mode: 'system', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true, extra: 1 })).toEqual({
      theme: 'purple',
      language: 'system',
      mode: 'system', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true
    })
  })

  it('"follow system" is a valid language preference value', () => {
    // It is not a language but a policy — the validator has to admit it,
    // or a user following the system would be judged a contract violation on every launch
    expect(parsePrefs({ theme: 'purple', language: 'system', mode: 'system', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true })?.language).toBe(
      'system'
    )
  })

  it('"follow system" is likewise a valid appearance mode value', () => {
    // Structurally identical to language: mode stores the policy, not the light/dark resolved at that
    // moment
    expect(parsePrefs({ theme: 'purple', language: 'zh', mode: 'system', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true })?.mode).toBe('system')
  })

  it.each([
    ['trendSpan', undefined], ['trendSpan', '60'], ['trendUnit', 'hour'], ['trendWeeks', 12], ['trendMonths', null]
  ])('rejects an IPC trend choice whose %s is %s', (field, value) => {
    expect(parsePrefs({ theme: 'blue', language: 'en', mode: 'dark', trendSpan: 30, ...OTHER_UNITS, [field]: value, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true })).toBeNull()
  })

  it.each(['autoCheckUpdates', 'codexUsageOnline', 'claudeUsageRefresh'].flatMap((field) => [undefined, null, 'false', 0].map((value) => [field, value] as const)))(
    'rejects a %s switch %s that is not a boolean', (field, value) => {
      expect(parsePrefs({ theme: 'blue', language: 'en', mode: 'dark', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true, [field]: value })).toBeNull()
    })

  it('one field failing the contract refuses the whole thing', () => {
    expect(parsePrefs({ theme: 'neon', language: 'en', mode: 'dark', trendSpan: 30, ...OTHER_UNITS })).toBeNull()
    expect(parsePrefs({ theme: 'blue', language: 'ko', mode: 'dark', trendSpan: 30, ...OTHER_UNITS })).toBeNull()
    expect(parsePrefs({ theme: 'blue', language: 'en', mode: 'auto', trendSpan: 30, ...OTHER_UNITS })).toBeNull()
    expect(parsePrefs({ theme: 'blue', language: 'en' })).toBeNull()
    expect(parsePrefs({ theme: 'blue' })).toBeNull()
    expect(parsePrefs({ language: 'en' })).toBeNull()
    expect(parsePrefs({})).toBeNull()
    expect(parsePrefs(null)).toBeNull()
    expect(parsePrefs('purple')).toBeNull()
  })
})
