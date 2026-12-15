// Which of a project's directories Finder opens and which it only shows (project-detail::CON-002), with the system's
// answers injected, and where a path leads, against real files.
//
// Gap: the opener the app asks the system for needs Electron's app module, so it is e2e's (project-detail.spec.ts), which
// has the real one on macOS only; CI runs on Linux, where the case replaces it.
import { afterAll, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { projectDirOpening, realDirectory, type DirProbes } from './project-dir'

const FINDER = '/System/Library/CoreServices/Finder.app'
const HOME = '/Users/x'
/** The system's answers: where each path leads, and what opens it. A path in neither leads nowhere and has no opener */
const system = (leads: Record<string, string>, openers: Record<string, string>): DirProbes => ({
  directory: (p) => Promise.resolve(leads[p] ?? null),
  opener: (p) => Promise.resolve(openers[p] ?? null)
})

describe('projectDirOpening', () => {
  it.each([
    ['opens a directory the system opens as it does the home directory', { '/p': '/p' }, { '/p': FINDER, [HOME]: FINDER }, 'open', '/p'],
    ['opens it with another file manager just the same', { '/p': '/p' }, { '/p': '/A/Files.app', [HOME]: '/A/Files.app' }, 'open', '/p'],
    ['only shows a directory the system takes for an application', { '/w/cal.app': '/w/cal.app' }, { '/w/cal.app': '/w/cal.app', [HOME]: FINDER }, 'show', '/w/cal.app'],
    ['judges a link by the directory it leads to', { '/link': '/w/cal.app' }, { '/link': FINDER, '/w/cal.app': '/w/cal.app', [HOME]: FINDER }, 'show', '/w/cal.app'],
    ['only shows a directory whose opener cannot be told', { '/p': '/p' }, { [HOME]: FINDER }, 'show', '/p'],
    ['only shows it when the home directory\'s cannot be told either', { '/p': '/p' }, {}, 'show', '/p']
  ] as const)('%s', async (_what, leads, openers, how, dir) => {
    const path = Object.keys(leads)[0]
    expect(await projectDirOpening(path, HOME, system(leads, openers))).toEqual({ ok: true, how, dir })
  })
  it('refuses a path that leads to no directory', async () => {
    expect(await projectDirOpening('/gone', HOME, system({}, { '/gone': FINDER, [HOME]: FINDER }))).toEqual({ ok: false, code: 'project-dir-unreadable' })
  })
})

describe('realDirectory', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'agentshed-project-dir-')))
  afterAll(() => rmSync(root, { recursive: true, force: true }))
  const at = (name: string): string => join(root, name)
  mkdirSync(at('dir'))
  writeFileSync(at('run.command'), '')
  symlinkSync(at('dir'), at('dir-link'))
  symlinkSync(at('run.command'), at('file-link'))
  symlinkSync(at('gone'), at('dangling'))

  it.each([['dir', 'dir'], ['dir-link', 'dir']])('follows %s to the directory it leads to', async (name, real) => {
    expect(await realDirectory(at(name))).toBe(at(real))
  })
  it.each(['run.command', 'file-link', 'dangling', 'gone'])('has no directory for %s', async (name) => {
    expect(await realDirectory(at(name))).toBeNull()
  })
})
