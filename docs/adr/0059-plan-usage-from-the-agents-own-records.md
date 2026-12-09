# ADR-0059: Plan usage is read from what the agents themselves recorded on this machine, never fetched

- Status: Accepted (2026-12-09)

## Context

The agents page shows each side's plan usage: the plan name, how much of each limit window is left and when it resets.
The vendors hold the live figures behind their own sign-ins, and Agentshed's own code makes no outbound request but the
update check (ADR-0032). Claude Code and Codex already write their latest readings to their own files on this machine.

## Options

1. **Read only the agents' own records: Claude Code's cached usage reading in `~/.claude.json` and the rate limits in
   Codex's session events; send no request and start no agent process**
2. Call the vendors' usage endpoints with the agents' sign-ins, as some usage monitors do — rejected: it reads another
   application's credentials, which macOS guards with a prompt, from endpoints no vendor documents
3. Run the agents' own usage commands (`agy usage`, Claude Code's usage query through its host interface) — rejected:
   a read-only app would start agent processes that reach the network on the user's account
4. Records by default, plus a refresh button that runs option 3 — rejected for option 3's reason
5. Install a status line command in an agent's configuration to receive its live readings — rejected: it writes to
   the agents' configuration

## Decision

We choose **option 1**. A side whose agent records no plan usage on this machine shows none (plan-usage::REQ-001).

## Consequences

- Positive: no request, no credential and no agent process; the reading works offline and adds no exception to
  ADR-0032
- Negative: a reading is only as fresh as the agent's last record — Codex's last turn on this machine, Claude Code's
  last usage query — and use elsewhere is not in it, so it can show more left than there is; the card gives the
  reading's age on hover (plan-usage::REQ-007)
- Negative: Grok and Antigravity show no plan usage: Grok records none, and Antigravity's comes only from agy's own
  usage query, which reaches the network
- Negative: depends on Claude Code's `cachedUsageUtilization` key, which its documentation does not name (Claude Code
  2.1.327, read 2026-12-08); if it is renamed the Claude Code card silently loses its limit windows
- Negative: not yet verified: how often Claude Code refreshes that cache when no host asks for it
- Negative: not yet verified: that a Claude Code limit window starts timing at its first use after a reset, as Codex's
  weekly limit windows were seen to; plan-usage::REQ-005 assumes it for both sides
- Neutral: the figures are the agent's own, so the card agrees with what the agent itself last showed, not with the
  vendor's live meter

## Sources

The research note `~/research/agent-plan-usage/local-sources.md` (2026-12-08): the Claude Code 2.1.327 binary's cache
schema and writer; a full enumeration of this machine's Codex rollouts (3,091 files, 70,016 rate-limit records, one
shape); `openai/codex` at `04710249`, `codex-rs/protocol/src/protocol.rs` (`RateLimitSnapshot`,
`RateLimitWindow`). Claude Code's readings matched a network monitor's for the same account (40 % and 73 % used, one
reset time).
