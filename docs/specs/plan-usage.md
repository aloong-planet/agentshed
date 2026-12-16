# Plan usage

> Related: ADR-0059 (Claude Code's plan usage from the record its own command refreshes, Codex's from OpenAI) ·
> [agents-overview](agents-overview.md) (the side cards)

## Problem Statement

A user on a subscription plan runs into its limits: a limit window of a few hours and a weekly one, sometimes one per
model. How much of each is left, and when each resets, is shown only inside each agent, one at a time, when asked.

## Solution

The agents page's side cards show, for each side with plan usage, the plan's name and one
ring per limit window, its arc in the side's colour as long as the share left, with the time to its reset under it.
Claude Code's figures are what it last recorded on this machine, and Agentshed has Claude Code record them again after it
is used; Codex's are read from OpenAI with Codex's own sign-in, or taken from Codex's records when those are newer. Each of
the two can be turned off.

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
- plan-usage::REQ-001/AC-02: Codex's record. The reading is the `payload.rate_limits` of the `event_msg` of type `token_count`
  with the latest event time among all of Codex's rollouts — under `sessions` and `archived_sessions`, plain and cold
  — whose `limit_id` is `codex`, null or absent. Its limit windows are `primary` then `secondary`, each with
  `used_percent` (share used, can exceed 100), `window_minutes` and `resets_at` (epoch seconds, or null); one that is
  null or whose `window_minutes` is 0 is no limit window. The plan name is `plan_type` by the table under
  Implementation Decisions; the reading's time is the event's `timestamp`.
- plan-usage::REQ-001/AC-03: Grok and Antigravity show no plan usage, and nothing stands in its place.
- plan-usage::REQ-001/AC-04: The provider's Codex reading is the reply to plan-usage::REQ-011's request. Its limit
  windows are `rate_limit.primary_window` then `rate_limit.secondary_window`, each with `used_percent` (share used),
  `limit_window_seconds` (the length; divided by 60 it is the window's minutes, as `window_minutes` in
  plan-usage::REQ-001/AC-02) and `reset_at` (epoch seconds); one that is null or absent, or whose
  `limit_window_seconds` is 0, is no limit window, and a `reset_at` of 0, null or absent is no reset time. The plan
  name is `plan_type` by the same table as the record's; the reading's time is when the reply arrived.
- plan-usage::REQ-001/AC-05: The Codex card shows whichever of two readings has the later reading time: the latest
  provider reading — this run's, or the one the restored snapshot holds (plan-usage::REQ-010/AC-01) — and the latest
  record (plan-usage::REQ-001/AC-02), the provider's on equal times. The one shown is taken whole, plan name included.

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
- plan-usage::REQ-005/AC-02: Its tooltip says when it reset, that no use has been read since and so 100 % is left,
  that the next period starts with the next use, and how long ago the reading shown was taken, naming its source as
  plan-usage::REQ-007/AC-01 does.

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
  its reset as weekday, date and time with the countdown ("Resets Tuesday, Dec 15, 2:00 AM (in 6d 3h)"); and where the
  reading came from and how long ago: "Claude Code recorded this 3 min ago" for an agent's record, "Read from OpenAI
  3 min ago" for the provider's Codex reading.
- plan-usage::REQ-007/AC-02: The full names are "5-hour limit", "Weekly limit (all models)" and "<model> weekly limit";
  a limit window named by its group or surface (plan-usage::REQ-004/AC-01) keeps that name. Codex's 300 minutes is
  "5-hour limit" and its 10080 minutes "Weekly limit (all models)"; another length is its name
  (plan-usage::REQ-004/AC-02) followed by "limit" ("3-day limit"). Ages read "just now" under a minute, else in whole
  minutes, hours or days ("3 min ago", "2 h ago", "1 day ago").
- plan-usage::REQ-007/AC-03: A limit window with no reset time leaves out the reset line.
- plan-usage::REQ-007/AC-04: While OpenAI has refused Codex's sign-in for good (plan-usage::REQ-012/AC-03), each Codex
  ring's tooltip ends with "Sign in to Codex again to read its usage from OpenAI".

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
  and a scan's reading replaces the one shown; on the Codex card it does so under plan-usage::REQ-001/AC-05.
- plan-usage::REQ-009/AC-02: The labels, the not-started state and the tooltips' countdowns and ages follow the clock
  while the page shows, changing no more than a minute late.
- plan-usage::REQ-009/AC-03: Each scan also reads plan usage on its own, ahead of the scan's other work, and the cards
  show that reading as soon as it is read, without waiting for the scan. It replaces the plan usage shown only for a side
  it found plan usage for, on the Codex card under plan-usage::REQ-001/AC-05; the scan's own reading (plan-usage::REQ-009/AC-01) then replaces it. When nothing is shown
  yet (no saved snapshot and no scan finished), it is not shown.

### plan-usage::REQ-010 Plan usage before the first scan

- plan-usage::REQ-010/AC-01: Plan usage is part of the saved snapshot (agents-overview::REQ-001): restored, it shows
  before the first scan and is measured against the present clock.
- plan-usage::REQ-010/AC-02: The startup skeleton holds ring placeholders — two on the Claude Code card, one on the Codex
  card — and a placeholder for the line under them; their number is nominal, and the fill keeps the cards' height.

### plan-usage::REQ-011 Reading Codex's usage from OpenAI

- plan-usage::REQ-011/AC-01: With the setting on (plan-usage::REQ-013), each scan starts a read of Codex's usage from
  OpenAI beside its other work, unless one is under way or the last one started less than a minute before. The
  reading it gets is shown under plan-usage::REQ-001/AC-05 as soon as it arrives, without waiting for the scan.
- plan-usage::REQ-011/AC-02: The read is GET `https://chatgpt.com/backend-api/wham/usage` with the headers
  `Authorization: Bearer <tokens.access_token>`, `chatgpt-account-id: <tokens.account_id>`,
  `Accept: application/json` and Agentshed's own `User-Agent` naming Agentshed and its version; it goes through the
  system's proxy settings and gives up after 20 s.
- plan-usage::REQ-011/AC-03: The tokens are those of Codex's sign-in in `auth.json` in Codex's directory (the directory
  Agentshed reads Codex's sessions from), used only when that directory's `config.toml` has no
  `cli_auth_credentials_store` or has it as `file`, and `auth.json` holds `tokens` with an `access_token` and an
  `account_id`. Otherwise Codex counts as not signed in, and no request is made.
- plan-usage::REQ-011/AC-04: A reply with status 401 is followed by one refresh (plan-usage::REQ-012) and one more
  read with the new token, unless plan-usage::REQ-012/AC-01 says the sign-in is never refreshed.
- plan-usage::REQ-011/AC-05: Nothing from the reply but plan-usage::REQ-001/AC-04's fields is kept, shown or logged;
  no token is logged.

### plan-usage::REQ-012 Keeping Codex's sign-in current

- plan-usage::REQ-012/AC-01: Before a read, an access token whose `exp` (in the JWT's payload) is within five minutes
  of the present is refreshed first. A token whose `exp` cannot be read is used as it is. A sign-in whose `tokens` hold
  no `refresh_token` is never refreshed: its token is used until OpenAI answers 401, which ends the read, logged, with
  nothing new shown.
- plan-usage::REQ-012/AC-02: A refresh is POST JSON `{"grant_type": "refresh_token", "client_id": …,
  "refresh_token": <tokens.refresh_token>, "refresh_reason": …}` to `https://auth.openai.com/oauth/token`, with
  client id `app_EMoamEEZ73f0CkXaXp7hrann`; when `tokens.oauth_provenance` holds an `issuer` and a `client_id`, the
  endpoint is that issuer's `/oauth/token` and the client id is its. The reason is `proactive_expiry` before a read and
  `unauthorized_recovery` after a 401 (plan-usage::REQ-011/AC-04). It gives up after 45 s.
- plan-usage::REQ-012/AC-03: A refresh answered 401, 400 with the code `invalid_grant`, or with the code
  `refresh_token_expired`, `refresh_token_reused` or `refresh_token_invalidated` is refused for good: no further
  refresh or read is made until `auth.json` holds another refresh token or Agentshed is launched again. The code is the reply's `error` when a
  string, else `error.code`, else `code`. Any other failure is logged, and the next read tries again.
- plan-usage::REQ-012/AC-04: The tokens a refresh returns are written back to `auth.json` as Codex writes them: under an
  exclusive lock on `auth.lock` in Codex's directory (created if absent), `auth.json` is read again; unless it still
  holds the access and refresh tokens the refresh started from, nothing is written and the new tokens are used only
  for this read. Otherwise each returned `id_token`, `access_token` and `refresh_token` replaces its own, `last_refresh`
  is set to the present (RFC 3339, UTC), every other field is kept as it was, and the document is written to a new file
  readable by its owner only, beside `auth.json`, then renamed over it.
- plan-usage::REQ-012/AC-05: Quitting while a refresh is under way waits for its write-back, at most the refresh's
  timeout.

### plan-usage::REQ-013 The settings

- plan-usage::REQ-013/AC-01: Settings has a section "Plan usage" after the appearance section, one card with two rows,
  "Refresh Claude Code usage in the background" and then "Read Codex usage from OpenAI", each with the On/Off choice of the
  automatic update checks row. Under the card stand two lines, "Claude Code: runs its own usage command after you have
  used it; this uses none of your plan." and "Codex: uses its sign-in on this computer, and renews it as Codex does when it
  expires." The section follows the UI language.
- plan-usage::REQ-013/AC-02: Each setting is on in a fresh installation and survives a restart; an invalid stored value,
  or a file that does not parse, reads as on without disturbing any other preference. A preference file that exists and
  cannot be read makes both read as off.
- plan-usage::REQ-013/AC-03: With the Codex setting off, no request is made and `auth.json` is not read. A read already
  under way finishes and is used, and a reading already shown stays. Turning it on reads at the next scan.
- plan-usage::REQ-013/AC-04: With the Claude Code setting off, neither the user's shell nor Claude Code is started. A run
  already under way finishes and its reading is used, and a reading already shown stays. Turning it on counts from the next
  scan.

### plan-usage::REQ-014 Having Claude Code refresh its record

- plan-usage::REQ-014/AC-01: With the setting on (plan-usage::REQ-013), Agentshed runs Claude Code's usage command in the
  background once all of these hold: the Claude Code card has a plan name or a limit window; the last scan listed a Claude
  Code session with a time, and the latest such time is later than the reading's, when the reading has one; and 5 minutes
  have passed since the later of the reading's time and the last run's start. The first two are judged at the end
  of each scan; when only the 5 minutes are missing, the run starts when they are up. One run is under way at a time. A
  reading time later than the present counts as none.
- plan-usage::REQ-014/AC-02: After a run that brought no reading with another time, the 5 minutes of
  plan-usage::REQ-014/AC-01 double for each such run in a row, up to an hour, until a reading with another time is read.
- plan-usage::REQ-014/AC-03: The run is
  `claude -p /usage --output-format json --safe-mode --no-session-persistence --setting-sources user`, with nothing on its
  input and its output discarded, in Agentshed's own settings directory. One that takes longer than 60 s is
  stopped. Quitting Agentshed neither waits for it nor stops it.
- plan-usage::REQ-014/AC-04: Its environment is the one the user's login shell (the account's on this Mac, else
  `/bin/zsh`) sets up as an interactive login shell, asked before the first run and kept for the runs after it. The shell
  starts with a plain environment: the account's home, name and shell, the system's `PATH`
  (`/usr/bin:/bin:/usr/sbin:/sbin`) and, from Agentshed's own environment, nothing but the proxy variables (`HTTP_PROXY`,
  `HTTPS_PROXY`, `ALL_PROXY`, `NO_PROXY`, in capitals or small letters), with `DISABLE_AUTO_UPDATE=true`,
  `ZSH_TMUX_AUTOSTARTED=true` and `ZSH_TMUX_AUTOSTART=false` added for the shell alone, which keep oh-my-zsh from offering to
  update and from starting tmux; when the shell gives no environment within 10 s, the plain one stands in.
  `CLAUDE_CONFIG_DIR`, `CLAUDE_CODE_USE_BEDROCK`,
  `CLAUDE_CODE_USE_VERTEX`, `CLAUDE_CODE_USE_FOUNDRY`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_API_KEY`,
  `CLAUDE_CODE_OAUTH_TOKEN` and `ANTHROPIC_PROFILE` are taken out of it: the command must ask for the sign-in whose plan
  the card shows and record where plan-usage::REQ-001/AC-01 reads.
- plan-usage::REQ-014/AC-05: `claude` is the first executable file of that name in the environment's `PATH`, then in
  `~/.local/bin`, `~/.claude/local`, `/opt/homebrew/bin` and `/usr/local/bin`. When there is none, a line in the app's log
  says so and nothing is tried again until Agentshed is launched again.
- plan-usage::REQ-014/AC-06: When a run ends, Claude Code's record is read again (plan-usage::REQ-001/AC-01) and the card
  shows it at once, without waiting for a scan; a scan under way then does not put the earlier reading back
  (plan-usage::REQ-009/AC-01).

## Constraints

### plan-usage::CON-001 What may be fetched (direct acceptance)

Applies to: every reading of plan usage. The only requests Agentshed itself makes for it are plan-usage::REQ-011's read
and plan-usage::REQ-012's refresh, and the only file of an agent it writes is Codex's `auth.json` (with its `auth.lock`)
by plan-usage::REQ-012/AC-04. The only agent process it starts for it is plan-usage::REQ-014's, which makes its own
request and writes its own record; it reads none of Claude Code's credentials, and asks nothing for Grok or Antigravity
(ADR-0059).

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
- Claude Code's usage command exits 0 and prints the recorded figures when its query fails (offline, the sign-in expired,
  the provider refusing it), so only a reading with another time counts as a refresh: otherwise the card keeps the reading
  it has, a line in the app's log says that nothing newer was recorded, and plan-usage::REQ-014/AC-02 sets the next try.
  (Measured, 2.1.346.)
- A Claude Code older than 2.1.169 refuses `--safe-mode`: the run brings no reading, as above.
- The `claude` found earlier is gone, as after an upgrade to another folder: that run brings no reading, and the next one
  asks the shell and looks again (plan-usage::REQ-014/AC-04, AC-05).
- Claude Code used elsewhere, on another device or on the web: its use shows after the next run or the next reading Claude
  Code makes by itself.
- `~/.claude.json` also holds the account's e-mail and organisation: nothing but the keys plan-usage::REQ-001/AC-01
  names reaches the snapshot, and a log line names the problem, not the file's content.
- A Codex rollout that cannot be read or decompressed is passed over for the reading.
- Codex not signed in (plan-usage::REQ-011/AC-03), an API key among them: the card shows the record
  (plan-usage::REQ-001/AC-02), or nothing.
- `auth.json` or `config.toml` exists and cannot be read, or does not parse: no request and a line in the app's log;
  nothing is written.
- Offline, OpenAI unreachable, the 20 s timeout, a 429 or a 5xx reply: nothing new is shown, a line in the app's log
  names the status, and the next read tries again (plan-usage::REQ-011/AC-01).
- A reply that is not JSON or has no `rate_limit` object: no provider reading, logged. A reply from which neither a
  plan name nor a limit window comes: no provider reading. A `primary_window` or
  `secondary_window` that is neither null nor an object, or whose `used_percent` is no number, whose
  `limit_window_seconds` is not a whole number of minutes of 0 or more, or whose `reset_at` is neither null nor a
  number: that limit window is left out and logged; the other shows. A `plan_type` is read as the record's is.
- A second 401 after the refresh (plan-usage::REQ-011/AC-04): logged, nothing new shown, the next scan tries again.
- The write-back fails (the lock or the write): logged; `auth.json` is left as it was, this read uses the new tokens,
  and each later read tries the write-back again by plan-usage::REQ-012/AC-04 before anything else, until it is written
  or `auth.json` no longer holds the tokens the refresh started from.
- Codex used under several accounts on this machine: the account that made a record is not looked at.
- A Codex `plan_type` that is null or empty: the limit windows show without a plan name. One not in the table: the code
  shows as given. One that is no string: no plan name, and a line in the app's log.
- A Codex `primary` or `secondary` that is neither null nor an object, or whose `window_minutes` is not a number of 0
  or more (null included), whose `used_percent` is no number, or whose `resets_at` is neither null nor a number: that
  limit window is left out and logged; the other shows.
- No Codex rollout holds a rate-limit record: the Codex card shows the provider's reading (plan-usage::REQ-001/AC-05),
  else no plan usage.
- The reading ahead of the scan picks another Codex record than the scan's (a rollout whose modification time was set
  back past its records, the latest record in a cold rollout, or in a rollout with a line longer than the line limit
  before that record): its figure shows until the scan's reading replaces it.
- The reading ahead of the scan fails: it shows nothing and is logged; the scan's reading still comes.
- A reading older than its limit windows' resets, restored after the app was closed for a week: every limit window shows
  not started (plan-usage::REQ-005), until a newer reading comes.
- The plan name and the model names are agent data drawn as text: no markup, no link, no control.
- A side this build does not know carries plan usage in a saved copy: agents-overview::REQ-005 removes it with the
  side.

## Implementation Decisions

- **The snapshot's plan usage** is a record keyed by side, holding for a side with plan usage:

  | Field | Type | Meaning |
  |---|---|---|
  | `plan` | string, optional | The plan's display name |
  | `recordedAt` | epoch milliseconds, optional | The reading's time (plan-usage::REQ-001/AC-02, AC-04); present whenever `windows` is not empty, and on every Codex reading, a Codex reading saved without one being the earlier under plan-usage::REQ-001/AC-05; a saved display copy with windows and no time, or a time that is no number, is not restored |
  | `windows` | list | The limit windows, in order |
  | `windows[].kind` | `session` / `weekly_all` / `weekly_scoped` / `other` / `minutes` | How the limit window is named |
  | `windows[].name` | string, optional | The agent's model, surface or group name, for `weekly_scoped` and `other` |
  | `windows[].minutes` | number, optional | The limit window's length, for `minutes` (Codex) |
  | `windows[].usedPercent` | number | The share used as the agent gives it |
  | `windows[].resetsAt` | epoch milliseconds, optional | When the limit window resets |
  | `source` | `provider` / `record`, optional | Whether the reading came from the provider (plan-usage::REQ-001/AC-04) or an agent's record; absent reads as `record` |

  A display copy saved before the record existed restores with no plan usage on any side. The names and copy are made
  in the interface from these fields; no sentence crosses into the snapshot.
- **Codex plan names** (`plan_type` to display name, as Codex's own status line gives them): `free` Free, `go` Go,
  `plus` Plus, `pro` Pro 200, `prolite` Pro 100, `promax` Pro 500, `team` and `self_serve_business_usage_based`
  Business, `business` Enterprise, `self_serve_business_prolite` Business Premium, `enterprise_cbp_automation`
  Enterprise (Automation), `enterprise`, `ent26` and `enterprise_cbp_usage_based` Enterprise, `edu` Edu, `edu_plus` Edu
  Plus, `edu_pro` Edu Pro, `sci` Academic Researchers, `sci_plus` Academic Researchers Plus (`openai/codex` at
  `04710249`, `codex-rs/tui/src/subscription.rs`).
- **Claude Code's usage command**: `claude -p /usage` asks the provider for the usage and writes the cache of
  plan-usage::REQ-001/AC-01, answering from the cache when it is under a minute old; it runs no model turn and spends no
  tokens. `--safe-mode` keeps the user's hooks, plugins and MCP servers from starting and `--no-session-persistence` a
  session file from being written; the `env` of the user's Claude Code settings still applies. Safe mode still
  reads the settings in `.claude` of the directory it runs in and runs their `apiKeyHelper`, a command;
  `--setting-sources user` leaves those settings out. With `ANTHROPIC_API_KEY` set
  it asks for no plan usage. (Measured, 2.1.346.)
- **The Codex reading across scans**: the scan keeps, for each rollout, its latest rate-limit record with the results
  it keeps between scans, so an unchanged rollout is not read again for it.
- **The Codex reading ahead of the scan** (plan-usage::REQ-009/AC-03): the rollouts under `sessions` and
  `archived_sessions`, newest modification time first. Each plain rollout gives its last complete line that is an
  `event_msg` of type `token_count` with Codex's own `rate_limits` (plan-usage::REQ-001/AC-02) and a readable event time;
  the latest of these wins. A record is written no later than its rollout's modification time, so the read stops at the
  first rollout whose modification time is not later than the best event time found. A cold rollout is passed over, and
  a rollout gives none once its read meets a line longer than the line limit (token-stats A10).

## Out of Scope

- Plan usage for Grok and Antigravity: Grok records none, and no source for its usage was confirmed; Antigravity's,
  through agy's own usage query, is deferred (ADR-0059).
- Codex limits for a single model (`limit_id` other than `codex`, and the reply's `additional_rate_limits` and
  `code_review_rate_limit`): no form for them was confirmed.
- A refresh button: the readings follow use by themselves.
- Asking the provider for Claude Code's usage directly: Agentshed takes no Claude Code credential (ADR-0059).
- Notifications or alerts as a limit window runs low, and a history of readings.
- Plan usage anywhere but the agents page's side cards.
- Codex credits and spend controls: `credits` in the record and in the reply is a balance, not a limit window with a
  share used and a reset; a used-up limit window shows 0 % left even when credits remain.
- A Codex sign-in kept in the keychain (`cli_auth_credentials_store` `keyring` or `auto`): reading another
  application's keychain item, and refreshing a sign-in Codex keeps there, are not done.
