// Global search's presentation (global-search US-001/AC-04, AC-07): the payload's sessions grouped by
// project and put in order, which projects are folded, and what the results area shows. Pure functions, so
// they are tested without the page.
import type { GlobalSearchResult, GlobalSearchSession } from '@shared/domain'

export type SearchOrder = 'desc' | 'asc'

export interface ProjectGroup {
  project: GlobalSearchSession['project']
  sessions: GlobalSearchSession[]
  hits: number
}

export interface GroupedResults {
  groups: ProjectGroup[]
  hits: number
  sessions: number
}

/**
 * Newest first: the sessions by their own last activity (a session with none last; equal times keep the
 * payload's order), gathered under their projects in that order — so a project ranks by its most recently
 * active matching session. Oldest first is that whole order reversed, both layers, rather than a second
 * comparator (the same rule as a project's own Sessions tab). Hits keep their question order either way.
 */
export function groupByProject(sessions: readonly GlobalSearchSession[], order: SearchOrder): GroupedResults {
  const rank = (at: number | null): number => at ?? -Infinity
  const byActivity = [...sessions].sort((x, y) => rank(y.at) - rank(x.at))
  const groups = new Map<string, ProjectGroup>()
  for (const s of byActivity) {
    let g = groups.get(s.project.path)
    if (!g) {
      g = { project: s.project, sessions: [], hits: 0 }
      groups.set(s.project.path, g)
    }
    g.sessions.push(s)
    g.hits += s.hits.length
  }
  let list = [...groups.values()]
  if (order === 'asc') list = list.reverse().map((g) => ({ ...g, sessions: [...g.sessions].reverse() }))
  return { groups: list, hits: list.reduce((n, g) => n + g.hits, 0), sessions: sessions.length }
}

/**
 * Which projects are folded to their heading (global-search::US-005): the state the header's control last set,
 * and the projects, by path, whose own heading has since set them the other way. Held as a rule rather than as
 * the folded paths because it also has to answer for a project that is not in the results yet.
 */
export interface ProjectFolds {
  all: boolean
  except: ReadonlySet<string>
}

export const NONE_FOLDED: ProjectFolds = { all: false, except: new Set() }

export function isFolded(f: ProjectFolds, path: string): boolean {
  return f.all !== f.except.has(path)
}

/** A project's heading: folds that project, or shows it again */
export function toggleFold(f: ProjectFolds, path: string): ProjectFolds {
  const except = new Set(f.except)
  if (!except.delete(path)) except.add(path)
  return { all: f.all, except }
}

/** Every project in the results is folded, so the header's control expands rather than collapses */
export function allFolded(f: ProjectFolds, groups: readonly ProjectGroup[]): boolean {
  return groups.every((g) => isFolded(f, g.project.path))
}

/** The header's control: folds every project, or, once all in the results are folded, shows every one */
export function toggleAll(f: ProjectFolds, groups: readonly ProjectGroup[]): ProjectFolds {
  return { all: !allFolded(f, groups), except: new Set() }
}

/** What the results area shows, in the order the prototype decides it */
export type ResultsArea = 'noSessions' | 'idle' | 'blank' | 'failed' | 'noHits' | 'hits'

export function resultsArea(s: {
  /** At least one session is searched */
  searchable: boolean
  /** The keyword as typed */
  keyword: string
  /** The question texts are still being read */
  reading: boolean
  /** The search for the keyword, once it has answered */
  data: { ok: true; result: GlobalSearchResult } | { ok: false } | undefined
}): ResultsArea {
  if (!s.searchable) return 'noSessions'
  if (s.keyword.trim() === '') return 'idle'
  // While the texts are being read, and until the search answers, the area shows nothing — no "searching" state
  if (s.reading || s.data === undefined) return 'blank'
  if (!s.data.ok) return 'failed'
  return s.data.result.sessions.length === 0 ? 'noHits' : 'hits'
}
