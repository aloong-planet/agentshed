// appearance ticket 01: PrefsStore — the app's own prefs.json, defaulting to purple, falling back on
// corruption or invalid values, written atomically.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { chmodSync, mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { decodeAppError } from '@shared/errors'
import { DEFAULT_TREND_CHOICE } from '@shared/trend'
import { PrefsStore } from './prefs-store'

/** The other fields of the trend choice, where a case is about another preference */
const OTHER_UNITS = { trendUnit: 'day', trendWeeks: 13, trendMonths: 12 } as const

describe('PrefsStore', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'prefs-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('a file written by a build that knows only days keeps its span and reads the other units as their defaults', () => {
    writeFileSync(join(dir, 'prefs.json'), JSON.stringify({
      theme: 'blue', language: 'en', mode: 'dark', trendSpan: 60
    }))
    expect(new PrefsStore(dir).get()).toEqual({
      theme: 'blue', language: 'en', mode: 'dark', trendSpan: 60, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true
    })
  })

  it('the trend choice is saved under its four names and read back whole', () => {
    const choice = { trendUnit: 'month', trendSpan: 180, trendWeeks: 'all', trendMonths: 48 } as const
    new PrefsStore(dir).setTrendChoice(choice)
    expect(JSON.parse(readFileSync(join(dir, 'prefs.json'), 'utf8'))).toMatchObject(choice)
    expect(new PrefsStore(dir).get()).toMatchObject({ theme: 'purple', ...choice })
  })

  it.each([undefined, null, '60', 45, 0])('invalid or absent span %s defaults only that field', (trendSpan) => {
    writeFileSync(join(dir, 'prefs.json'), JSON.stringify({
      theme: 'amber', language: 'zh', mode: 'dark', trendSpan
    }))
    expect(new PrefsStore(dir).get()).toEqual({
      theme: 'amber', language: 'zh', mode: 'dark', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true
    })
  })

  it('a failed atomic replacement keeps the last complete record across reopening', () => {
    const store = new PrefsStore(dir)
    store.setTrendChoice({ ...DEFAULT_TREND_CHOICE, trendSpan: 60 })
    // A directory at the temporary-file path causes a real write failure before rename.
    mkdirSync(join(dir, `.prefs.json.tmp-${process.pid}`))
    let thrown: unknown
    try {
      store.setTrendChoice({ ...DEFAULT_TREND_CHOICE, trendSpan: 90 })
    } catch (e) {
      thrown = e
    }
    // The code alone crosses IPC: what the system said, and the path it named, would reach the screen as they are
    expect(decodeAppError(thrown)?.code).toBe('prefs-write-failed')
    expect((thrown as Error).message).not.toMatch(/EISDIR|prefs\.json/)
    expect(store.get().trendSpan).toBe(90)
    expect(new PrefsStore(dir).get().trendSpan).toBe(60)
  })

  it('a later save that succeeds writes the earlier unsaved choice with it: the record is written whole', () => {
    const store = new PrefsStore(dir)
    const blocked = join(dir, `.prefs.json.tmp-${process.pid}`)
    mkdirSync(blocked)
    expect(() => store.setTheme('blue')).toThrow()
    rmSync(blocked, { recursive: true })
    store.setMode('dark')
    expect(new PrefsStore(dir).get()).toMatchObject({ theme: 'blue', mode: 'dark' })
  })

  it('with no file: purple + follow the system language + follow the system appearance + automatic update checks on', () => {
    expect(new PrefsStore(dir).get()).toEqual({
      theme: 'purple',
      language: 'system',
      mode: 'system', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true
    })
  })

  it('setMode persists; "follow system" reads back as "follow system"', () => {
    const s = new PrefsStore(dir)
    s.setMode('dark')
    expect(new PrefsStore(dir).get().mode).toBe('dark')
    // The key point, structurally identical to language: what is stored is the **policy**, not the
    // light/dark of that moment. If the implementation persisted "follow system"
    // as the light/dark evaluated at write time, this would read back a concrete value and
    // "follow system" would degrade into a one-off snapshot — later system appearance changes would no
    // longer be followed
    s.setMode('system')
    expect(new PrefsStore(dir).get().mode).toBe('system')
  })

  it('setLanguage persists; "follow system" reads back as "follow system"', () => {
    const s = new PrefsStore(dir)
    s.setLanguage('en')
    expect(new PrefsStore(dir).get().language).toBe('en')
    // The key point: what is stored is the **preference**, not the resolution. If the implementation
    // persisted "follow system" as whatever language it resolved to,
    // this would read back 'zh' or 'en' and "follow system" would have degraded into a one-off snapshot
    s.setLanguage('system')
    expect(new PrefsStore(dir).get().language).toBe('system')
  })

  it('changing one field leaves the others alone', () => {
    const s = new PrefsStore(dir)
    s.setTheme('amber')
    s.setLanguage('en')
    expect(new PrefsStore(dir).get()).toEqual({ theme: 'amber', language: 'en', mode: 'system', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true })
    s.setTheme('blue')
    expect(new PrefsStore(dir).get()).toEqual({ theme: 'blue', language: 'en', mode: 'system', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true })
  })

  it('the two "follow system" settings, language and appearance mode, do not interfere', () => {
    // They are **independent fields** at the preference layer, and this case tests for "no accidental
    // coupling" —
    // changing the language pushing mode back to its default, or changing the mode resetting the
    // language, both go red here.
    // "Whether a system appearance change propagates to the UI" is not tested here; that is Electron's
    // responsibility (see ticket 04's responsibility boundary)
    const s = new PrefsStore(dir)
    s.setMode('dark')
    s.setLanguage('zh')
    expect(new PrefsStore(dir).get()).toEqual({ theme: 'purple', language: 'zh', mode: 'dark', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true })
    // Changing the language leaves mode alone
    s.setLanguage('system')
    expect(new PrefsStore(dir).get().mode).toBe('dark')
    // Changing the mode leaves the language alone
    s.setMode('light')
    expect(new PrefsStore(dir).get().language).toBe('system')
  })

  it('one invalid field degrades only itself, without affecting the others', () => {
    // The "degradation may only hurt itself" invariant: back when there was only one field, "revert the
    // whole thing" and "revert per field"
    // behaved identically; they only parted ways once a second field was added, which is why every new
    // field has to bring this test
    writeFileSync(
      join(dir, 'prefs.json'),
      JSON.stringify({ theme: 'amber', language: 'ko', mode: 'dark' })
    )
    expect(new PrefsStore(dir).get()).toEqual({ theme: 'amber', language: 'system', mode: 'dark', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true })
    writeFileSync(
      join(dir, 'prefs.json'),
      JSON.stringify({ theme: 'neon', language: 'zh', mode: 'dark' })
    )
    expect(new PrefsStore(dir).get()).toEqual({ theme: 'purple', language: 'zh', mode: 'dark', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true })
  })

  it('an invalid mode degrades only mode, with the language and theme still read correctly', () => {
    // Ticket 04's AC: one invalid preference degrades only itself. Construct a file with an invalid mode
    // but a valid language and theme —
    // if the implementation reverted the whole thing, the user would lose two unrelated choices at once
    writeFileSync(
      join(dir, 'prefs.json'),
      JSON.stringify({ theme: 'amber', language: 'en', mode: 'auto' })
    )
    expect(new PrefsStore(dir).get()).toEqual({ theme: 'amber', language: 'en', mode: 'system', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true })
  })

  it.each(['fr', 'es', 'ru', 'ja'])('a stored removed language %s reads as follow system, the other fields kept (i18n::REQ-003)', (language) => {
    // French, Spanish, Russian and Japanese were removed before the first release (ADR-0035), so only a
    // development machine's file can still name one. The file has a real one's shape: all five fields
    writeFileSync(join(dir, 'prefs.json'), JSON.stringify({ theme: 'blue', language, mode: 'dark', trendSpan: 90, ...OTHER_UNITS, autoCheckUpdates: false, codexUsageOnline: true, claudeUsageRefresh: true }))
    expect(new PrefsStore(dir).get()).toEqual({ theme: 'blue', language: 'system', mode: 'dark', trendSpan: 90, ...OTHER_UNITS, autoCheckUpdates: false, codexUsageOnline: true, claudeUsageRefresh: true })
  })

  it('a file holding only theme: keeps it and fills in the language and mode defaults', () => {
    // A file missing fields must not lose the ones it does have. Deliberately **not** described as an
    // "old file": since the theme key was renamed without a compatible read, a genuinely old file
    // (which spelled it `scheme`) loses its theme by design — calling this the upgrade case would
    // suggest a compatibility this code does not provide.
    writeFileSync(join(dir, 'prefs.json'), JSON.stringify({ theme: 'blue' }))
    expect(new PrefsStore(dir).get()).toEqual({
      theme: 'blue',
      language: 'system',
      mode: 'system', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true
    })
  })

  it('a file holding theme + language: keeps both and fills in the mode default', () => {
    // Same point as above: this is field-level defaulting, not cross-version key compatibility
    writeFileSync(join(dir, 'prefs.json'), JSON.stringify({ theme: 'amber', language: 'en' }))
    expect(new PrefsStore(dir).get()).toEqual({ theme: 'amber', language: 'en', mode: 'system', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true })
  })

  it('setTheme persists and all three values read back', () => {
    const s = new PrefsStore(dir)
    s.setTheme('blue')
    expect(new PrefsStore(dir).get().theme).toBe('blue')
    s.setTheme('amber')
    expect(new PrefsStore(dir).get().theme).toBe('amber')
    s.setTheme('purple')
    expect(new PrefsStore(dir).get().theme).toBe('purple')
  })

  it('a corrupt or invalid theme falls back to purple without throwing', () => {
    writeFileSync(join(dir, 'prefs.json'), 'not-json')
    expect(new PrefsStore(dir).get().theme).toBe('purple')
    writeFileSync(join(dir, 'prefs.json'), JSON.stringify({ theme: 'neon' }))
    expect(new PrefsStore(dir).get().theme).toBe('purple')
    writeFileSync(join(dir, 'prefs.json'), JSON.stringify({}))
    expect(new PrefsStore(dir).get().theme).toBe('purple')
    writeFileSync(join(dir, 'prefs.json'), JSON.stringify(null))
    expect(new PrefsStore(dir).get().theme).toBe('purple')
  })

  it('a valid file reads back; after writing, the disk holds an object', () => {
    writeFileSync(
      join(dir, 'prefs.json'),
      JSON.stringify({ theme: 'amber', language: 'zh', mode: 'light' }, null, 2)
    )
    expect(new PrefsStore(dir).get().theme).toBe('amber')
    const s = new PrefsStore(dir)
    s.setTheme('blue')
    const raw = JSON.parse(readFileSync(join(dir, 'prefs.json'), 'utf8')) as Record<string, string>
    expect(raw).toEqual({ theme: 'blue', language: 'zh', mode: 'light', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true })
  })

  it('the automatic-checks switch persists off and back on, leaving the other preferences alone (app-update::US-002/AC-02)', () => {
    const s = new PrefsStore(dir)
    s.setTheme('amber')
    s.setAutoCheckUpdates(false)
    expect(new PrefsStore(dir).get()).toEqual({ theme: 'amber', language: 'system', mode: 'system', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: false, codexUsageOnline: true, claudeUsageRefresh: true })
    s.setAutoCheckUpdates(true)
    expect(new PrefsStore(dir).get().autoCheckUpdates).toBe(true)
  })

  it.each(['autoCheckUpdates', 'codexUsageOnline', 'claudeUsageRefresh'].flatMap((field) => ['false', 0, null, 'off'].map((value) => [field, value] as const)))(
    'an invalid stored %s value %s falls back to on, alone (app-update::US-002/AC-02, plan-usage::REQ-013/AC-02)', (field, value) => {
      const saved = { theme: 'blue', language: 'en', mode: 'dark', trendSpan: 90, ...OTHER_UNITS, autoCheckUpdates: false, codexUsageOnline: false, claudeUsageRefresh: false } as const
      writeFileSync(join(dir, 'prefs.json'), JSON.stringify({ ...saved, [field]: value }))
      expect(new PrefsStore(dir).get()).toEqual({ ...saved, [field]: true })
    })

  it.each([['setCodexUsageOnline', 'codexUsageOnline'], ['setClaudeUsageRefresh', 'claudeUsageRefresh']] as const)(
    '%s persists off and back on, leaving the other preferences alone (plan-usage::REQ-013/AC-02)', (setter, field) => {
      const s = new PrefsStore(dir)
      s.setTheme('amber')
      s[setter](false)
      expect(new PrefsStore(dir).get()).toEqual({ theme: 'amber', language: 'system', mode: 'system', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true, [field]: false })
      s[setter](true)
      expect(new PrefsStore(dir).get()[field]).toBe(true)
    })

  // A preference file that exists and cannot be read (#367): before this, a read failure counted as a corrupt file, so
  // the next save wrote the defaults over the user's other choices
  describe.skipIf(process.getuid?.() === 0)('a file that cannot be read', () => {
    const SAVED = JSON.stringify({ theme: 'blue', language: 'zh', mode: 'dark', trendSpan: 90, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true }, null, 2)
    let file: string
    beforeEach(() => {
      file = join(dir, 'prefs.json')
      writeFileSync(file, SAVED)
      chmodSync(file, 0o000)
    })
    const codeOf = (fn: () => unknown): string | undefined => {
      try {
        fn()
      } catch (e) {
        return decodeAppError(e)?.code
      }
      return undefined
    }
    const bytes = (): string => {
      chmodSync(file, 0o644)
      return readFileSync(file, 'utf8')
    }

    it.each([
      ['theme', (s: PrefsStore) => s.setTheme('amber'), { theme: 'amber' }],
      ['language', (s: PrefsStore) => s.setLanguage('en'), { language: 'en' }],
      ['mode', (s: PrefsStore) => s.setMode('light'), { mode: 'light' }],
      ['trend choice', (s: PrefsStore) => s.setTrendChoice({ ...DEFAULT_TREND_CHOICE, trendUnit: 'week' }), { trendUnit: 'week' }],
      ['automatic checks', (s: PrefsStore) => s.setAutoCheckUpdates(true), { autoCheckUpdates: true }],
      ['read of Codex usage from OpenAI', (s: PrefsStore) => s.setCodexUsageOnline(true), { codexUsageOnline: true }],
      ['refresh of Claude Code usage', (s: PrefsStore) => s.setClaudeUsageRefresh(true), { claudeUsageRefresh: true }]
    ])('saving the %s fails with the code, keeps the file as it was and holds the choice in memory', (_name, save, held) => {
      const store = new PrefsStore(dir)
      expect(codeOf(() => save(store))).toBe('prefs-write-failed')
      expect(store.get()).toMatchObject(held)
      expect(readdirSync(dir)).toEqual(['prefs.json'])
      expect(bytes()).toBe(SAVED)
    })

    it('reads as the defaults with automatic checks, the read of Codex usage from OpenAI and the refresh of Claude Code usage off: the app cannot know the user allowed them (plan-usage::REQ-013/AC-02)', () => {
      expect(new PrefsStore(dir).get()).toEqual({ theme: 'purple', language: 'system', mode: 'system', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: false, codexUsageOnline: false, claudeUsageRefresh: false })
    })

    it('turning automatic checks on fails to save and is in effect for this run: the user asked for them', () => {
      const store = new PrefsStore(dir)
      expect(codeOf(() => store.setAutoCheckUpdates(true))).toBe('prefs-write-failed')
      expect(store.get().autoCheckUpdates).toBe(true)
    })

    it('once the file can be read, the next launch uses it, and the choice that failed to save is gone', () => {
      expect(codeOf(() => new PrefsStore(dir).setTheme('amber'))).toBe('prefs-write-failed')
      chmodSync(file, 0o644)
      expect(new PrefsStore(dir).get()).toEqual({ theme: 'blue', language: 'zh', mode: 'dark', trendSpan: 90, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true })
    })

    it('a file that becomes readable during the run stays blocked until the next launch: memory holds the defaults', () => {
      const store = new PrefsStore(dir)
      chmodSync(file, 0o644)
      expect(codeOf(() => store.setTheme('amber'))).toBe('prefs-write-failed')
      expect(readFileSync(file, 'utf8')).toBe(SAVED)
    })

    it('a directory at the file\'s path fails every save and reads as unreadable', () => {
      rmSync(file)
      mkdirSync(file)
      const store = new PrefsStore(dir)
      expect(store.get().autoCheckUpdates).toBe(false)
      expect(codeOf(() => store.setTheme('amber'))).toBe('prefs-write-failed')
    })
  })

  it.skipIf(process.getuid?.() === 0)('a file that stops being readable after launch is replaced from memory, which holds the whole record (token-stats C23\'s rule)', () => {
    const file = join(dir, 'prefs.json')
    writeFileSync(file, JSON.stringify({ theme: 'blue', language: 'zh', mode: 'dark', trendSpan: 90, ...OTHER_UNITS, autoCheckUpdates: false, codexUsageOnline: true, claudeUsageRefresh: true }))
    const store = new PrefsStore(dir)
    chmodSync(file, 0o000)
    store.setTheme('amber')
    expect(new PrefsStore(dir).get()).toEqual({ theme: 'amber', language: 'zh', mode: 'dark', trendSpan: 90, ...OTHER_UNITS, autoCheckUpdates: false, codexUsageOnline: true, claudeUsageRefresh: true })
  })

  it.each(['not-json', 'null'])('a file that reads and does not parse (%s) still degrades, keeps automatic checks on and is replaced on save', (content) => {
    writeFileSync(join(dir, 'prefs.json'), content)
    const store = new PrefsStore(dir)
    expect(store.get()).toEqual({ theme: 'purple', language: 'system', mode: 'system', trendSpan: 30, ...OTHER_UNITS, autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true })
    store.setTheme('blue')
    expect(new PrefsStore(dir).get().theme).toBe('blue')
  })

  it('writes are atomic: no temporary file is left in the directory', () => {
    const s = new PrefsStore(dir)
    s.setTheme('blue')
    expect(readdirSync(dir)).toEqual(['prefs.json'])
  })
})
