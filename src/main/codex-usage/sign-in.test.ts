// Codex's sign-in as a read uses it and a refresh renews it (plan-usage::REQ-011/AC-03, REQ-012/AC-01..04). The files'
// shapes follow Codex's own types (`openai/codex` at `e03a0405`, `login/src/auth/storage.rs` AuthDotJson:
// auth_mode?, OPENAI_API_KEY, tokens?, last_refresh?, agent_identity?, …; `token_data.rs` TokenData: id_token,
// access_token, refresh_token, oauth_provenance? {issuer, client_id}, login_owner_id?, account_id), token values made up.
import { describe, expect, it } from 'vitest'
import { CLIENT_ID, readSignIn, refreshDue, refreshRequest, refusedForGood, renewedText, renewedTokens, TOKEN_URL } from './sign-in'

function jwt(claims: Record<string, unknown>): string {
  return `${Buffer.from('{"alg":"RS256"}').toString('base64url')}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.c2ln`
}
const NOW = Date.UTC(2026, 11, 10, 8, 0)

function authFile(tokens: Record<string, unknown> | null = {}, over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    OPENAI_API_KEY: null,
    ...(tokens === null ? {} : { tokens: { id_token: 'id-1', access_token: 'access-1', refresh_token: 'refresh-1', account_id: 'acct-1', ...tokens } }),
    last_refresh: '2026-12-01T08:00:00.123456Z',
    ...over
  }, null, 2)
}

describe('which sign-in a read uses (plan-usage::REQ-011/AC-03)', () => {
  it.each([
    ['no config.toml', null],
    ['a config.toml without the setting', 'model = "gpt-5"\n'],
    ['the setting as file', 'cli_auth_credentials_store = "file"\n']
  ])('with %s, auth.json\'s tokens are used', (_what, config) => {
    const text = authFile()
    expect(readSignIn(config, text)).toEqual({ kind: 'signed-in', signIn: { access: 'access-1', account: 'acct-1', refresh: 'refresh-1', text } })
  })

  it.each([
    ['keyring', 'cli_auth_credentials_store = "keyring"\n'],
    ['auto', 'cli_auth_credentials_store = "auto"\n'],
    ['no string', 'cli_auth_credentials_store = 1\n']
  ])('with the setting as %s, Codex counts as not signed in, auth.json left aside', (_what, config) => {
    expect(readSignIn(config, authFile())).toEqual({ kind: 'not-signed-in' })
  })

  it.each([
    ['no auth.json', null],
    ['an API key alone', JSON.stringify({ OPENAI_API_KEY: 'sk-made-up' })],
    ['tokens with no access token', authFile({ access_token: undefined })],
    ['tokens with no account id', authFile({ account_id: null })],
    ['an empty access token', authFile({ access_token: '' })],
    ['a document that is no object', '[]']
  ])('%s is not signed in', (_what, auth) => {
    expect(readSignIn(null, auth)).toEqual({ kind: 'not-signed-in' })
  })

  it.each([
    ['config.toml', 'cli_auth_credentials_store = ', authFile(), 'Codex\'s config.toml does not parse'],
    ['auth.json', null, '{"tokens": ', 'Codex\'s auth.json does not parse']
  ])('a %s that does not parse is unreadable, named without its content', (_file, config, auth, problem) => {
    expect(readSignIn(config, auth)).toEqual({ kind: 'unreadable', problem })
  })

  it('a sign-in with no refresh token is used, with none to renew it', () => {
    const read = readSignIn(null, authFile({ refresh_token: null }))
    expect(read.kind === 'signed-in' && read.signIn.refresh).toBeUndefined()
  })
})

describe('when an access token is renewed first (plan-usage::REQ-012/AC-01)', () => {
  it.each([
    ['expired', NOW / 1000 - 60, true],
    ['expiring in four minutes', NOW / 1000 + 4 * 60, true],
    ['expiring in exactly five minutes', NOW / 1000 + 5 * 60, true],
    ['expiring in six minutes', NOW / 1000 + 6 * 60, false],
    ['ten days off', NOW / 1000 + 240 * 3600, false]
  ])('a token %s is due: %s', (_what, exp, due) => {
    expect(refreshDue(jwt({ exp }), NOW)).toBe(due)
  })

  it.each([
    ['no JWT', 'opaque-token'],
    ['a payload that is not JSON', 'a.bm90IGpzb24.c'],
    ['no exp', jwt({ sub: 'x' })],
    ['an exp that is no number', jwt({ exp: '1796906586' })]
  ])('a token with %s is used as it is', (_what, token) => {
    expect(refreshDue(token, NOW)).toBe(false)
  })
})

describe('the refresh request (plan-usage::REQ-012/AC-02)', () => {
  const signIn = { access: 'a', account: 'acct', refresh: 'refresh-1', text: '' }
  it.each(['proactive_expiry', 'unauthorized_recovery'] as const)('without a recorded provenance it goes to OpenAI\'s endpoint with Codex\'s client id, reason %s', (reason) => {
    const req = refreshRequest(signIn, reason)
    expect(req.url).toBe('https://auth.openai.com/oauth/token')
    expect(JSON.parse(req.body)).toEqual({ grant_type: 'refresh_token', client_id: 'app_EMoamEEZ73f0CkXaXp7hrann', refresh_token: 'refresh-1', refresh_reason: reason })
    expect([TOKEN_URL, CLIENT_ID]).toEqual(['https://auth.openai.com/oauth/token', 'app_EMoamEEZ73f0CkXaXp7hrann'])
  })

  it('a recorded provenance names the endpoint and the client id, read from auth.json', () => {
    const read = readSignIn(null, authFile({ oauth_provenance: { issuer: 'https://auth.example.test/', client_id: 'app_other' } }))
    if (read.kind !== 'signed-in' || read.signIn.refresh === undefined) throw new Error('expected a sign-in with a refresh token')
    const req = refreshRequest({ ...read.signIn, refresh: read.signIn.refresh }, 'proactive_expiry')
    expect(req.url).toBe('https://auth.example.test/oauth/token')
    expect((JSON.parse(req.body) as { client_id: string }).client_id).toBe('app_other')
  })

  it('a provenance missing its client id is not used', () => {
    const read = readSignIn(null, authFile({ oauth_provenance: { issuer: 'https://auth.example.test' } }))
    expect(read.kind === 'signed-in' && read.signIn.issuer).toBeUndefined()
  })
})

describe('a refresh refused for good (plan-usage::REQ-012/AC-03)', () => {
  it.each([
    [401, '', true],
    [401, 'not json', true],
    [400, '{"error":"invalid_grant"}', true],
    [400, '{"error":"INVALID_GRANT"}', true],
    [400, '{"error":{"code":"invalid_grant","message":"x"}}', true],
    [400, '{"code":"invalid_grant"}', true],
    [403, '{"error":"invalid_grant"}', false],
    [400, '{"error":"invalid_request"}', false],
    [403, '{"error":"refresh_token_expired"}', true],
    [400, '{"error":{"code":"refresh_token_reused"}}', true],
    [500, '{"code":"refresh_token_invalidated"}', true],
    // `error` as a string rules, so a nested code is not reached
    [400, '{"error":"server_error","code":"refresh_token_reused"}', false],
    [500, '', false],
    [429, '{"error":"rate_limited"}', false],
    [502, '<html>', false]
  ])('status %i with %s: %s', (status, body, refused) => {
    expect(refusedForGood(status, body)).toBe(refused)
  })
})

describe('the tokens a refresh returns (plan-usage::REQ-012/AC-04)', () => {
  it('each token given is taken, and one not given is absent', () => {
    expect(renewedTokens('{"id_token":"id-2","access_token":"access-2","refresh_token":"refresh-2","expires_in":864000}')).toEqual({ idToken: 'id-2', accessToken: 'access-2', refreshToken: 'refresh-2' })
    expect(renewedTokens('{"access_token":"access-2","refresh_token":null}')).toEqual({ accessToken: 'access-2' })
  })

  it.each([['not JSON', 'x'], ['no object', '"x"'], ['a token that is no string', '{"access_token":5}']])('a reply that is %s is not taken', (_what, body) => {
    expect(renewedTokens(body)).toBeNull()
  })
})

describe('auth.json with the renewed tokens in place (plan-usage::REQ-012/AC-04)', () => {
  const from = { access: 'access-1', refresh: 'refresh-1' }
  it('the returned tokens replace their own, last_refresh is the present in UTC, every other field and its order kept, written as Codex writes it', () => {
    const before = authFile({ oauth_provenance: { issuer: 'https://auth.openai.com', client_id: 'app_x' }, login_owner_id: 'owner-1' }, { agent_identity: { id: 'ai-1' } })
    const after = renewedText(before, from, { idToken: 'id-2', accessToken: 'access-2', refreshToken: 'refresh-2' }, NOW)
    expect(after).toBe(JSON.stringify({
      OPENAI_API_KEY: null,
      tokens: { id_token: 'id-2', access_token: 'access-2', refresh_token: 'refresh-2', account_id: 'acct-1', oauth_provenance: { issuer: 'https://auth.openai.com', client_id: 'app_x' }, login_owner_id: 'owner-1' },
      last_refresh: '2026-12-10T08:00:00.000Z',
      agent_identity: { id: 'ai-1' }
    }, null, 2))
  })

  it('a token the refresh did not return keeps its value', () => {
    const after = renewedText(authFile(), from, { accessToken: 'access-2' }, NOW)
    expect((JSON.parse(after ?? 'null') as { tokens: unknown }).tokens).toEqual({ id_token: 'id-1', access_token: 'access-2', refresh_token: 'refresh-1', account_id: 'acct-1' })
  })

  it.each([
    ['another access token', authFile({ access_token: 'access-9' })],
    ['another refresh token', authFile({ refresh_token: 'refresh-9' })],
    ['no tokens', authFile(null)],
    ['text that does not parse', '{']
  ])('a file now holding %s is not written', (_what, current) => {
    expect(renewedText(current, from, { accessToken: 'access-2', refreshToken: 'refresh-2' }, NOW)).toBeNull()
  })
})
