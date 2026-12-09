// Reading Claude Code-side data: the registry (the projects key in ~/.claude.json).
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { ERR, type AppError } from '@shared/errors'
import type { PlanUsage } from '@shared/domain'
import { isAbsent } from './read-utils'
import { claudePlanUsage } from './claude-plan-usage'

/** A transcript below Claude Code's projects tree, as the engine module's session walk lists it
 * (engine/src/sides/claude/walk.rs) */
export interface ClaudeTranscript {
  file: string
  /** The name of the project directory it is below: the project's path as Claude Code encodes it */
  dir: string
  /** Whether it is below a directory inside the project directory (a subagent's or another nested transcript) rather
   * than directly in it (a session) */
  nested: boolean
}

export interface RegistryResult {
  detected: boolean
  paths: string[]
  /** Probe failure: a code plus parameters, containing no natural language (ticket 07) */
  error?: AppError
}

/** Claude Code's registry, with the plan usage read from the same file (plan-usage::REQ-001/AC-01) */
export interface ClaudeRegistryResult extends RegistryResult {
  planUsage?: PlanUsage
  /** What of the plan usage could not be read, for the app's log; each names no value from the file */
  planUsageProblems: string[]
}

export function readClaudeRegistry(configFile: string): ClaudeRegistryResult {
  // Only a file that is really not there: one it may not look at is unreadable (agents-overview A3)
  if (isAbsent(configFile)) return { detected: false, paths: [], planUsageProblems: [] }
  let text: string
  try {
    text = readFileSync(configFile, 'utf8')
  } catch {
    return { detected: true, paths: [], error: { code: ERR.registryUnreadable, params: { path: configFile } }, planUsageProblems: [] }
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { detected: true, paths: [], error: { code: ERR.registryParseFailed, params: { path: configFile } }, planUsageProblems: [] }
  }
  // Read from a file that parses, whatever its projects (plan-usage, Failure modes)
  const plan = claudePlanUsage(raw)
  const usage = { ...(plan.usage === undefined ? {} : { planUsage: plan.usage }), planUsageProblems: plan.problems }
  const projects =
    typeof raw === 'object' && raw !== null
      ? (raw as Record<string, unknown>)['projects']
      : undefined
  if (typeof projects !== 'object' || projects === null) {
    return { detected: true, paths: [], error: { code: ERR.registryProjectsInvalid, params: {} }, ...usage }
  }
  return { detected: true, paths: Object.keys(projects), ...usage }
}

/**
 * The forward encoding from a project path to Claude's session directory name (never decoded back, which
 * would be lossy).
 * The measured rule: every non-alphanumeric character becomes '-' (including / . _).
 */
export function encodeClaudeProjectDir(projectPath: string): string {
  return projectPath.replace(/[^A-Za-z0-9]/g, '-')
}

export interface Activity {
  sessionCount: number
  /** epoch ms; null with no sessions */
  lastSessionAt: number | null
}

/** A project's Claude session activity: the count of *.jsonl under the encoded directory + the largest
 * mtime. Contents are not parsed. A directory that is not there, or is there but cannot be listed, lists nothing: only
 * this project's activity is empty, never the scan (token-stats, Failure modes and boundaries: the token store). */
export function readClaudeActivity(claudeHome: string, projectPath: string): Activity {
  const dir = join(claudeHome, 'projects', encodeClaudeProjectDir(projectPath))
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return { sessionCount: 0, lastSessionAt: null }
  }
  let count = 0
  let last: number | null = null
  for (const name of names) {
    if (!name.endsWith('.jsonl')) continue
    try {
      const m = statSync(join(dir, name)).mtimeMs
      count++
      if (last === null || m > last) last = m
    } catch {
      // The file was deleted between scans: skip it
    }
  }
  return { sessionCount: count, lastSessionAt: last }
}
