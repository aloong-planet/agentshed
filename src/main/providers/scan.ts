// The scan engine entry point (seam 1): given the data roots → the overview snapshot.
// Ticket 02: the registry union (badges / staleness / path normalisation). Session activity, skills and
// the rest land in this layer incrementally in later tickets.
import { basename } from 'node:path'
import type { AgentSide, ProjectEntry, Snapshot } from '@shared/domain'
import { emptySnapshot } from '@shared/domain'
import { mergeKey, normalizePath } from '@shared/path-key'
import { threadEngineModule } from '../engine-module'
import type { ScanRoots } from './types'
import { readClaudeRegistry, readClaudeActivity, type ClaudeTranscript } from './claude'
import { readCodexRegistry, type CodexSessionMeta } from './codex'
import { readGrokRegistry, type GrokSessionMeta } from './grok'
import { readAntigravityRegistry, type AntigravitySessionMeta } from './antigravity'
import { readGlobalLayer } from './global'
import { readMemorySummary } from './memory'
import { isAbsent } from './read-utils'

export interface ScanDeps {
  /** An injected clock, controllable in tests */
  now: () => number
  /** The scan's one session walk, shared with TokenEngine.build; walked here, by the engine module this thread loaded,
   * when absent */
  sessions?: SessionWalk
}

/**
 * Every side's session list, as the engine module walks them (EngineModule.walkSessions). Walking them reads
 * every Codex rollout's first line, every Grok session's summary and every Antigravity conversation's trajectory
 * metadata, so a scan walks once and hands the result to both scan() and TokenEngine.build (#160) — which also gives the
 * two one shared set of sessions instead of two walks a moment apart. Claude Code's list, which reads no file, only the
 * token build takes.
 */
export interface SessionWalk {
  claude: ClaudeTranscript[]
  codex: CodexSessionMeta[]
  grok: GrokSessionMeta[]
  antigravity: AntigravitySessionMeta[]
  /**
   * The sessions the walk kept below a directory that is there but that it could not list, each side's in scan order:
   * the files the token store holds there, looked at as a listed file is — a Claude Code transcript, a Codex rollout's
   * and a Grok stream's session as the side's list has it, an Antigravity conversation by its path alone, which the token
   * build looks at itself (token-stats, Failure modes and boundaries: the token store). Not in the lists above, which
   * keep only what the walk listed, and of which the projects list reads Codex's, Grok's and Antigravity's.
   */
  held: { claude: ClaudeTranscript[]; codex: CodexSessionMeta[]; grok: GrokSessionMeta[]; antigravity: string[] }
}

// Every reader below is synchronous; the Promise is the seam's shape, which both callers await.
export function scan(roots: ScanRoots, deps: ScanDeps): Promise<Snapshot> {
  const snap = emptySnapshot(deps.now())

  const claude = readClaudeRegistry(roots.claudeConfigFile)
  const codex = readCodexRegistry(roots.codexHome)
  const grok = readGrokRegistry(roots.grokHome)
  const antigravity = readAntigravityRegistry(roots.antigravityHome)
  snap.sides.claude.detected = claude.detected
  if (claude.error) snap.sides.claude.error = claude.error
  if (claude.planUsage) snap.sides.claude.planUsage = claude.planUsage
  // A problem names the place, never the file's content, which holds the account's e-mail (plan-usage, Failure modes)
  for (const problem of claude.planUsageProblems) console.warn(`[plan-usage] Claude Code: ${problem}`)
  snap.sides.codex.detected = codex.detected
  if (codex.error) snap.sides.codex.error = codex.error
  snap.sides.grok.detected = grok.detected
  if (grok.error) snap.sides.grok.error = grok.error
  snap.sides.antigravity.detected = antigravity.detected
  if (antigravity.error) snap.sides.antigravity.error = antigravity.error

  const byKey = new Map<string, ProjectEntry>()
  const add = (rawPath: string, side: AgentSide): void => {
    const path = normalizePath(rawPath)
    const key = mergeKey(path)
    const existing = byKey.get(key)
    if (existing) {
      if (!existing.sides.includes(side)) existing.sides.push(side)
      return
    }
    byKey.set(key, {
      path,
      name: basename(path),
      sides: [side],
      // Stale says the directory is gone, so one that cannot be reached is not (projects-list A6)
      stale: isAbsent(path),
      lastSessionAt: null,
      sessionCount: 0
    })
  }
  for (const p of claude.paths) add(p, 'claude')
  for (const p of codex.paths) add(p, 'codex')
  for (const p of grok.paths) add(p, 'grok')
  for (const p of antigravity.paths) add(p, 'antigravity')

  // Activity: Claude uses a readdir of the encoded directory; Codex attributes by the rollout's
  // first-line cwd; Grok by the session store's percent-encoded directory name; Antigravity by the
  // first folder a conversation's own metadata lists (subagents excluded on every side). B9: sessions
  // count from every side that has them, including one that did not register the directory — the
  // enrichment loop below touches registered entries only, which is also what keeps A7 true
  // (sessions alone never create an entry or raise the side count).
  const walked = deps.sessions ?? threadEngineModule().walkSessions(roots)
  const codexSessions = walked.codex
  const byKeyAgg = (sessions: Array<{ cwd: string; subagent: boolean; mtimeMs: number }>): Map<string, { count: number; last: number | null }> => {
    const m = new Map<string, { count: number; last: number | null }>()
    for (const s of sessions) {
      if (s.subagent) continue
      const key = mergeKey(s.cwd)
      const agg = m.get(key) ?? { count: 0, last: null }
      agg.count++
      if (agg.last === null || s.mtimeMs > agg.last) agg.last = s.mtimeMs
      m.set(key, agg)
    }
    return m
  }
  const codexByKey = byKeyAgg(codexSessions)
  const grokByKey = byKeyAgg(walked.grok)
  // A conversation that could not be read, or lists no local folder, is credited to nothing
  const agByKey = byKeyAgg(
    walked.antigravity.flatMap((s) => (s.cwd === null ? [] : [{ cwd: s.cwd, subagent: s.subagent, mtimeMs: s.mtimeMs }]))
  )
  for (const [key, entry] of byKey) {
    const cl = readClaudeActivity(roots.claudeHome, entry.path)
    const cx = codexByKey.get(key)
    const gk = grokByKey.get(key)
    const ag = agByKey.get(key)
    entry.sessionCount = cl.sessionCount + (cx?.count ?? 0) + (gk?.count ?? 0) + (ag?.count ?? 0)
    const candidates = [cl.lastSessionAt, cx?.last ?? null, gk?.last ?? null, ag?.last ?? null].filter(
      (v): v is number => v !== null
    )
    entry.lastSessionAt = candidates.length ? Math.max(...candidates) : null
  }

  snap.projects = [...byKey.values()]
  snap.global = readGlobalLayer(roots)
  // The memory summary depends on the project registry (C5), so it is filled in separately after projects
  snap.global.memory = readMemorySummary(roots, snap.projects)
  return Promise.resolve(snap)
}
