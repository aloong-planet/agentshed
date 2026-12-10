// The write-back of Codex's sign-in (plan-usage::REQ-012/AC-04, Failure modes "The write-back fails"), through the
// engine module the tests build (engine/src/sides/codex/sign_in.rs). Codex's lock is a flock on auth.lock (std's
// File::lock, `openai/codex` at `e03a0405`, `login/src/auth/storage.rs:195-212`): another process holds it here with
// perl's flock, the same call.
import { spawn, type ChildProcess } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadEngineModule } from '../engine-module'
import { TEST_ENGINE } from '../testing/engine'
import { signInFile, writeBack } from './write-back'

const engine = loadEngineModule(TEST_ENGINE)
const dirs: string[] = []
const holders: ChildProcess[] = []
afterEach(() => {
  for (const h of holders.splice(0)) h.kill()
  for (const d of dirs.splice(0)) { chmodSync(d, 0o700); rmSync(d, { recursive: true, force: true }) }
})
function home(auth?: string): string {
  const d = mkdtempSync(join(tmpdir(), 'agentshed-codex-home-'))
  dirs.push(d)
  if (auth !== undefined) writeFileSync(join(d, 'auth.json'), auth, { mode: 0o600 })
  return d
}
const auth = (access: string, refresh: string): string =>
  JSON.stringify({ OPENAI_API_KEY: null, tokens: { id_token: 'id-1', access_token: access, refresh_token: refresh, account_id: 'acct-1' }, last_refresh: '2026-12-01T08:00:00Z' }, null, 2)
const NOW = Date.UTC(2026, 11, 10, 8, 0)
const FROM = { access: 'access-1', refresh: 'refresh-1' }
const RENEWED = { idToken: 'id-2', accessToken: 'access-2', refreshToken: 'refresh-2' }

/** Another process holding Codex's lock until `releaseAfterMs`; resolves once it holds it */
function holdLock(dir: string, releaseAfterMs: number): Promise<{ released: Promise<number> }> {
  const perl = spawn('perl', ['-e', 'use Fcntl ":flock"; open(my $f, ">>", $ARGV[0]) or die; flock($f, LOCK_EX) or die; $| = 1; print "held\\n"; select(undef, undef, undef, $ARGV[1] / 1000); print "released\\n"', join(dir, 'auth.lock'), String(releaseAfterMs)])
  holders.push(perl)
  return new Promise((resolve, reject) => {
    let released: (at: number) => void
    const done = new Promise<number>((r) => { released = r })
    perl.stdout.setEncoding('utf8').on('data', (out: string) => {
      if (out.includes('held')) resolve({ released: done })
      if (out.includes('released')) released(Date.now())
    })
    perl.on('error', reject)
  })
}

describe('the engine\'s replacement under Codex\'s lock', () => {
  it('a file still holding the text read is replaced by a file readable by its owner alone, the lock file created, nothing else left', async () => {
    const before = auth('access-1', 'refresh-1')
    const d = home(before)
    await expect(engine.replaceCodexSignIn(d, Buffer.from(before), Buffer.from('the new text'))).resolves.toBe(true)
    expect(readFileSync(join(d, 'auth.json'), 'utf8')).toBe('the new text')
    expect(statSync(join(d, 'auth.json')).mode & 0o777).toBe(0o600)
    expect(readdirSync(d).sort()).toEqual(['auth.json', 'auth.lock'])
  })

  it('a file holding anything else is left as it is', async () => {
    const d = home(auth('access-9', 'refresh-9'))
    await expect(engine.replaceCodexSignIn(d, Buffer.from(auth('access-1', 'refresh-1')), Buffer.from('the new text'))).resolves.toBe(false)
    expect(readFileSync(join(d, 'auth.json'), 'utf8')).toBe(auth('access-9', 'refresh-9'))
  })

  it('a file that is gone is not made', async () => {
    const d = home()
    await expect(engine.replaceCodexSignIn(d, Buffer.from('x'), Buffer.from('the new text'))).resolves.toBe(false)
    expect(existsSync(join(d, 'auth.json'))).toBe(false)
  })

  it('waits while another process holds the lock, and writes once it is released', async () => {
    const before = auth('access-1', 'refresh-1')
    const d = home(before)
    const lock = await holdLock(d, 600)
    const written = engine.replaceCodexSignIn(d, Buffer.from(before), Buffer.from('the new text')).then((ok) => ({ ok, at: Date.now() }))
    const [result, releasedAt] = await Promise.all([written, lock.released])
    expect(result.ok).toBe(true)
    expect(result.at).toBeGreaterThanOrEqual(releasedAt)
    expect(readFileSync(join(d, 'auth.json'), 'utf8')).toBe('the new text')
  })

  it('a write that fails rejects and leaves the file as it was, with no file of its own left', async () => {
    const before = auth('access-1', 'refresh-1')
    const d = home(before)
    writeFileSync(join(d, 'auth.lock'), '')
    chmodSync(d, 0o500)
    await expect(engine.replaceCodexSignIn(d, Buffer.from(before), Buffer.from('the new text'))).rejects.toThrow(/writing back Codex's sign-in/)
    expect(readFileSync(join(d, 'auth.json'), 'utf8')).toBe(before)
    expect(readdirSync(d).sort()).toEqual(['auth.json', 'auth.lock'])
  })
})

describe('writing back a refresh\'s tokens (plan-usage::REQ-012/AC-04)', () => {
  it('auth.json still holding the tokens the refresh started from gets the renewed ones', async () => {
    const d = home(auth('access-1', 'refresh-1'))
    await expect(writeBack(signInFile(engine, d), FROM, RENEWED, NOW)).resolves.toBe('written')
    const doc = JSON.parse(readFileSync(join(d, 'auth.json'), 'utf8')) as { tokens: unknown; last_refresh: unknown }
    expect(doc.tokens).toEqual({ id_token: 'id-2', access_token: 'access-2', refresh_token: 'refresh-2', account_id: 'acct-1' })
    expect(doc.last_refresh).toBe('2026-12-10T08:00:00.000Z')
  })

  it.each([
    ['Codex refreshed meanwhile', auth('access-9', 'refresh-9')],
    ['Codex signed in to another account meanwhile', auth('access-1', 'refresh-other')]
  ])('when %s, nothing is written', async (_when, current) => {
    const d = home(current)
    await expect(writeBack(signInFile(engine, d), FROM, RENEWED, NOW)).resolves.toBe('moved')
    expect(readFileSync(join(d, 'auth.json'), 'utf8')).toBe(current)
  })

  it('when Codex signed out meanwhile, nothing is written', async () => {
    const d = home()
    await expect(writeBack(signInFile(engine, d), FROM, RENEWED, NOW)).resolves.toBe('moved')
    expect(existsSync(join(d, 'auth.json'))).toBe(false)
  })

  it('a file Codex rewrote with the same tokens between the read and the lock is read again and written', async () => {
    const d = home(auth('access-1', 'refresh-1'))
    const real = signInFile(engine, d)
    let reads = 0
    const racing = {
      read: async () => {
        const text = await real.read()
        // After the first read, Codex rewrites the file: the same tokens, another last_refresh
        if (reads++ === 0) writeFileSync(join(d, 'auth.json'), auth('access-1', 'refresh-1').replace('2026-12-01', '2026-12-02'))
        return text
      },
      replace: (expected: string, next: string) => real.replace(expected, next)
    }
    await expect(writeBack(racing, FROM, RENEWED, NOW)).resolves.toBe('written')
    expect(reads).toBe(2)
    expect((JSON.parse(readFileSync(join(d, 'auth.json'), 'utf8')) as { tokens: { access_token: string } }).tokens.access_token).toBe('access-2')
  })

  it('a failed write rejects, so that the write-back is tried again later', async () => {
    const d = home(auth('access-1', 'refresh-1'))
    chmodSync(d, 0o500)
    await expect(writeBack(signInFile(engine, d), FROM, RENEWED, NOW)).rejects.toThrow()
  })
})
