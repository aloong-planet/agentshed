# Plan usage

> Related: ADR-0059 (plan usage from the agents' own records) · [agents-overview](agents-overview.md) (the side cards)

## Problem Statement

A user on a subscription plan runs into its limits: a limit window of a few hours and a weekly one, sometimes one per
model. How much of each is left, and when each resets, is shown only inside each agent, one at a time, when asked.

## Solution

The agents page's side cards show, for each side whose agent records it on this machine, the plan's name and one
ring per limit window, its arc in the side's colour as long as the share left, with the time to its reset under it. The figures are what the agent itself last recorded; Agentshed fetches nothing.

## Functional Requirements

### plan-usage::REQ-001 Where a side's plan usage comes from

- plan-usage::REQ-001/AC-01: Claude Code. The plan name is `oauthAccount.planDisplayName` in `~/.claude.json`. The limit
  windows are the entries of `cachedUsageUtilization.utilization.limits` in the same file, each with `kind`, `group`,
  `percent` (share used, 0–100), `resets_at` (an ISO 8601 time with its zone — `Z`, or `+00:00` after microseconds — or
  null) and a `scope` that is null or holds `model.display_name` or `surface.display_name`; the reading's time is
  `cachedUsageUtilization.fetchedAtMs`. A cache whose `limits` is absent or null but with `five_hour` or `seven_day`
  objects (`utilization`, `resets_at`) gives those, as kind `session` and `weekly_all`, and no limit window for one that
  is null. The limit windows show only when `cachedUsageUtilization.accountUuid` and `oauthAccount.accountUuid` are both
  present and equal.
- plan-usage::REQ-001/AC-02: Codex. The reading is the `payload.rate_limits` of the `event_msg` of type `token_count`
  with the latest event time among all of Codex's rollouts — under `sessions` and `archived_sessions`, plain and cold
  — whose `limit_id` is `codex`, null or absent. Its limit windows are `primary` then `secondary`, each with
  `used_percent` (share used, can exceed 100), `window_minutes` and `resets_at` (epoch seconds, or null); one that is
  null or whose `window_minutes` is 0 is no limit window. The plan name is `plan_type` by the table under
  Implementation Decisions; the reading's time is the event's `timestamp`.
- plan-usage::REQ-001/AC-03: Grok and Antigravity show no plan usage, and nothing stands in its place.

### plan-usage::REQ-002 The plan name in the badge row

- plan-usage::REQ-002/AC-01: The plan name follows the side's chip in the card's badge row, in the row's secondary text
  colour. Past 96 px it is cut with an ellipsis, and its tooltip gives it whole.
- plan-usage::REQ-002/AC-02: A side with a plan name and no limit windows shows the name alone; a side with limit
  windows and no plan name shows the limit windows alone.

### plan-usage::REQ-003 One ring per limit window

- plan-usage::REQ-003/AC-01: Each limit window is one ring, 28 px across, in the order the agent gives them (Claude
  Code's `limits` order; Codex's primary, then secondary). The rings stand in a row to the right of the card's three
  lines — the badge row, the figure and the project count — and the card keeps the height it has without them.
- plan-usage::REQ-003/AC-02: The ring is a track in the line colour with an arc over it in the side colour, from the
  top clockwise, as long as the share left: 100 minus the share used — a share used below 0 taken as 0 and above 100 as
  100 — rounded down to a whole percent. A used-up limit window is the track alone at 0 %, in no other colour.
- plan-usage::REQ-003/AC-03: The share left is written inside the ring as a whole percentage, in the appearance's text
  colour.
- plan-usage::REQ-003/AC-04: The limit window's name is written under its ring (plan-usage::REQ-004).
- plan-usage::REQ-003/AC-05: A side card with no limit windows keeps no room for them: it is as wide as its three
  lines.

### plan-usage::REQ-004 A limit window's name

- plan-usage::REQ-004/AC-01: Claude Code, by `kind`: `session` is "5-hour"; `weekly_all` is "Weekly"; `weekly_scoped`
  is the scope's model name as given (such as "Fable"). Another kind is named by its scope's model name, else its
  scope's surface name, else its `group`, each as given.
- plan-usage::REQ-004/AC-02: Codex, by `window_minutes`: 300 is "5-hour", 10080 is "Weekly"; another length is
  "N-day" when it is whole days, else "N-hour" when whole hours, else "N-min".
- plan-usage::REQ-004/AC-03: In Chinese the same names read as the dictionary gives them; a name taken from the agent
  is shown as given in every language.

### plan-usage::REQ-005 A limit window whose reset has passed

Applies to: a limit window whose reset time is at or before the present.

- plan-usage::REQ-005/AC-01: It counts as not started: its ring is full at 100 % and its label is "Not started". It
  does not get a new reset time.
- plan-usage::REQ-005/AC-02: Its tooltip says when it reset, that the agent has recorded no use since and so 100 % is
  left, that the next period starts with the next use, and how long ago the agent's last record was.

### plan-usage::REQ-006 When the limit windows reset

- plan-usage::REQ-006/AC-01: Each limit window's label is the time to its reset in its two largest units — "6d 3h" at
  one day or more, "2h 18m" at one hour or more, else "52m", a zero second unit left out and at least "1m", each rounded
  down — or "Not started" (plan-usage::REQ-005). In Chinese the units are the day, hour and minute characters, with no
  spaces.
- plan-usage::REQ-006/AC-02: When every limit window's label reads the same, one line under the row of rings says it:
  "Resets in 6d 3h", or "Starts with your next use" when they are all not started. Otherwise each ring carries its own
  label under its name.
- plan-usage::REQ-006/AC-03: The reset line, or the labels under the rings, sit on the project count's baseline.
- plan-usage::REQ-006/AC-04: A limit window with no reset time has no label; the limit windows then never share a line.

### plan-usage::REQ-007 The tooltip of a ring

- plan-usage::REQ-007/AC-01: A ring's tooltip gives, one per line: the limit window's full name with the share left and
  the share used ("Weekly limit (all models): 60% left (40% used)") — the agent's share used rounded up to a whole
  percent, below 0 taken as 0 as in plan-usage::REQ-003/AC-02, and above 100 not held at 100 ("0% left (101% used)");
  its reset as weekday, date and time with the countdown ("Resets Tuesday, Dec 15, 2:00 AM (in 6d 3h)"); and which agent
  recorded the reading and how long ago ("Claude Code recorded this 3 min ago").
- plan-usage::REQ-007/AC-02: The full names are "5-hour limit", "Weekly limit (all models)" and "<model> weekly limit";
  a limit window named by its group or surface (plan-usage::REQ-004/AC-01) keeps that name. Codex's 300 minutes is
  "5-hour limit" and its 10080 minutes "Weekly limit (all models)"; another length is its name
  (plan-usage::REQ-004/AC-02) followed by "limit" ("3-day limit"). Ages read "just now" under a minute, else in whole
  minutes, hours or days ("3 min ago", "2 h ago", "1 day ago").
- plan-usage::REQ-007/AC-03: A limit window with no reset time leaves out the reset line.

### plan-usage::REQ-008 The ring moves

- plan-usage::REQ-008/AC-01: Only the arc moves, as plan-usage::REQ-008/AC-02 says; otherwise the ring is still.
- plan-usage::REQ-008/AC-02: The first time a limit window's ring is drawn while the app runs — the agents page first
  opening, or the side's first reading arriving — its arc sweeps from full to the share left. A later reading moves
  the arc to the new share without starting from full, and so does a return to the agents page from another page:
  each ring is drawn at the share it last showed, and moves from there if the share has changed. A limit window not
  started is drawn full, with no sweep. A limit window is the same from one reading to the next when its kind and its
  model, surface or group name or its length are the same, wherever it stands in the list; one the earlier reading did
  not have is drawn for the first time.
- plan-usage::REQ-008/AC-03: Under the system's reduce-motion setting the ring does not move: no sweep from full, and
  a new share is drawn at once.

### plan-usage::REQ-009 Readings and the clock

- plan-usage::REQ-009/AC-01: Plan usage is read with every scan of the agents' data (the automatic rescans included),
  and a scan's reading replaces the one shown.
- plan-usage::REQ-009/AC-02: The labels, the not-started state and the tooltips' countdowns and ages follow the clock
  while the page shows, changing no more than a minute late.
- plan-usage::REQ-009/AC-03: Each scan also reads plan usage on its own, ahead of the scan's other work, and the cards
  show that reading as soon as it is read, without waiting for the scan. It replaces the plan usage shown only for a side
  it found plan usage for; the scan's own reading (plan-usage::REQ-009/AC-01) then replaces it. When nothing is shown
  yet (no saved snapshot and no scan finished), it is not shown.

### plan-usage::REQ-010 Plan usage before the first scan

- plan-usage::REQ-010/AC-01: Plan usage is part of the saved snapshot (agents-overview::REQ-001): restored, it shows
  before the first scan and is measured against the present clock.
- plan-usage::REQ-010/AC-02: The startup skeleton holds ring placeholders — two on the Claude Code card, one on the Codex
  card — and a placeholder for the line under them; their number is nominal, and the fill keeps the cards' height.

## Constraints

### plan-usage::CON-001 Nothing is fetched (direct acceptance)

Applies to: every reading of plan usage. Agentshed sends no request and starts no agent process to obtain it; it reads
only the agents' files (ADR-0059).

## Failure modes and boundaries

- Claude Code signed out, or used with an API key: no `oauthAccount` plan name and no cache, so no plan usage.
- `~/.claude.json` cannot be read or does not parse: the card shows the registry error (agents-overview A3), and no
  plan usage.
- A cache that is an object but belongs to another account than the one signed in (a switch of account since the last
  usage query), or whose account or the sign-in's is not named (plan-usage::REQ-001/AC-01): it is read no further, so a
  malformation inside it is not logged, and the plan name shows alone (plan-usage::REQ-002/AC-02) until Claude Code
  records a reading for the account signed in.
- The cache is no object, has no numeric `fetchedAtMs`, has a `utilization` that is no object, or has a `limits` that
  is neither a list nor null: no limit windows, a line in the app's log, and the other sides unaffected.
- A `limits` entry with no numeric `percent`, with a `kind` that is no string, of kind `weekly_scoped` with no model
  name, of another kind with no model, surface or group name, or with a `resets_at` of another form than
  plan-usage::REQ-001/AC-01 gives (a time without its zone included): the entry is left out and logged; the other
  entries show.
- A `five_hour` or `seven_day` value that is neither null nor an object with a numeric `utilization` and a `resets_at`
  of that form: that limit window is left out and logged.
- `~/.claude.json` also holds the account's e-mail and organisation: nothing but the keys plan-usage::REQ-001/AC-01
  names reaches the snapshot, and a log line names the problem, not the file's content.
- A Codex rollout that cannot be read or decompressed is passed over for the reading.
- Codex used under several accounts on this machine: the account that made a record is not looked at.
- A Codex `plan_type` that is null or empty: the limit windows show without a plan name. One not in the table: the code
  shows as given. One that is no string: no plan name, and a line in the app's log.
- A Codex `primary` or `secondary` that is neither null nor an object, or whose `window_minutes` is not a number of 0
  or more (null included), whose `used_percent` is no number, or whose `resets_at` is neither null nor a number: that
  limit window is left out and logged; the other shows.
- No Codex rollout holds a rate-limit record: no plan usage on the Codex card.
- The reading ahead of the scan picks another Codex record than the scan's (a rollout whose modification time was set
  back past its records, the latest record in a cold rollout, or in a rollout with a line longer than the line limit
  before that record): its figure shows until the scan's reading replaces it.
- The reading ahead of the scan fails: it shows nothing and is logged; the scan's reading still comes.
- A reading older than its limit windows' resets, restored after the app was closed for a week: every limit window shows
  not started (plan-usage::REQ-005), until the agent records again.
- The plan name and the model names are agent data drawn as text: no markup, no link, no control.
- A side this build does not know carries plan usage in a saved copy: agents-overview::REQ-005 removes it with the
  side.

## Implementation Decisions

- **The snapshot's plan usage** is a record keyed by side, holding for a side with plan usage:

  | Field | Type | Meaning |
  |---|---|---|
  | `plan` | string, optional | The plan's display name |
  | `recordedAt` | epoch milliseconds, optional | When the agent recorded the reading; present exactly when `windows` is not empty; a saved display copy breaking this is not restored |
  | `windows` | list | The limit windows, in order |
  | `windows[].kind` | `session` / `weekly_all` / `weekly_scoped` / `other` / `minutes` | How the limit window is named |
  | `windows[].name` | string, optional | The agent's model, surface or group name, for `weekly_scoped` and `other` |
  | `windows[].minutes` | number, optional | The limit window's length, for `minutes` (Codex) |
  | `windows[].usedPercent` | number | The share used as the agent gives it |
  | `windows[].resetsAt` | epoch milliseconds, optional | When the limit window resets |

  A display copy saved before the record existed restores with no plan usage on any side. The names and copy are made
  in the interface from these fields; no sentence crosses into the snapshot.
- **Codex plan names** (`plan_type` to display name, as Codex's own status line gives them): `free` Free, `go` Go,
  `plus` Plus, `pro` Pro 200, `prolite` Pro 100, `promax` Pro 500, `team` and `self_serve_business_usage_based`
  Business, `business` Enterprise, `self_serve_business_prolite` Business Premium, `enterprise_cbp_automation`
  Enterprise (Automation), `enterprise`, `ent26` and `enterprise_cbp_usage_based` Enterprise, `edu` Edu, `edu_plus` Edu
  Plus, `edu_pro` Edu Pro, `sci` Academic Researchers, `sci_plus` Academic Researchers Plus (`openai/codex` at
  `04710249`, `codex-rs/tui/src/subscription.rs`).
- **The Codex reading across scans**: the scan keeps, for each rollout, its latest rate-limit record with the results
  it keeps between scans, so an unchanged rollout is not read again for it.

- **The Codex reading ahead of the scan** (plan-usage::REQ-009/AC-03): the rollouts under `sessions` and
  `archived_sessions`, newest modification time first. Each plain rollout gives its last complete line that is an
  `event_msg` of type `token_count` with Codex's own `rate_limits` (plan-usage::REQ-001/AC-02) and a readable event time;
  the latest of these wins. A record is written no later than its rollout's modification time, so the read stops at the
  first rollout whose modification time is not later than the best event time found. A cold rollout is passed over, and
  a rollout gives none once its read meets a line longer than the line limit (token-stats A10).

## Out of Scope

- Plan usage for Grok and Antigravity: Grok records none; Antigravity's comes only from agy's own usage query, which
  reaches the network.
- Codex limits for a single model (`limit_id` other than `codex`): each is recorded only when that model is used, and
  no form for them was confirmed.
- A refresh button, or any fetch from the vendors (ADR-0059).
- Notifications or alerts as a limit window runs low, and a history of readings.
- Plan usage anywhere but the agents page's side cards.
- Codex credits and spend controls: the record's `credits` is a balance, not a limit window with a share used and a
  reset, and the record holds no spend control.
