# ADR-0059: Plan usage: Claude Code's from its own record, Codex's from OpenAI with Codex's sign-in, refreshed and written back as Codex does

- Status: Accepted (2026-12-10)

## Context

The agents page shows each side's plan usage: the plan name, how much of each limit window is left and when it resets.
The providers hold the live figures behind their own sign-ins; Claude Code and Codex also write their latest readings to
their own files on this machine, but Codex's only at its turns, so its record can be days behind. Agentshed's own code
otherwise makes no outbound request but the update check (ADR-0032).

## Options

1. **Claude Code from its cached reading in `~/.claude.json`; Codex from OpenAI's usage endpoint with the sign-in in
   Codex's `auth.json`, refreshing an expiring token and writing the new tokens back as Codex does, beside Codex's own
   record, the newer of the two shown; behind a setting that is on by default**
2. Read only the agents' own records, sending no request — rejected by the owner: the figures are the provider's, and
   Codex's record is only as fresh as its last turn on this machine.
3. Codex from OpenAI using the token while it is valid, never refreshing — rejected by the owner, who asked for the
   refresh and write-back; a token left to expire would stop the reading until Codex is next used.
4. Refresh in memory only, without writing back — rejected: a refresh spends the old refresh token, so Codex would be
   signed out at its next refresh.
5. Claude Code by running its own `claude -p /usage` — rejected by the owner, who kept Claude Code on its record. Its
   usage endpoint with the token in the keychain item "Claude Code-credentials" — rejected: reading that item prompts,
   and the endpoint's method and headers were seen in no source.
6. A Codex sign-in kept in the keychain ("Codex Auth") — rejected by the owner: treated as not signed in.
7. Antigravity through agy's own `agy usage`, and Codex credits — deferred by the owner.
8. A refresh button that runs the agents' own usage commands — rejected: a read-only app would start agent processes
   that reach the network on the user's account.
9. Installing a status line command in an agent's configuration to receive its live readings — rejected: it writes to
   the agents' configuration.
10. The network read always on, with no setting — rejected for the reason ADR-0032 rejects it for update checks; off by
   default — rejected: most users would never turn it on.

## Decision

We choose **option 1**. Codex's reading comes from OpenAI only while the setting allows it, Codex keeps its sign-in in
`auth.json`, and OpenAI has not refused that sign-in for good; otherwise the card shows Codex's record. A refresh and
its write-back follow Codex's own rules (plan-usage::REQ-012). Grok and Antigravity show no plan usage.

## Consequences

- Positive: Codex's card shows OpenAI's live figure, whether Codex ran on this machine lately or not.
- Positive: Claude Code needs no request, credential or process, and works offline.
- Negative: Agentshed reads and writes another application's credentials; a write-back that is lost after a successful
  refresh would leave Codex to sign in again. Mitigation: the write takes Codex's own lock, compares before it
  replaces, is retried until written, and quitting waits for it (plan-usage::REQ-012).
- Negative: the usage endpoint is not documented by OpenAI and can change without notice; a changed reply shows as no
  provider reading and the card falls back to the record, with a log line.
- Negative: the app makes a second kind of outbound request, to OpenAI with the user's account, about once a minute
  while scans run; the setting turns it off.
- Negative: Claude Code's reading is only as fresh as its last usage query, and use elsewhere is not in it, so it can
  show more left than there is; the card gives the reading's age on hover (plan-usage::REQ-007).
- Negative: depends on Claude Code's `cachedUsageUtilization` key, which its documentation does not name (Claude Code
  2.1.327, read 2026-12-08); if it is renamed the Claude Code card silently loses its limit windows.
- Negative: not yet verified: how often Claude Code refreshes that cache when no host asks for it.
- Negative: not yet verified: that a Claude Code limit window starts timing at its first use after a reset, as Codex's
  weekly limit windows were seen to; plan-usage::REQ-005 assumes it for both sides.
- Negative: a used-up Codex window shows 0 % left even while credits let Codex go on.
- Neutral: Grok and Antigravity show no plan usage: Grok records none, and Antigravity's is deferred.

## Sources

The research notes `~/research/agent-plan-usage/local-sources.md` (2026-12-08: the Claude Code 2.1.327 cache schema;
3,091 Codex rollouts, one record shape) and `network-sources.md` (2026-12-10: magpie at `db55d329`; `openai/codex` at
`e03a0405`, `codex-rs/login/src/auth/manager.rs`, `storage.rs`, `oauth/client.rs` for the refresh and write-back). A
live request on the owner's machine (2026-12-10) answered 200 with Agentshed's own headers. Codex's access token lives
240 h (the owner's machine, 2026-12-10).
