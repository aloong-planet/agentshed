// Operation timings (docs/specs/operation-timings.md): what the page tells the main process about an operation it saw end.
// A report has room for a name fixed here and for times, and for nothing else (operation-timings::CON-001).
import { CMD } from './ipc'

/** The operations that wait for content their page does not hold */
export type AskingOperation = 'search-project' | 'search-all' | 'open-turn' | 'open-project' | 'open-session'

/** What the page can see end. `figures` is a scan's figures drawn: the main process knows whether they are the run's first,
 * and so whether the line is `launch` or `refresh` (operation-timings::REQ-001) */
export type SeenOperation = AskingOperation | 'fold' | 'return' | 'figures'

/** The channel each of them asks on (operation-timings::REQ-002) */
export const ASKS_ON: Readonly<Record<AskingOperation, string>> = {
  'search-project': CMD.searchSessions,
  'search-all': CMD.globalSearch,
  'open-turn': CMD.getSessionTurn,
  'open-project': CMD.getProjectDetail,
  'open-session': CMD.getSessionPage
}

export const SEEN_OPERATIONS: ReadonlySet<unknown> = new Set<SeenOperation>([
  ...(Object.keys(ASKS_ON) as AskingOperation[]), 'fold', 'return', 'figures'
])

/** Every time is in milliseconds since 1970; one that did not come is left out */
export interface TimingReport {
  operation: SeenOperation
  /** When the operation began; the figures' own beginning is the main process's to say */
  start: number
  /** When its result was drawn */
  end: number
  /** When the window was last shown again after being hidden, minimised or covered */
  shown?: number
  /** When the page asked for the content */
  requested?: number
  /** When the answer, or the scan's figures, reached the page */
  received?: number
  /** When the window's first frame was drawn, and the figures an earlier run saved */
  firstFrame?: number
  savedShown?: number
}

/** A request as one side saw it: the page from asking to being answered, the main process from starting on it to having
 * the answer */
export interface RequestSeen {
  from: number
  to: number
}

/** Keeps a request beside the channel's latest ones: enough for those answered while an operation waits for its own */
export function rememberRequest(seen: RequestSeen[], request: RequestSeen): void {
  if (seen.push(request) > 8) seen.shift()
}

/** The last request that lies between two moments: one asked before an operation began, or answered after it ended, is not
 * the one it waited for (operation-timings::REQ-002) */
export function requestWithin(seen: readonly RequestSeen[], from: number, to: number): RequestSeen | undefined {
  return seen.filter((r) => r.from >= from && r.to <= to).at(-1)
}
