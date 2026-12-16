// Finding and running Claude Code's usage command (plan-usage::REQ-014/AC-03, AC-04, AC-05). An app opened from Finder has
// neither the PATH nor the proxy variables of the user's terminal, so the user's shell is asked for its environment, as VS
// Code asks it: interactive and login, since nvm and its like are set up in the interactive start-up files.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { basename, delimiter, isAbsolute, join } from 'node:path'

export const SHELL_TIMEOUT_MS = 10_000
export const RUN_TIMEOUT_MS = 60_000
export const USAGE_ARGS = ['-p', '/usage', '--output-format', 'json', '--safe-mode', '--no-session-persistence'] as const

/** What would have the command use another sign-in than the one whose plan the card shows, or record its reading in
 * another file than the one the card reads (plan-usage::REQ-014/AC-04) */
const TAKEN_OUT = [
  'CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY',
  'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_PROFILE'
]

export type Env = Record<string, string | undefined>

export interface ClaudeCommandOptions {
  /** Agentshed's own environment */
  env: Env
  home: string
  /** Where the command runs: a directory of Agentshed's, so no project's configuration applies */
  cwd: string
  log(line: string): void
  /** The folders looked in after PATH; the places the installers use unless a test names its own */
  folders?: readonly string[]
  /** Test seam: the command itself, with no shell asked */
  command?: string
  shellTimeoutMs?: number
  runTimeoutMs?: number
}

/** The lines `env` printed between two marks; a line that starts no variable continues the value before it */
export function parseEnvironment(output: string, mark: string): Env | null {
  const parts = output.split(mark)
  if (parts.length < 3) return null
  const env: Env = {}
  let last: string | null = null
  for (const line of parts[1].replace(/^\r?\n/, '').replace(/\r?\n$/, '').split('\n')) {
    const variable = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(line)
    if (variable) {
      last = variable[1]
      env[last] = variable[2]
    } else if (last !== null) env[last] += `\n${line}`
  }
  return last === null ? null : env
}

/** Runs a program in a process group of its own, so that stopping it at its time limit stops what it started too, and a
 * terminal Agentshed was started from does not. Resolves to its output and exit code, the code null when it was stopped */
function runToEnd(file: string, args: readonly string[], opts: { env: Env; cwd: string; timeoutMs: number; capture: boolean }): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { env: opts.env, cwd: opts.cwd, detached: true, stdio: ['ignore', opts.capture ? 'pipe' : 'ignore', 'ignore'] })
    const chunks: Buffer[] = []
    child.stdout?.on('data', (b: Buffer) => chunks.push(b))
    let settled = false
    const settle = (end: () => void): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      // What start-up files left running in the background can hold the pipe open past the shell's own exit
      child.stdout?.destroy()
      end()
    }
    const finish = (code: number | null): void => settle(() => resolve({ code, output: Buffer.concat(chunks).toString('utf8') }))
    const timer = setTimeout(() => {
      try { if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL') } catch { /* it ended meanwhile */ }
      finish(null)
    }, opts.timeoutMs)
    child.on('error', (e) => settle(() => reject(e)))
    child.on('close', finish)
    // A moment for output still in the pipe, when something else holds it open and 'close' does not come
    child.on('exit', (code) => setTimeout(() => finish(code), 200))
  })
}

async function executable(file: string): Promise<boolean> {
  try {
    await access(file, constants.X_OK)
    return (await stat(file)).isFile()
  } catch {
    return false
  }
}

export class ClaudeCommand {
  private environment: Promise<Env> | null = null
  private found: string | null = null

  constructor(private readonly opts: ClaudeCommandOptions) {}

  /** Runs the usage command to its end; 'missing' when there is none */
  async run(): Promise<'ran' | 'missing'> {
    const env = await (this.environment ??= this.ask())
    if (this.found === null || !await executable(this.found)) {
      if (this.found !== null) {
        // Gone since the last run, as after an upgrade to another folder: the next run asks and looks afresh
        this.found = null
        this.environment = null
        throw new Error('the claude command found earlier is gone')
      }
      this.found = await this.find(env)
      if (this.found === null) return 'missing'
    }
    const { code } = await runToEnd(this.found, USAGE_ARGS, { env, cwd: this.opts.cwd, timeoutMs: this.opts.runTimeoutMs ?? RUN_TIMEOUT_MS, capture: false })
    if (code !== 0) this.opts.log(`claude usage: the usage command ${code === null ? 'was stopped before it ended' : `exited with ${code}`}`)
    return 'ran'
  }

  /** The environment of the user's terminal, or Agentshed's own when the shell does not give it */
  private async ask(): Promise<Env> {
    const own = this.opts.env
    const env = (this.opts.command === undefined ? await this.askShell() : null) ?? own
    return Object.fromEntries(Object.entries(env).filter(([name]) => !TAKEN_OUT.includes(name)))
  }

  private async askShell(): Promise<Env | null> {
    const shell = this.opts.env['SHELL'] || '/bin/zsh'
    const mark = `agentshed-${randomUUID()}`
    // The commands every common shell reads alike. tcsh takes -l only alone, so it is asked interactively without it
    const flags = ['tcsh', 'csh'].includes(basename(shell)) ? ['-i', '-c'] : ['-i', '-l', '-c']
    try {
      const { code, output } = await runToEnd(shell, [...flags, `echo ${mark}; /usr/bin/env; echo ${mark}`], {
        // Keeps oh-my-zsh from asking to update and its tmux plugin from starting one (as the shell-env package sets them)
        env: { ...this.opts.env, DISABLE_AUTO_UPDATE: 'true', ZSH_TMUX_AUTOSTARTED: 'true', ZSH_TMUX_AUTOSTART: 'false' },
        cwd: this.opts.home, timeoutMs: this.opts.shellTimeoutMs ?? SHELL_TIMEOUT_MS, capture: true
      })
      const env = parseEnvironment(output, mark)
      if (env === null) this.opts.log(`claude usage: the shell gave no environment (${code === null ? 'it did not end in time' : `exit code ${code}`}), so Agentshed's own is used`)
      return env
    } catch (e) {
      this.opts.log(`claude usage: the shell could not be asked for its environment, so Agentshed's own is used: ${e instanceof Error ? e.message : String(e)}`)
      return null
    }
  }

  private async find(env: Env): Promise<string | null> {
    if (this.opts.command !== undefined) return this.opts.command
    const folders = this.opts.folders ?? [join(this.opts.home, '.local', 'bin'), join(this.opts.home, '.claude', 'local'), '/opt/homebrew/bin', '/usr/local/bin']
    for (const dir of [...(env['PATH'] ?? '').split(delimiter).filter((d) => isAbsolute(d)), ...folders]) {
      const file = join(dir, 'claude')
      if (await executable(file)) return file
    }
    return null
  }
}
