# ADR-0059: Plan usage: Claude Code's from the record its own usage command refreshes, Codex's from OpenAI with Codex's sign-in, refreshed and written back as Codex does

- Status: Accepted (2026-12-17)

## Context

The agents page shows each side's plan usage (plan-usage).
The providers hold the live figures behind their own sign-ins; Claude Code and Codex also write readings to their own files
on this machine, Codex only at its turns and Claude Code only when its usage is asked for, so both can be far behind.
Agentshed's own code otherwise makes no outbound request but the update check (ADR-0032).

## Options

1. **Claude Code from its cached reading in `~/.claude.json`, refreshed after use by running its own `claude -p /usage`;
   Codex from OpenAI's usage endpoint with the sign-in in Codex's `auth.json`, refreshed and written back as Codex does,
   beside Codex's own record, the newer shown; each behind a setting that is on by default**
2. Read only the agents' own records, starting nothing and sending no request — rejected by the owner: the figures are the
   provider's, and Claude Code's record can stay unchanged for hours of use.
3. Codex from OpenAI using the token while it is valid, never refreshing — rejected by the owner, who asked for the
   refresh and write-back; an expired token stops the reading until Codex is next used.
4. Refresh in memory only, without writing back — rejected: a refresh spends the old refresh token, so Codex would be
   signed out at its next refresh.
5. Claude Code's usage endpoint with the token in the keychain item "Claude Code-credentials" — rejected: reading that item
   prompts, and the endpoint's method and headers were seen in no source.
6. A Codex sign-in kept in the keychain ("Codex Auth") — rejected by the owner: treated as not signed in.
7. Antigravity through agy's own `agy usage` — deferred by the owner.
8. A refresh button that runs the agents' own usage commands — rejected: the figure would still be old whenever nobody
   pressed it.
9. Installing a status line command in an agent's configuration to receive its live readings — rejected: it writes to
   the agents' configuration.
10. Either network reading always on, with no setting — rejected for the reason ADR-0032 rejects it for update checks.
11. Either network reading off by default — rejected: most users would never turn it on.
12. Codex credits — deferred by the owner.

## Decision

We choose **option 1**. Agentshed runs Claude Code's usage command only while its setting allows it and Claude Code has been
used since its last reading, in the mode that starts none of the user's hooks, plugins or MCP servers
(plan-usage::REQ-014). Codex's reading comes from OpenAI only while its setting allows it, Codex keeps its sign-in in
`auth.json` and OpenAI has not refused it for good; otherwise the card shows Codex's record. A refresh and its
write-back follow Codex's own rules (plan-usage::REQ-012). Grok and Antigravity show no plan usage.

## Consequences

- Positive: Codex's card shows OpenAI's live figure, wherever Codex was used.
- Positive: Claude Code's card follows its use within minutes, with no Claude Code credential read by Agentshed.
- Negative: Agentshed starts another application's process, online on the user's account, every 5 minutes or so
  while Claude Code is in use; the setting turns it off.
- Negative: finding that process runs the user's shell start-up files. Whatever can write those, or a folder `claude` is
  looked for in, though no launch input (ADR-0042), can have Agentshed start its program, whose access macOS may count as
  Agentshed's (not measured).
- Negative: Claude Code used on another device is not seen until it is next used on this machine, so the card can show more
  left than there is; the card gives the reading's age on hover (plan-usage::REQ-007).
- Negative: Agentshed reads and writes another application's credentials, Codex's; a write-back lost after a successful
  refresh would leave Codex to sign in again. Mitigation: the write-back of plan-usage::REQ-012.
- Negative: OpenAI does not document the usage endpoint and can change it without notice.
- Negative: the app makes a second kind of outbound request, to OpenAI on the user's account, at most once a minute; the
  setting turns it off.
- Negative: depends on Claude Code's `cachedUsageUtilization` key (read in 2.1.327) and on `claude -p /usage` refreshing it
  (measured on 2.1.346), neither documented; a change leaves the card stale or without its limit windows.
- Negative: not yet verified: how often the provider lets the usage be asked for before it refuses.
- Negative: not yet verified: that a Claude Code limit window starts timing at its first use after a reset, as
  plan-usage::REQ-005 assumes and Codex's weekly ones were seen to.
- Negative: a used-up Codex window shows 0 % left even while credits let Codex go on.
- Neutral: Grok's card shows no plan usage, as Grok records none.

## Sources

`~/research/agent-plan-usage/`: `local-sources.md` (2026-12-08), `network-sources.md` (2026-12-10: `openai/codex` at
`e03a0405`) and `claude-refresh.md` (2026-12-17: 9 h 49 min without a reading in steady use; the command took 2.3 s).
