// Opening a project's directory in Finder (project-detail::REQ-006, project-detail::CON-002).
//
// The system's open call runs what it is given: a file opens in its own program, and macOS takes some directories for
// programs or documents too, by their names alone (an ordinary directory named `x.app` is an application to it, one
// named `x.xcodeproj` is Xcode's). So the path is followed to the directory it really leads to, and that is opened only
// when the system would open it with what it opens an ordinary directory with: the home directory's opener, whichever
// file manager that is. Anything else, an opener that cannot be told included, is only shown, which runs nothing.
import { realpath, stat } from 'node:fs/promises'
import { ERR } from '@shared/errors'

/** What the decision asks of the system; the handler passes the real ones, tests their own */
export interface DirProbes {
  /** The directory a path really leads to, or null when it leads to none */
  directory: (path: string) => Promise<string | null>
  /** The program the system opens a path with, or null when it cannot tell */
  opener: (path: string) => Promise<string | null>
}

export type ProjectDirOpening =
  | { ok: true; how: 'open' | 'show'; dir: string }
  | { ok: false; code: typeof ERR.projectDirUnreadable }

/** How Finder is asked for a listed project's directory. Whether it is listed is the guard's (ipc-guards.ts openProjectDirArg) */
export async function projectDirOpening(path: string, home: string, probe: DirProbes): Promise<ProjectDirOpening> {
  const dir = await probe.directory(path)
  if (dir === null) return { ok: false, code: ERR.projectDirUnreadable }
  const [opener, ordinary] = await Promise.all([probe.opener(dir), probe.opener(home)])
  return { ok: true, how: opener !== null && opener === ordinary ? 'open' : 'show', dir }
}

/** The directory a path really leads to, links followed; null for a file, and for a path that cannot be looked at */
export async function realDirectory(path: string): Promise<string | null> {
  try {
    const real = await realpath(path)
    return (await stat(real)).isDirectory() ? real : null
  } catch {
    return null
  }
}
