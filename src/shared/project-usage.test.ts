// Naming the rows of the by-project list (token-stats::REQ-009/AC-03, AC-04).
import { describe, it, expect } from 'vitest'
import { nameProjectUsage } from './project-usage'

const named = (keys: string[], projects: string[] = []): Array<[string, string | null, string | null, boolean]> =>
  nameProjectUsage(keys.map((projectKey) => ({ projectKey, total: 1 })), projects.map((path) => ({ path })))
    .map((r) => [r.name, r.above, r.path, r.listed])

describe('naming directories with usage', () => {
  it('a project takes the project list\'s spelling, any other directory keeps its key, an unknown one has no path', () => {
    expect(named(['/users/me/work/myapp', '/users/me/tmp/probe', ''], ['/Users/me/Work/MyApp/', '/Users/me/unused'])).toEqual([
      ['MyApp', null, '/Users/me/Work/MyApp/', true],
      ['probe', null, '/users/me/tmp/probe', false],
      ['', null, null, false]
    ])
  })

  it('rows sharing a name, letter case aside, add the two path parts above it; the others do not', () => {
    expect(named(['/w/codex/apps/service', '/w/mirror/apps/service', '/srv/service', '/service', '/w/other'], ['/w/Codex/Apps/Service'])
      .map(([name, above]) => [name, above])).toEqual([
      ['Service', 'Codex/Apps'],
      ['service', 'mirror/apps'],
      ['service', 'srv'],
      ['service', '/'],
      ['other', null]
    ])
  })

  it('the root directory is named by its path', () => {
    expect(named(['/'])).toEqual([['/', null, '/', false]])
  })

  it('the unknown row shares its name with no directory', () => {
    expect(named(['', '/a/b'])).toEqual([['', null, null, false], ['b', null, '/a/b', false]])
  })
})
