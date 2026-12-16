// Finding and running Claude Code's usage command (plan-usage::REQ-014/AC-03, AC-04, AC-05), with real processes: a shell
// and a `claude` written as scripts in a directory of the test's, so the real ones are never run. Gaps: the user's own
// shell and Claude Code itself, checked by hand.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ClaudeCommand, parseEnvironment, type ClaudeCommandOptions } from './command'

let dir: string
let log: string[]
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentshed-claude-command-')))
  log = []
})
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

function script(path: string, body: string, mode = 0o755): string {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, `#!/bin/sh\n${body}\n`)
  chmodSync(path, mode)
  return path
}
/** A shell that notes how it was asked, sets up what start-up files would, and runs the command it was given */
const shell = (setup: string): string => script(join(dir, 'shell'), `echo "$1 $2 $3" >> '${dir}/asked'\necho 'a greeting'\n${setup}\neval "$4"`)
/** A `claude` that notes where it is, its arguments, directory, input and environment */
const claude = (folder: string, body = ''): string =>
  script(join(dir, folder, 'claude'), `{ echo "${folder}"; echo "$@"; pwd; wc -c | tr -d ' '; } > '${dir}/ran'\n/usr/bin/env > '${dir}/env'\n${body}`)
const ran = (): string[] => readFileSync(join(dir, 'ran'), 'utf8').trimEnd().split('\n')
const envSeen = (): string => readFileSync(join(dir, 'env'), 'utf8')

const command = (opts: Partial<ClaudeCommandOptions> = {}): ClaudeCommand => new ClaudeCommand({
  env: { SHELL: join(dir, 'shell'), PATH: '/usr/bin:/bin' }, home: dir, cwd: dir, log: (line) => log.push(line), folders: [], ...opts
})

describe('the environment (plan-usage::REQ-014/AC-04)', () => {
  it('is the one the interactive login shell sets up, less what would change the sign-in or the record\'s place, and asked for once', async () => {
    claude('tool')
    shell(`export PATH='${dir}/tool:/usr/bin:/bin' HTTPS_PROXY=http://127.0.0.1:9 TWO_LINES='one
two' CLAUDE_CONFIG_DIR=x CLAUDE_CODE_USE_BEDROCK=x CLAUDE_CODE_USE_VERTEX=x CLAUDE_CODE_USE_FOUNDRY=x ANTHROPIC_AUTH_TOKEN=x ANTHROPIC_API_KEY=x CLAUDE_CODE_OAUTH_TOKEN=x ANTHROPIC_PROFILE=x`)
    const c = command()
    expect(await c.run()).toBe('ran')
    expect(await c.run()).toBe('ran')
    expect(readFileSync(join(dir, 'asked'), 'utf8')).toBe('-i -l -c\n')
    expect(envSeen()).toContain('HTTPS_PROXY=http://127.0.0.1:9\n')
    expect(envSeen()).toContain('TWO_LINES=one\ntwo\n')
    expect(envSeen()).not.toMatch(/CLAUDE_CONFIG_DIR|CLAUDE_CODE_USE|ANTHROPIC_|CLAUDE_CODE_OAUTH_TOKEN/)
    expect(log).toEqual([])
  })

  it.each([
    ['fails before it runs anything', 'exit 3', 'exit code 3'],
    ['does not end in time', 'sleep 30', 'did not end in time']
  ])('is Agentshed\'s own, less the same, when the shell %s', async (_what, body, reason) => {
    claude('tool')
    shell(body)
    const c = command({ env: { SHELL: join(dir, 'shell'), PATH: `${dir}/tool:/usr/bin:/bin`, OWN: 'yes', ANTHROPIC_API_KEY: 'x' }, shellTimeoutMs: 1000 })
    expect(await c.run()).toBe('ran')
    expect(envSeen()).toContain('OWN=yes\n')
    expect(envSeen()).not.toContain('ANTHROPIC_API_KEY')
    expect(log).toEqual([expect.stringContaining(reason)])
  })

  it('is Agentshed\'s own when there is no such shell', async () => {
    claude('tool')
    expect(await command({ env: { SHELL: join(dir, 'none'), PATH: `${dir}/tool:/usr/bin:/bin` } }).run()).toBe('ran')
    expect(log).toEqual([expect.stringContaining('ENOENT')])
  })

  it('does not wait for what start-up files leave running', async () => {
    claude('tool')
    shell(`sleep 30 &\nexport PATH='${dir}/tool:/usr/bin:/bin'`)
    const started = Date.now()
    expect(await command().run()).toBe('ran')
    expect(Date.now() - started).toBeLessThan(8000)
  })

  it('has no answer without both marks or with nothing between them', () => {
    expect(parseEnvironment('A=1\n', 'm')).toBeNull()
    expect(parseEnvironment('m\nA=1\n', 'm')).toBeNull()
    expect(parseEnvironment('m\nm\n', 'm')).toBeNull()
  })
})

describe('which claude (plan-usage::REQ-014/AC-05)', () => {
  it('is the first executable file on PATH, before the installers\' folders', async () => {
    script(join(dir, 'plain', 'claude'), 'exit 0', 0o644)
    mkdirSync(join(dir, 'folder', 'claude'), { recursive: true })
    claude('first')
    claude('second')
    claude('installer')
    shell(`export PATH='${dir}/plain:${dir}/folder:${dir}/first:${dir}/second:/usr/bin:/bin'`)
    await command({ folders: [join(dir, 'installer')] }).run()
    expect(ran()[0]).toBe('first')
  })

  it('is the installers\' when PATH has none, and missing when they have none either', async () => {
    shell('')
    expect(await command({ folders: [join(dir, 'installer')] }).run()).toBe('missing')
    claude('installer')
    expect(await command({ folders: [join(dir, 'none'), join(dir, 'installer')] }).run()).toBe('ran')
    expect(ran()[0]).toBe('installer')
  })

  it('looks under the home by default', async () => {
    claude('.local/bin')
    shell('')
    expect(await command({ folders: undefined }).run()).toBe('ran')
    expect(ran()[0]).toBe('.local/bin')
  })

  it('is asked for and looked for again after the one found is gone', async () => {
    claude('old')
    shell(`export PATH='${dir}/old:${dir}/new:/usr/bin:/bin'`)
    const c = command()
    await c.run()
    rmSync(join(dir, 'old'), { recursive: true })
    claude('new')
    await expect(c.run()).rejects.toThrow('is gone')
    expect(await c.run()).toBe('ran')
    expect(ran()[0]).toBe('new')
    expect(readFileSync(join(dir, 'asked'), 'utf8')).toBe('-i -l -c\n-i -l -c\n')
  })
})

describe('the run (plan-usage::REQ-014/AC-03)', () => {
  it('is the usage command in its lean form, in the given directory, with nothing on its input', async () => {
    mkdirSync(join(dir, 'own'))
    const c = command({ command: claude('tool'), cwd: join(dir, 'own') })
    expect(await c.run()).toBe('ran')
    expect(ran()).toEqual(['tool', '-p /usage --output-format json --safe-mode --no-session-persistence', join(dir, 'own'), '0'])
    expect(existsSync(join(dir, 'asked'))).toBe(false)
  })

  it('logs an exit code other than 0', async () => {
    await command({ command: claude('tool', 'exit 1') }).run()
    expect(log).toEqual(['claude usage: the usage command exited with 1'])
  })

  it('is stopped with what it started once its time is up', async () => {
    const c = command({ command: claude('tool', `(sleep 2; touch '${dir}/late') &\nsleep 30`), runTimeoutMs: 1000 })
    expect(await c.run()).toBe('ran')
    expect(log).toEqual(['claude usage: the usage command was stopped before it ended'])
    await new Promise((resolve) => setTimeout(resolve, 1800))
    expect(existsSync(join(dir, 'late'))).toBe(false)
  })
})
