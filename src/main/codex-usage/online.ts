// Reading Codex's usage from OpenAI (plan-usage::REQ-011, REQ-012, REQ-013/AC-03). One controller in the main process:
// each scan calls start(), which reads at most once a minute and never twice at a time; a refresh's write-back that
// failed is tried again before anything else at the next read (plan-usage, Failure modes); quitting waits for a refresh
// under way (plan-usage::REQ-012/AC-05). Tokens never reach the log: lines name places and statuses only.
import { join } from 'node:path'
import type { PlanUsage } from '@shared/domain'
import { providerPlanUsage } from './reply'
import { readSignIn, refreshDue, refreshRequest, refusedForGood, renewedTokens, TOKEN_URL, type RefreshReason, type Renewed, type SignIn } from './sign-in'
import { writeBack, type SignInFile } from './write-back'

export const USAGE_URL = 'https://chatgpt.com/backend-api/wham/usage'
/** A read gives up after 20 s (plan-usage::REQ-011/AC-02), a refresh after 45 s (plan-usage::REQ-012/AC-02) */
export const READ_TIMEOUT_MS = 20_000
export const REFRESH_TIMEOUT_MS = 45_000
/** A read starts no sooner than a minute after the last one started (plan-usage::REQ-011/AC-01) */
export const READ_INTERVAL_MS = 60_000

export interface CodexOnlineDeps {
  /** Whether the setting allows the read (plan-usage::REQ-013) */
  enabled(): boolean
  /** Codex's directory, the one its sessions are read from */
  home: string
  /** A file's text, null when it is absent; rejects when it cannot be read */
  readText(file: string): Promise<string | null>
  /** auth.json's write-back under Codex's lock */
  signInFile: SignInFile
  /** The request, through the system's proxy settings in the app (Electron's net.fetch) */
  fetch(url: string, init: RequestInit): Promise<Response>
  now(): number
  log(line: string): void
  /** Agentshed's own User-Agent, naming it and its version */
  userAgent: string
  usageUrl?: string
  tokenUrl?: string
  /** A provider reading, as soon as it arrives */
  onReading(usage: PlanUsage): void
  /** Whether OpenAI has refused Codex's sign-in for good (plan-usage::REQ-007/AC-04), when that changes */
  onRefused(refused: boolean): void
  /** A signal that aborts a request after `ms`; AbortSignal.timeout when absent */
  abortAfter?(ms: number): AbortSignal
}

/** The access and refresh tokens in effect */
interface Tokens { access: string; refresh: string }

/** A refresh whose tokens are not yet written back: the tokens it started from and those it returned */
interface Unwritten {
  from: Tokens
  renewed: Renewed
}

export class CodexOnline {
  private running: Promise<void> | null = null
  private lastStart = -Infinity
  /** The refresh token OpenAI refused for good; none is used again until auth.json holds another */
  private refusedRefresh: string | null = null
  private unwritten: Unwritten | null = null
  /** The refresh under way with its write-back, which quitting waits for */
  private renewing: Promise<unknown> | null = null

  constructor(private readonly deps: CodexOnlineDeps) {}

  /** Starts a read unless the setting is off, one is under way, or the last started less than a minute ago */
  start(): void {
    if (!this.deps.enabled() || this.running !== null) return
    const now = this.deps.now()
    if (now - this.lastStart < READ_INTERVAL_MS) return
    this.lastStart = now
    this.running = this.read()
      .catch((e: unknown) => { this.deps.log(`codex usage: the read failed: ${describe(e)}`) })
      .finally(() => { this.running = null })
  }

  /** The read under way, for tests and the quit; resolves when none is */
  idle(): Promise<void> {
    return this.running ?? Promise.resolve()
  }

  /** Waits for a refresh under way and its write-back, at most `timeoutMs` (plan-usage::REQ-012/AC-05) */
  async settle(timeoutMs = REFRESH_TIMEOUT_MS): Promise<void> {
    if (this.renewing === null) return
    let timer: NodeJS.Timeout | undefined
    await Promise.race([
      this.renewing.catch(() => undefined),
      new Promise<void>((resolve) => { timer = setTimeout(resolve, timeoutMs) })
    ])
    clearTimeout(timer)
  }

  private async read(): Promise<void> {
    if (this.unwritten !== null) await this.writeUnwritten()
    let signIn = await this.signIn()
    if (signIn === null) return
    if (signIn.refresh !== undefined && refreshDue(signIn.access, this.deps.now())) {
      const renewed = await this.refresh({ ...signIn, refresh: signIn.refresh }, 'proactive_expiry')
      if (renewed === 'refused') return
      // A recovery after a 401 starts from the tokens now in effect: the refresh token just used is spent
      if (renewed !== null) signIn = { ...signIn, ...renewed }
    }
    let reply = await this.get(signIn.access, signIn.account)
    if (reply === null) return
    if (reply.status === 401) {
      if (signIn.refresh === undefined) {
        this.deps.log('codex usage: OpenAI answered 401 and the sign-in holds no refresh token')
        return
      }
      const renewed = await this.refresh({ ...signIn, refresh: signIn.refresh }, 'unauthorized_recovery')
      if (renewed === null || renewed === 'refused') return
      reply = await this.get(renewed.access, signIn.account)
      if (reply === null) return
      if (reply.status === 401) {
        this.deps.log('codex usage: OpenAI answered 401 again after the refresh')
        return
      }
    }
    if (!reply.ok) {
      this.deps.log(`codex usage: OpenAI answered ${reply.status}`)
      return
    }
    let body: unknown
    try { body = await reply.json() } catch {
      this.deps.log('codex usage: the usage reply is not JSON')
      return
    }
    const read = providerPlanUsage(body, this.deps.now())
    for (const problem of read.problems) this.deps.log(`codex usage: ${problem}`)
    if (read.usage) this.deps.onReading(read.usage)
  }

  /** The sign-in this read uses: the file's, or the tokens of a refresh not yet written back while the file still holds
   * those it started from; null when there is none to use, or OpenAI refused it for good */
  private async signIn(): Promise<SignIn | null> {
    let config: string | null, auth: string | null
    try {
      config = await this.deps.readText(join(this.deps.home, 'config.toml'))
      auth = await this.deps.readText(join(this.deps.home, 'auth.json'))
    } catch (e) {
      this.deps.log(`codex usage: Codex's sign-in could not be read: ${describe(e)}`)
      return null
    }
    const read = readSignIn(config, auth)
    if (read.kind === 'unreadable') this.deps.log(`codex usage: ${read.problem}`)
    if (read.kind !== 'signed-in') return null
    let signIn = read.signIn
    const pending = this.unwritten
    if (pending !== null && signIn.access === pending.from.access && signIn.refresh === pending.from.refresh) {
      signIn = {
        ...signIn,
        access: pending.renewed.accessToken ?? signIn.access,
        ...(pending.renewed.refreshToken !== undefined ? { refresh: pending.renewed.refreshToken } : {})
      }
    }
    if (this.refusedRefresh !== null) {
      if (signIn.refresh === this.refusedRefresh) return null
      this.refusedRefresh = null
      this.deps.onRefused(false)
    }
    return signIn
  }

  private async get(access: string, account: string): Promise<Response | null> {
    try {
      return await this.deps.fetch(this.deps.usageUrl ?? USAGE_URL, {
        method: 'GET',
        headers: { Authorization: `Bearer ${access}`, 'chatgpt-account-id': account, Accept: 'application/json', 'User-Agent': this.deps.userAgent },
        signal: this.abortAfter(READ_TIMEOUT_MS)
      })
    } catch (e) {
      this.deps.log(`codex usage: OpenAI could not be reached: ${describe(e)}`)
      return null
    }
  }

  private abortAfter(ms: number): AbortSignal {
    return this.deps.abortAfter?.(ms) ?? AbortSignal.timeout(ms)
  }

  /** Refreshes the sign-in and writes the tokens back: the tokens now in effect; 'refused' when refused for good; null
   * on any other failure */
  private refresh(signIn: SignIn & { refresh: string }, reason: RefreshReason): Promise<Tokens | 'refused' | null> {
    const renewing = this.renew(signIn, reason)
    this.renewing = renewing
    return renewing.finally(() => { if (this.renewing === renewing) this.renewing = null })
  }

  private async renew(signIn: SignIn & { refresh: string }, reason: RefreshReason): Promise<Tokens | 'refused' | null> {
    const request = refreshRequest(signIn, reason, this.deps.tokenUrl ?? TOKEN_URL)
    let reply: Response, body: string
    try {
      reply = await this.deps.fetch(request.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': this.deps.userAgent },
        body: request.body,
        signal: this.abortAfter(REFRESH_TIMEOUT_MS)
      })
      body = await reply.text()
    } catch (e) {
      this.deps.log(`codex usage: the refresh of Codex's sign-in could not reach OpenAI: ${describe(e)}`)
      return null
    }
    if (!reply.ok) {
      if (refusedForGood(reply.status, body)) {
        this.deps.log(`codex usage: OpenAI refused Codex's sign-in for good (${reply.status}); sign in to Codex again`)
        this.refusedRefresh = signIn.refresh
        this.deps.onRefused(true)
        return 'refused'
      }
      this.deps.log(`codex usage: the refresh of Codex's sign-in was answered ${reply.status}`)
      return null
    }
    const renewed = renewedTokens(body)
    if (renewed === null) {
      this.deps.log('codex usage: the refresh\'s reply holds no tokens Codex would take')
      return null
    }
    // The tokens the file holds: a refresh made from tokens not yet written back starts from those
    const from = this.unwritten?.from ?? { access: signIn.access, refresh: signIn.refresh }
    this.unwritten = { from, renewed: mergeRenewed(this.unwritten?.renewed, renewed) }
    await this.writeUnwritten()
    return { access: renewed.accessToken ?? signIn.access, refresh: renewed.refreshToken ?? signIn.refresh }
  }

  /** Tries the write-back of the refresh not yet written; kept for the next read when it fails */
  private async writeUnwritten(): Promise<void> {
    const pending = this.unwritten
    if (pending === null) return
    try {
      const done = await writeBack(this.deps.signInFile, pending.from, pending.renewed, this.deps.now())
      if (done === 'moved') this.deps.log('codex usage: Codex\'s auth.json changed during the refresh, so the renewed sign-in is not written')
      this.unwritten = null
    } catch (e) {
      this.deps.log(`codex usage: writing back Codex's sign-in failed, to be tried again: ${describe(e)}`)
    }
  }
}

/** A later refresh's tokens over an earlier one's, for tokens not yet written back */
function mergeRenewed(earlier: Renewed | undefined, later: Renewed): Renewed {
  return { ...earlier, ...later }
}

/** An error's message, for the log: the errors here come from the file system, the network and the engine, never from
 * a reply's body */
function describe(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}
