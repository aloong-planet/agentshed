// issue #60: once the preference IPC handlers were extracted into an injectable seam, the behaviours
// previously guaranteed only by the order of statements in index.ts
// finally became testable — especially **the ordering of "set themeSource before persisting"**.
//
// This does not test "whether a system appearance change propagates to the UI once themeSource is set":
// that is Electron's responsibility,
// and simulating a system change with themeSource is circular (see the same note in
// appearance-mode.test.ts).
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DEFAULT_PREFS } from '@shared/prefs'
import { ERR, decodeAppError } from '@shared/errors'
import { DEFAULT_TREND_CHOICE } from '@shared/trend'
import { PrefsStore } from './prefs-store'
import type { ThemeSourceTarget } from './appearance-mode'
import { createPrefsHandlers } from './prefs-handlers'

/**
 * Take the thrown error's structured code. Codes are asserted rather than wording: the wording is now
 * produced by the renderer per language,
 * and asserting on it would pin UI copy into a main-process test (exactly the coupling ADR-0001 exists to
 * eliminate).
 */
function codeOf(fn: () => unknown): string | null {
  try {
    fn()
    return null
  } catch (e) {
    return decodeAppError(e)?.code ?? null
  }
}

/** Every field away from its default, which a store reads back for one it cannot use */
const CHOICE = { trendUnit: 'week', trendSpan: 90, trendWeeks: 'all', trendMonths: 24 } as const

describe('the preference handlers', () => {
  let dir: string
  let store: PrefsStore
  let theme: ThemeSourceTarget

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'prefs-handlers-'))
    store = new PrefsStore(dir)
    theme = { themeSource: 'system' }
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  const handlers = (): ReturnType<typeof createPrefsHandlers> =>
    createPrefsHandlers({ store: () => store, theme })

  it('accepts only a whole valid trend choice and preserves unrelated fields on disk', () => {
    const h = handlers()
    h.setTheme('amber')
    h.setLanguage('zh')
    h.setMode('dark')
    expect(h.setTrendChoice(CHOICE)).toMatchObject(CHOICE)
    expect(new PrefsStore(dir).get()).toMatchObject(CHOICE)
    for (const invalid of [60, null, {}, { ...CHOICE, trendSpan: 31 }, { ...CHOICE, trendUnit: 'all' }, { trendUnit: 'week' }]) {
      expect(codeOf(() => h.setTrendChoice(invalid))).toBe(ERR.invalidPref)
    }
    expect(new PrefsStore(dir).get()).toEqual({
      theme: 'amber', language: 'zh', mode: 'dark', ...CHOICE, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true
    })
    expect(codeOf(() => createPrefsHandlers({ store: () => null, theme }).setTrendChoice(CHOICE)))
      .toBe(ERR.prefsStoreNotReady)
  })

  it.each([
    ['setAutoCheckUpdates', 'autoCheckUpdates', 'app-update::REQ-003/AC-03'],
    ['setCodexUsageOnline', 'codexUsageOnline', 'plan-usage::REQ-013/AC-02'],
    ['setClaudeUsageRefresh', 'claudeUsageRefresh', 'plan-usage::REQ-013/AC-02']
  ] as const)('%s: a boolean persists at once and keeps the other fields; anything else throws (%s, %s)', (setter, field, _spec) => {    const h = handlers()
    h.setTheme('blue')
    expect(h[setter](false)[field]).toBe(false)
    expect(new PrefsStore(dir).get()).toEqual({ ...DEFAULT_PREFS, theme: 'blue', [field]: false })
    expect(h[setter](true)[field]).toBe(true)
    expect(new PrefsStore(dir).get()[field]).toBe(true)
    for (const invalid of ['false', 0, 1, null, undefined]) {
      expect(codeOf(() => h[setter](invalid))).toBe(ERR.invalidPref)
    }
    expect(new PrefsStore(dir).get()[field]).toBe(true)
    expect(codeOf(() => createPrefsHandlers({ store: () => null, theme })[setter](false)))
      .toBe(ERR.prefsStoreNotReady)
  })

  it('setMode: a valid value persists and sets themeSource immediately', () => {
    expect(handlers().setMode('dark')).toEqual({ ...DEFAULT_PREFS, mode: 'dark' })
    expect(theme.themeSource).toBe('dark')
    expect(new PrefsStore(dir).get().mode).toBe('dark')
  })

  it('setMode: **themeSource is still set when persisting fails**', () => {
    // This is #60's bullseye: written the other way round (persist first, then set themeSource), the
    // exception is thrown before
    // themeSource is set, so the renderer has optimistically ticked "dark" while the UI has not changed —
    // the notice says it failed and
    // the UI does not move either, a double frustration. In the correct order a failure loses only the
    // persistence: it stays in effect until the app restarts, then goes back.
    //
    // A **real** PrefsStore produces a real persistence failure: point the storage directory at a path
    // whose parent is a file,
    // so the mkdirSync inside persist() is bound to throw ENOTDIR. Nothing is stubbed; this is the real
    // failure path.
    const asFile = join(dir, 'not-a-dir')
    writeFileSync(asFile, 'x')
    const blocked = new PrefsStore(join(asFile, 'sub'))
    const h = createPrefsHandlers({ store: () => blocked, theme })

    // Assert the error came from **persisting** rather than elsewhere: a bare toThrow() cannot
    // distinguish "persist threw" from
    // "validation or the readiness check threw first", and in those cases themeSource should not have been
    // set at all,
    // which would make this case green and meaningless
    expect(codeOf(() => h.setMode('dark'))).toBe(ERR.prefsWriteFailed)
    expect(theme.themeSource).toBe('dark')
  })

  it.each([
    ['setTheme', 'blue', 'theme'],
    ['setLanguage', 'zh', 'language'],
    ['setMode', 'dark', 'mode'],
    ['setTrendChoice', CHOICE, null],
    ['setAutoCheckUpdates', false, 'autoCheckUpdates'],
    ['setCodexUsageOnline', false, 'codexUsageOnline'],
    ['setClaudeUsageRefresh', false, 'claudeUsageRefresh']
  ] as const)('%s on a store that cannot write: throws the code, with the choice in effect in memory', (setter, value, field) => {
    const asFile = join(dir, 'not-a-dir')
    writeFileSync(asFile, 'x')
    const blocked = new PrefsStore(join(asFile, 'sub'))
    const h = createPrefsHandlers({ store: () => blocked, theme })
    expect(codeOf(() => h[setter](value))).toBe(ERR.prefsWriteFailed)
    expect(blocked.get()).toMatchObject(field === null ? value : { [field]: value })
  })

  it('setMode: an invalid value throws, and **must not pass the invalid value to themeSource**', () => {
    expect(codeOf(() => handlers().setMode('auto'))).toBe(ERR.invalidPref)
    expect(theme.themeSource).toBe('system')
  })

  it('setMode: throws when preference storage is not ready, without touching themeSource', () => {
    // The order of checks matters: setting themeSource while storage is not ready means the UI changed
    // and nothing was remembered
    const h = createPrefsHandlers({ store: () => null, theme })
    expect(codeOf(() => h.setMode('dark'))).toBe(ERR.prefsStoreNotReady)
    expect(theme.themeSource).toBe('system')
  })

  it('setTheme / setLanguage: a valid value persists and an invalid one throws', () => {
    expect(handlers().setTheme('blue').theme).toBe('blue')
    expect(handlers().setLanguage('zh').language).toBe('zh')
    expect(codeOf(() => handlers().setTheme('neon'))).toBe(ERR.invalidPref)
    expect(codeOf(() => handlers().setLanguage('ko'))).toBe(ERR.invalidPref)
    // A removed language is an invalid value like any other (i18n::REQ-001/AC-03)
    for (const removed of ['fr', 'es', 'ru', 'ja']) expect(codeOf(() => handlers().setLanguage(removed)), removed).toBe(ERR.invalidPref)
    // An invalid call must leave no trace
    expect(new PrefsStore(dir).get()).toEqual({ theme: 'blue', language: 'zh', mode: 'system', ...DEFAULT_TREND_CHOICE, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true })
  })

  // The page's value reaches these setters as sent (checkedByPrefsHandlers in ipc-guards.ts, #538), so each is what
  // refuses an object or an array. The value kept is not the default, which a store reads back for one it cannot use
  it.each([
    ['setTheme', 'theme', 'amber', 'blue'],
    ['setLanguage', 'language', 'zh', 'en'],
    ['setMode', 'mode', 'dark', 'light'],
    ['setAutoCheckUpdates', 'autoCheckUpdates', false, true],
    ['setCodexUsageOnline', 'codexUsageOnline', false, true],
    ['setClaudeUsageRefresh', 'claudeUsageRefresh', false, true]
  ] as const)('%s refuses a value sent in an object or an array, and persists nothing', (setter, field, kept, wrapped) => {
    const h = handlers()
    h[setter](kept)
    expect(codeOf(() => h[setter]({ [field]: wrapped }))).toBe(ERR.invalidPref)
    expect(codeOf(() => h[setter]([wrapped]))).toBe(ERR.invalidPref)
    expect(new PrefsStore(dir).get()[field]).toBe(kept)
  })

  it('setTrendChoice refuses a choice sent in an object or an array, and persists nothing', () => {
    const h = handlers()
    h.setTrendChoice(CHOICE)
    const other = { ...CHOICE, trendUnit: 'day' }
    expect(codeOf(() => h.setTrendChoice({ trendChoice: other }))).toBe(ERR.invalidPref)
    expect(codeOf(() => h.setTrendChoice([other]))).toBe(ERR.invalidPref)
    expect(new PrefsStore(dir).get()).toMatchObject(CHOICE)
  })

  it('neither setTheme nor setLanguage touches themeSource', () => {
    // "Language and light/dark do not interfere", realised at the handler layer
    handlers().setTheme('amber')
    handlers().setLanguage('en')
    expect(theme.themeSource).toBe('system')
  })

  it('getPrefs: returns the defaults rather than throwing when storage is not ready', () => {
    // The first frame may precede the assignment in whenReady, and throwing here would leave the renderer
    // with no preferences at all
    expect(createPrefsHandlers({ store: () => null, theme }).getPrefs()).toEqual(DEFAULT_PREFS)
  })
})
