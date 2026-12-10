// Codex's sign-in, read and renewed as Codex itself does (plan-usage::REQ-011/AC-03, REQ-012; `openai/codex` at
// `e03a0405`, `codex-rs/login/src/auth/manager.rs`, `storage.rs`, `oauth/error.rs`). Pure rules over the files' text and
// the refresh's reply; the controller (online.ts) reads and writes. No token or reply content ever goes into a problem.
import { parse as parseToml } from 'smol-toml'

type Rec = Record<string, unknown>
const rec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''

/** The tokens of Codex's sign-in, with the text of `auth.json` they were read from */
export interface SignIn {
  access: string
  account: string
  /** Absent when `auth.json` holds none: the token is then used until it fails, never refreshed */
  refresh?: string
  /** The token endpoint and client id the refresh token was issued by (`tokens.oauth_provenance`), when recorded */
  issuer?: { url: string; clientId: string }
  /** `auth.json` as read, which a write-back must still find there (plan-usage::REQ-012/AC-04) */
  text: string
}

export type SignInRead =
  | { kind: 'signed-in'; signIn: SignIn }
  /** No `auth.json`, no ChatGPT tokens in it, or the sign-in kept elsewhere than the file */
  | { kind: 'not-signed-in' }
  /** A file that does not parse: logged, no request (plan-usage, Failure modes) */
  | { kind: 'unreadable'; problem: string }

/**
 * The sign-in a read uses, from Codex's `config.toml` and `auth.json` texts (null for a file that is absent): the file's
 * tokens when `cli_auth_credentials_store` is absent or `file` and the tokens hold an access token and an account id.
 */
export function readSignIn(config: string | null, auth: string | null): SignInRead {
  if (config !== null) {
    let parsed: unknown
    try { parsed = parseToml(config) } catch { return { kind: 'unreadable', problem: 'Codex\'s config.toml does not parse' } }
    // Codex's keyring save deletes auth.json, and `auto` may keep the sign-in in the keychain: neither is read
    const store = rec(parsed) ? parsed['cli_auth_credentials_store'] : undefined
    if (store !== undefined && store !== 'file') return { kind: 'not-signed-in' }
  }
  if (auth === null) return { kind: 'not-signed-in' }
  let doc: unknown
  try { doc = JSON.parse(auth) } catch { return { kind: 'unreadable', problem: 'Codex\'s auth.json does not parse' } }
  const tokens = rec(doc) ? doc['tokens'] : undefined
  if (!rec(tokens) || !text(tokens['access_token']) || !text(tokens['account_id'])) return { kind: 'not-signed-in' }
  const provenance = tokens['oauth_provenance']
  const issuer = rec(provenance) && text(provenance['issuer']) && text(provenance['client_id'])
    ? { url: `${provenance['issuer'].replace(/\/+$/, '')}/oauth/token`, clientId: provenance['client_id'] }
    : undefined
  return {
    kind: 'signed-in',
    signIn: {
      access: tokens['access_token'],
      account: tokens['account_id'],
      ...(text(tokens['refresh_token']) ? { refresh: tokens['refresh_token'] } : {}),
      ...(issuer ? { issuer } : {}),
      text: auth
    }
  }
}

/** Five minutes: an access token expiring within them is refreshed before a read (plan-usage::REQ-012/AC-01) */
const REFRESH_WINDOW_MS = 5 * 60_000

/** Whether `access` expires within five minutes of `now`, by the `exp` of its JWT payload; false when it cannot be read */
export function refreshDue(access: string, now: number): boolean {
  const payload = access.split('.')[1]
  if (payload === undefined) return false
  let claims: unknown
  try { claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) } catch { return false }
  const exp = rec(claims) ? claims['exp'] : undefined
  return typeof exp === 'number' && Number.isFinite(exp) && exp * 1000 <= now + REFRESH_WINDOW_MS
}

export const TOKEN_URL = 'https://auth.openai.com/oauth/token'
export const CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann'
export type RefreshReason = 'proactive_expiry' | 'unauthorized_recovery'

/** The refresh's POST: where to, and its JSON body (plan-usage::REQ-012/AC-02); `tokenUrl` stands for the default */
export function refreshRequest(signIn: SignIn & { refresh: string }, reason: RefreshReason, tokenUrl = TOKEN_URL): { url: string; body: string } {
  const url = signIn.issuer?.url ?? tokenUrl
  const clientId = signIn.issuer?.clientId ?? CLIENT_ID
  return { url, body: JSON.stringify({ grant_type: 'refresh_token', client_id: clientId, refresh_token: signIn.refresh, refresh_reason: reason }) }
}

const REFUSING_CODES = new Set(['refresh_token_expired', 'refresh_token_reused', 'refresh_token_invalidated'])

/**
 * Whether a refresh that did not succeed was refused for good (plan-usage::REQ-012/AC-03): 401, 400 with `invalid_grant`,
 * or one of the three refresh-token codes. The code is `error` when a string, else `error.code`, else `code`, compared as
 * Codex compares it, without regard to case.
 */
export function refusedForGood(status: number, body: string): boolean {
  if (status === 401) return true
  let reply: unknown
  try { reply = JSON.parse(body.trim()) } catch { return false }
  if (!rec(reply)) return false
  const error = reply['error']
  const code = text(error) ? error : rec(error) && text(error['code']) ? error['code'] : text(reply['code']) ? reply['code'] : undefined
  if (code === undefined) return false
  const lower = code.toLowerCase()
  return (status === 400 && lower === 'invalid_grant') || REFUSING_CODES.has(lower)
}

/** The tokens a refresh returned; each absent when not given */
export interface Renewed {
  idToken?: string
  accessToken?: string
  refreshToken?: string
}

/** The tokens of a successful refresh's reply; null for a reply Codex would not take (no object, a token no string) */
export function renewedTokens(body: string): Renewed | null {
  let reply: unknown
  try { reply = JSON.parse(body) } catch { return null }
  if (!rec(reply)) return null
  const out: Renewed = {}
  for (const [key, field] of [['id_token', 'idToken'], ['access_token', 'accessToken'], ['refresh_token', 'refreshToken']] as const) {
    const v = reply[key]
    if (v === null || v === undefined) continue
    if (typeof v !== 'string') return null
    out[field] = v
  }
  return out
}

/**
 * `auth.json`'s text with the renewed tokens in place (plan-usage::REQ-012/AC-04): each returned token replaces its own,
 * `last_refresh` is `now` in RFC 3339 UTC, every other field kept, written as Codex writes the file (two-space JSON).
 * Null when the text no longer holds the access and refresh tokens the refresh started from, or does not parse.
 */
export function renewedText(current: string, from: { access: string; refresh: string }, renewed: Renewed, now: number): string | null {
  let doc: unknown
  try { doc = JSON.parse(current) } catch { return null }
  if (!rec(doc)) return null
  const tokens = doc['tokens']
  if (!rec(tokens) || tokens['access_token'] !== from.access || tokens['refresh_token'] !== from.refresh) return null
  if (renewed.idToken !== undefined) tokens['id_token'] = renewed.idToken
  if (renewed.accessToken !== undefined) tokens['access_token'] = renewed.accessToken
  if (renewed.refreshToken !== undefined) tokens['refresh_token'] = renewed.refreshToken
  doc['last_refresh'] = new Date(now).toISOString()
  return JSON.stringify(doc, null, 2)
}
