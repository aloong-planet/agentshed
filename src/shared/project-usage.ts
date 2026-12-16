// The names the agents page's by-project list shows (token-stats::REQ-009/AC-03, AC-04).
import type { ProjectEntry } from './domain'
import type { ProjectUsage } from './usage'
import { mergeKey } from './path-key'

export interface NamedProjectUsage extends ProjectUsage {
  /** The directory, spelled as the project list spells it when it is a project; null when it is not known */
  path: string | null
  /** The last part of the path; empty when the directory is not known */
  name: string
  /** The path parts above the name, on rows that would otherwise share it */
  above: string | null
  /** Whether the directory is a project */
  listed: boolean
}

const parts = (path: string): string[] => path.split('/').filter(Boolean)

export function nameProjectUsage(usage: ProjectUsage[], projects: Pick<ProjectEntry, 'path'>[]): NamedProjectUsage[] {
  const registered = new Map(projects.map((p) => [mergeKey(p.path), p.path]))
  const rows = usage.map((u) => {
    const path = u.projectKey === '' ? null : (registered.get(u.projectKey) ?? u.projectKey)
    return { ...u, path, name: path === null ? '' : (parts(path).at(-1) ?? path), above: null, listed: registered.has(u.projectKey) }
  })
  const sharing = new Map<string, number>()
  for (const r of rows) {
    if (r.path !== null) sharing.set(r.name.toLowerCase(), (sharing.get(r.name.toLowerCase()) ?? 0) + 1)
  }
  return rows.map((r) =>
    r.path !== null && (sharing.get(r.name.toLowerCase()) ?? 0) > 1
      ? { ...r, above: parts(r.path).slice(-3, -1).join('/') || '/' }
      : r
  )
}
