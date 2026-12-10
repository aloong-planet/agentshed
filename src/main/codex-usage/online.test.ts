// The controller of the Codex usage read (plan-usage::REQ-011, REQ-012, REQ-013/AC-03, Failure modes), over an
// in-memory Codex directory, a stand-in for the network and a clock of the test's. The system's proxy settings are
// Electron's net.fetch, which this seam stands in for: not covered here (a gap; the e2e cases run through it). The time
// limits are run out through the injected signal; the app's own, AbortSignal.timeout, is not run out by any test (a gap:
// it takes the limit's full 20 s or 45 s).
import { describe, expect, it, vi } from 'vitest'
import type { PlanUsage } from '@shared/domain'
import { CodexOnline, type CodexOnlineDeps } from './online'
import type { SignInFile } from './write-back'

const HOME = '/codex-home'
const T0 = Date.UTC(2026, 11, 10, 8, 0)
const jwt = (exp: number): string => `h.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.s`
/** An access token good for ten more days, and one expiring in a minute */
const FRESH = jwt(T0 / 1000 + 240 * 3600)
const EXPIRING = jwt(T0 / 1000 + 60)

const authJson = (access: string, refresh: string | null = 'refresh-1'): string =>
  JSON.stringify({ OPENAI_API_KEY: null, tokens: { id_token: 'id-1', access_token: access, ...(refresh === null ? {} : { refresh_token: refresh }), account_id: 'acct-1' }, last_refresh: '2026-12-01T08:00:00Z' }, null, 2)
const usageReply = { email: 'someone@example.com', user_id: 'user-x', plan_type: 'plus', rate_limit: { primary_window: { used_percent: 25, limit_window_seconds: 18000, reset_at: 1796906586 }, secondary_window: null } }

interface Call { url: string; method: string; headers: Record<string, string>; body?: unknown }
type Answer = { status: number; body: unknown } | Error

function setup(opts: { auth?: string | null; config?: string | null; enabled?: boolean; usage?: Answer[]; token?: Answer[]; failWrites?: number; unreadable?: boolean } = {}) {
  const files = new Map<string, string>()
  if (opts.auth !== null) files.set('auth.json', opts.auth ?? authJson(FRESH))
  if (opts.config !== undefined && opts.config !== null) files.set('config.toml', opts.config)
  const calls: Call[] = []
  const reads: string[] = []
  const log: string[] = []
  const readings: PlanUsage[] = []
  const refused: boolean[] = []
  const usage = [...(opts.usage ?? [{ status: 200, body: usageReply }])]
  const token = [...(opts.token ?? [{ status: 200, body: { id_token: 'id-2', access_token: FRESH.replace('.s', '.s2'), refresh_token: 'refresh-2' } }])]
  let failWrites = opts.failWrites ?? 0
  let now = T0
  let enabled = opts.enabled ?? true
  let around: ((url: string, next: () => Promise<Response>, init: RequestInit) => Promise<Response>) | null = null
  /** Each request's time limit and the stand-in for its timer, which the test runs out */
  const timeouts: { ms: number; run: () => void }[] = []
  const answer = (a: Answer | undefined): Response => {
    if (a === undefined) throw new Error('no answer left')
    if (a instanceof Error) throw a
    return new Response(typeof a.body === 'string' ? a.body : JSON.stringify(a.body), { status: a.status })
  }
  const signInFile: SignInFile = {
    read: () => Promise.resolve(files.get('auth.json') ?? null),
    replace: (expected, next) => {
      if (failWrites > 0) { failWrites--; return Promise.reject(new Error('the lock could not be taken')) }
      if (files.get('auth.json') !== expected) return Promise.resolve(false)
      files.set('auth.json', next)
      return Promise.resolve(true)
    }
  }
  const deps: CodexOnlineDeps = {
    enabled: () => enabled,
    home: HOME,
    readText: (file) => {
      reads.push(file)
      if (opts.unreadable) return Promise.reject(new Error('EACCES: permission denied'))
      return Promise.resolve(files.get(file.slice(HOME.length + 1)) ?? null)
    },
    signInFile,
    fetch: (url, init) => {
      const headers = Object.fromEntries(new Headers(init.headers).entries())
      calls.push({ url, method: init.method ?? 'GET', headers, ...(init.body === undefined ? {} : { body: JSON.parse(init.body as string) as unknown }) })
      const next = (): Promise<Response> => Promise.resolve().then(() => answer(url.includes('oauth') ? token.shift() : usage.shift()))
      return around === null ? next() : around(url, next, init)
    },
    now: () => now,
    log: (line) => log.push(line),
    userAgent: 'Agentshed/9.9.9',
    onReading: (u) => readings.push(u),
    onRefused: (r) => refused.push(r),
    abortAfter: (ms) => {
      const c = new AbortController()
      timeouts.push({ ms, run: () => { c.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError')) } })
      return c.signal
    }
  }
  const online = new CodexOnline(deps)
  return {
    online, files, calls, reads, log, readings, refused, timeouts,
    advance: (ms: number) => { now += ms },
    setEnabled: (on: boolean) => { enabled = on },
    /** Wraps each answer from the network, as the network would delay or the world would change around it */
    around: (fn: typeof around) => { around = fn },
    async read(): Promise<void> { online.start(); await online.idle() }
  }
}

const auth = (s: ReturnType<typeof setup>): { access_token: string; refresh_token: string } =>
  (JSON.parse(s.files.get('auth.json') ?? 'null') as { tokens: { access_token: string; refresh_token: string } }).tokens

describe('the read (plan-usage::REQ-011)', () => {
  it('reads with the sign-in\'s tokens and Agentshed\'s own headers, and passes on the provider\'s reading as soon as it arrives', async () => {
    const s = setup()
    await s.read()
    expect(s.calls).toEqual([{ url: 'https://chatgpt.com/backend-api/wham/usage', method: 'GET', headers: { authorization: `Bearer ${FRESH}`, 'chatgpt-account-id': 'acct-1', accept: 'application/json', 'user-agent': 'Agentshed/9.9.9' } }])
    expect(s.readings).toEqual([{ plan: 'Plus', recordedAt: T0, windows: [{ kind: 'minutes', minutes: 300, usedPercent: 25, resetsAt: 1796906586000 }], source: 'provider' }])
  })

  it('a second scan within a minute starts no read; one a minute after the last started does', async () => {
    const s = setup({ usage: [{ status: 200, body: usageReply }, { status: 200, body: usageReply }] })
    await s.read()
    s.advance(59_999)
    await s.read()
    expect(s.calls).toHaveLength(1)
    s.advance(1)
    await s.read()
    expect(s.calls).toHaveLength(2)
  })

  it('a scan while a read is under way starts none', async () => {
    const s = setup({ usage: [{ status: 200, body: usageReply }, { status: 200, body: usageReply }] })
    s.online.start()
    s.advance(120_000)
    s.online.start()
    await s.online.idle()
    expect(s.calls).toHaveLength(1)
  })

  it.each([
    ['no auth.json', { auth: null }],
    ['the keychain store', { config: 'cli_auth_credentials_store = "keyring"\n' }],
    ['an API key alone', { auth: '{"OPENAI_API_KEY":"sk-x"}' }]
  ])('with %s, Codex is not signed in and no request is made', async (_what, opts) => {
    const s = setup(opts)
    await s.read()
    expect(s.calls).toEqual([])
    expect(s.readings).toEqual([])
  })

  it.each([
    ['a file that cannot be read', { unreadable: true }, 'codex usage: Codex\'s sign-in could not be read: EACCES: permission denied'],
    ['an auth.json that does not parse', { auth: '{"tokens":' }, 'codex usage: Codex\'s auth.json does not parse']
  ])('%s: no request, a line in the log, nothing written', async (_what, opts, line) => {
    const s = setup(opts)
    const before = s.files.get('auth.json')
    await s.read()
    expect(s.calls).toEqual([])
    expect(s.log).toEqual([line])
    expect(s.files.get('auth.json')).toBe(before)
  })

  it.each([
    ['offline', new TypeError('fetch failed'), 'codex usage: OpenAI could not be reached: fetch failed'],
    ['a 429', { status: 429, body: '' }, 'codex usage: OpenAI answered 429'],
    ['a 503', { status: 503, body: 'down' }, 'codex usage: OpenAI answered 503'],
    ['a reply that is not JSON', { status: 200, body: '<html>' }, 'codex usage: the usage reply is not JSON']
  ])('%s: nothing new shown, the status in the log, and the next scan a minute later tries again', async (_what, first, line) => {
    const s = setup({ usage: [first, { status: 200, body: usageReply }] })
    await s.read()
    expect(s.readings).toEqual([])
    expect(s.log).toEqual([line])
    s.advance(60_000)
    await s.read()
    expect(s.readings).toHaveLength(1)
  })

  it('no token, e-mail or reply content reaches the log, whatever fails', async () => {
    const s = setup({
      auth: authJson(EXPIRING),
      token: [{ status: 500, body: { error: 'x', refresh_token: 'leaked-refresh' } }],
      usage: [{ status: 200, body: { ...usageReply, rate_limit: { primary_window: 'odd', secondary_window: null } } }]
    })
    await s.read()
    expect(s.log.length).toBeGreaterThan(0)
    expect(s.log.join('\n')).not.toMatch(/refresh-1|leaked-refresh|someone@example|user-x|acct-1|h\.ey/)
  })
})

describe('keeping the sign-in current (plan-usage::REQ-012)', () => {
  it('an access token expiring within five minutes is refreshed first, the tokens written back, and the read made with the new one', async () => {
    const s = setup({ auth: authJson(EXPIRING) })
    await s.read()
    expect(s.calls.map((c) => [c.method, c.url])).toEqual([['POST', 'https://auth.openai.com/oauth/token'], ['GET', 'https://chatgpt.com/backend-api/wham/usage']])
    expect(s.calls[0]?.body).toEqual({ grant_type: 'refresh_token', client_id: 'app_EMoamEEZ73f0CkXaXp7hrann', refresh_token: 'refresh-1', refresh_reason: 'proactive_expiry' })
    expect(s.calls[0]?.headers['content-type']).toBe('application/json')
    expect(auth(s)).toMatchObject({ access_token: FRESH.replace('.s', '.s2'), refresh_token: 'refresh-2' })
    expect(s.calls[1]?.headers['authorization']).toBe(`Bearer ${FRESH.replace('.s', '.s2')}`)
    expect(s.readings).toHaveLength(1)
  })

  it('a 401 is followed by one refresh for recovery and one more read with the new token', async () => {
    const s = setup({ usage: [{ status: 401, body: '' }, { status: 200, body: usageReply }] })
    await s.read()
    expect(s.calls.map((c) => c.method)).toEqual(['GET', 'POST', 'GET'])
    expect(s.calls[1]?.body).toMatchObject({ refresh_reason: 'unauthorized_recovery' })
    expect(s.calls[2]?.headers['authorization']).toBe(`Bearer ${FRESH.replace('.s', '.s2')}`)
    expect(s.readings).toHaveLength(1)
  })

  it('a 401 after the refresh before the read recovers from the renewed tokens, not the rotated ones, and writes its own back', async () => {
    const A2 = FRESH.replace('.s', '.s2'), A3 = FRESH.replace('.s', '.s3')
    const s = setup({
      auth: authJson(EXPIRING),
      token: [{ status: 200, body: { access_token: A2, refresh_token: 'refresh-2' } }, { status: 200, body: { access_token: A3, refresh_token: 'refresh-3' } }],
      usage: [{ status: 401, body: '' }, { status: 200, body: usageReply }]
    })
    await s.read()
    expect(s.calls.map((c) => [c.method, (c.body as { refresh_token?: string } | undefined)?.refresh_token])).toEqual([['POST', 'refresh-1'], ['GET', undefined], ['POST', 'refresh-2'], ['GET', undefined]])
    expect(s.calls[3]?.headers['authorization']).toBe(`Bearer ${A3}`)
    expect(auth(s)).toMatchObject({ access_token: A3, refresh_token: 'refresh-3' })
    expect(s.log).toEqual([])
    expect(s.readings).toHaveLength(1)
  })

  it('a second 401 after the refresh is logged, nothing new shown, and no further refresh is made', async () => {
    const s = setup({ usage: [{ status: 401, body: '' }, { status: 401, body: '' }] })
    await s.read()
    expect(s.calls.map((c) => c.method)).toEqual(['GET', 'POST', 'GET'])
    expect(s.readings).toEqual([])
    expect(s.log).toEqual(['codex usage: OpenAI answered 401 again after the refresh'])
  })

  it('a refusal for good stops every refresh and read until auth.json holds another refresh token, and is told while it lasts', async () => {
    const s = setup({ auth: authJson(EXPIRING), token: [{ status: 400, body: { error: 'invalid_grant' } }] })
    await s.read()
    expect(s.calls.map((c) => c.method)).toEqual(['POST'])
    expect(s.refused).toEqual([true])
    s.advance(60_000)
    await s.read()
    expect(s.calls).toHaveLength(1)
    // Codex signed in again: another refresh token
    s.files.set('auth.json', authJson(FRESH, 'refresh-new'))
    s.advance(60_000)
    await s.read()
    expect(s.refused).toEqual([true, false])
    expect(s.calls.map((c) => c.method)).toEqual(['POST', 'GET'])
  })

  it('a refresh that fails otherwise is logged, the read goes on with the token it has, and the next read tries again', async () => {
    const s = setup({ auth: authJson(EXPIRING), token: [{ status: 503, body: '' }, { status: 200, body: { access_token: FRESH, refresh_token: 'refresh-2' } }], usage: [{ status: 200, body: usageReply }, { status: 200, body: usageReply }] })
    await s.read()
    expect(s.calls.map((c) => c.method)).toEqual(['POST', 'GET'])
    expect(s.refused).toEqual([])
    expect(s.log).toEqual(['codex usage: the refresh of Codex\'s sign-in was answered 503'])
    s.advance(60_000)
    await s.read()
    expect(s.calls.map((c) => c.method)).toEqual(['POST', 'GET', 'POST', 'GET'])
  })

  it('a failed write-back leaves auth.json as it was, the read uses the new tokens, and each later read tries it again before anything else until it is written', async () => {
    const s = setup({ auth: authJson(EXPIRING), failWrites: 2, usage: [{ status: 200, body: usageReply }, { status: 200, body: usageReply }, { status: 200, body: usageReply }] })
    const before = s.files.get('auth.json')
    await s.read()
    expect(s.files.get('auth.json')).toBe(before)
    expect(s.calls.map((c) => c.method)).toEqual(['POST', 'GET'])
    expect(s.calls[1]?.headers['authorization']).toBe(`Bearer ${FRESH.replace('.s', '.s2')}`)
    s.advance(60_000)
    await s.read()
    // Still not written: the read uses the renewed tokens without a second refresh
    expect(s.files.get('auth.json')).toBe(before)
    expect(s.calls.map((c) => c.method)).toEqual(['POST', 'GET', 'GET'])
    expect(s.calls[2]?.headers['authorization']).toBe(`Bearer ${FRESH.replace('.s', '.s2')}`)
    s.advance(60_000)
    await s.read()
    expect(auth(s)).toMatchObject({ refresh_token: 'refresh-2' })
    expect(s.log.filter((l) => l.includes('to be tried again'))).toHaveLength(2)
  })

  it('a write-back failing until Codex changes auth.json is given up, and the file\'s new tokens are used', async () => {
    const s = setup({ auth: authJson(EXPIRING), failWrites: 1, usage: [{ status: 200, body: usageReply }, { status: 200, body: usageReply }] })
    await s.read()
    s.files.set('auth.json', authJson(FRESH, 'refresh-codex'))
    s.advance(60_000)
    await s.read()
    expect(auth(s)).toMatchObject({ access_token: FRESH, refresh_token: 'refresh-codex' })
    expect(s.calls[2]?.headers['authorization']).toBe(`Bearer ${FRESH}`)
  })

  it('auth.json changed by Codex during the refresh is not written, and the new token serves this read only', async () => {
    const s = setup({ auth: authJson(EXPIRING) })
    const changed = authJson(FRESH, 'refresh-codex')
    s.around(async (url, next) => {
      const r = await next()
      if (url.includes('oauth')) s.files.set('auth.json', changed)
      return r
    })
    await s.read()
    expect(s.files.get('auth.json')).toBe(changed)
    expect(s.calls[1]?.headers['authorization']).toBe(`Bearer ${FRESH.replace('.s', '.s2')}`)
    s.advance(60_000)
    s.around(null)
    await s.read()
    expect(s.calls[2]?.headers['authorization']).toBe(`Bearer ${FRESH}`)
  })

  it('quitting waits for a refresh under way and its write-back, at most the time given', async () => {
    const s = setup({ auth: authJson(EXPIRING) })
    let release: () => void = () => undefined
    s.around(async (url, next) => {
      if (url.includes('oauth')) await new Promise<void>((r) => { release = r })
      return next()
    })
    s.online.start()
    await new Promise((r) => setTimeout(r, 0))
    let settled = false
    const quitting = s.online.settle(10_000).then(() => { settled = true })
    await new Promise((r) => setTimeout(r, 20))
    expect(settled).toBe(false)
    release()
    await quitting
    expect(auth(s)).toMatchObject({ refresh_token: 'refresh-2' })
    // With a refresh that never answers, the wait ends at the time given
    const stuck = setup({ auth: authJson(EXPIRING) })
    stuck.around(() => new Promise(() => undefined))
    stuck.online.start()
    await new Promise((r) => setTimeout(r, 0))
    const started = Date.now()
    await stuck.online.settle(50)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})

describe('giving up (plan-usage::REQ-011/AC-02, REQ-012/AC-02, REQ-012/AC-05)', () => {
  it('a read gives up after 20 s and a refresh after 45 s; either is logged and nothing new is shown', async () => {
    const s = setup({ auth: authJson(EXPIRING) })
    // A network that never answers: each request ends only when its signal aborts, as fetch does
    s.around((_url, _next, init) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => { const why: unknown = init.signal?.reason; reject(why instanceof Error ? why : new Error(String(why))) })
    }))
    s.online.start()
    await vi.waitFor(() => { expect(s.timeouts).toHaveLength(1) })
    s.timeouts[0]?.run()
    await vi.waitFor(() => { expect(s.timeouts).toHaveLength(2) })
    s.timeouts[1]?.run()
    await s.online.idle()
    expect(s.timeouts.map((t) => t.ms)).toEqual([45_000, 20_000])
    expect(s.calls.map((c) => c.method)).toEqual(['POST', 'GET'])
    expect(s.readings).toEqual([])
    expect(s.log).toEqual([
      'codex usage: the refresh of Codex\'s sign-in could not reach OpenAI: The operation was aborted due to timeout',
      'codex usage: OpenAI could not be reached: The operation was aborted due to timeout'
    ])
  })

  it('quitting waits at most the refresh\'s 45 s when no time is given', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const s = setup({ auth: authJson(EXPIRING) })
      s.around(() => new Promise(() => undefined))
      s.online.start()
      await vi.waitFor(() => { expect(s.calls).toHaveLength(1) })
      let settled = false
      const quitting = s.online.settle().then(() => { settled = true })
      await vi.advanceTimersByTimeAsync(44_999)
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      await quitting
      expect(settled).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('the setting (plan-usage::REQ-013/AC-03)', () => {
  it('off: no request is made and neither file is read', async () => {
    const s = setup({ enabled: false })
    await s.read()
    expect(s.calls).toEqual([])
    expect(s.reads).toEqual([])
  })

  it('turned off while a read is under way: that read finishes and its reading is passed on; turned on, the next scan reads', async () => {
    const s = setup({ usage: [{ status: 200, body: usageReply }, { status: 200, body: usageReply }] })
    s.online.start()
    s.setEnabled(false)
    await s.online.idle()
    expect(s.readings).toHaveLength(1)
    s.advance(60_000)
    await s.read()
    expect(s.calls).toHaveLength(1)
    s.setEnabled(true)
    await s.read()
    expect(s.calls).toHaveLength(2)
  })
})
