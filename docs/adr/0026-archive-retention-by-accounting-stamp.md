# ADR-0026: Archive retention by accounting stamp, liveness per (day, side)

- Status: Accepted (2026-12-28)

## Context

The archive (ADR-0007) must take a lower live figure for a past day when it comes from an accounting fix of ours, and
keep what it holds when the figure falls because the session files were rewritten, compacted or deleted; the figure
alone cannot tell the two apart. The sides are scanned together, so a day can be live for one side while another's
rows for it are gone. A past day's rows change rarely, the scan's own day's at every scan of an active session.

## Options

1. **Retain by accounting stamp, and under every stamp once retained; judge liveness per (day, side); keep superseded
   values; let a project's own page read the archive** — chosen.
2. A threshold on how far the live figure falls — rejected: a 30% fix and a 30% loss look the same, and nobody can
   justify the threshold itself.
3. Overwrite every live day with its live values, a day being live when any side has rows on it — rejected: one side's
   activity lets another side's vanished rows be replaced with nothing, and a loss is overwritten as a correction is.
4. Version every row on every change, the scan day included — rejected: hundreds of meaningless versions a day.
5. Dated backups of the whole archive file — rejected: nothing would show which day was altered, and recovery would be
   by hand.
6. Compare per (day, side, project) — rejected: a project whose rows move to a new key would be retained under the old
   key and accepted under the new one, counting the day twice.
7. Mark a retained day in the interface, showing its observed value — rejected: the marking, prototyped, was judged
   visually poor.
8. Accept every decrease under a new stamp — rejected: each release would re-apply a loss already retained once.
9. Let a new stamp lower a retained (day, side) once its live figure has moved — rejected: a further loss moves it as
   a correction does, and either replaces the whole day with what is left of it.
10. Leave the application version out of the stamp — rejected: the next change of the cache structure would still
    accept a further loss, and a change to how files are combined would need a version someone must remember to move.
11. Record the files each (day, side) was counted from, and retain when one is gone — rejected: pairs archived without
    that record need option 1 all the same.

## Decision

We adopt **option 1**.

- **Liveness is per (day, side)**: a side with no live rows on a day keeps its archived rows, whatever the other sides
  did.
- **Every row the archive holds carries its accounting stamp.** A past (day, side) whose live total is lower than the
  archive's is accepted only under a different stamp and only while it is not retained; otherwise the archive's rows
  are retained and the live total is recorded as the observed value. Increases are always accepted and end the
  retention, and the scan's own day is rewritten freely.
- **An accepted change to a past day keeps what it replaced** as a superseded value, with no cap.
- **Retention is accounting-only**: a retained day is drawn like any other, and the observed value is never shown. A
  project's own page reads the archive as the cross-project view does.
- **A repository script restores** past-day rows from a token store snapshot through the scan's own aggregation, as
  accepted changes under the current stamp. A day it raises is retained from then on.

## Consequences

- Positive: a past (day, side) cannot fall without a new stamp, nor under any once it is retained, and what an
  accepted fall replaced can be recovered. One side's loss does not touch another side's rows.
- Positive: under a new stamp, an accounting fix still corrects every past day not retained whose files remain.
- Negative: a fix of ours never lowers a retained day, which keeps the rules its rows were written under. A day
  retained while its files were whole can read too high, with nothing saying so.
- Negative: the archive's format carries a version, a stamp per (day, side) and a trail of superseded values.
- Negative: a decrease made by accounting code that moves neither version component is retained as a loss, so a
  developer needs the forced-accept override (token-stats C15).
- Negative: a partial loss in the same window as an application update is accepted as a correction for a day not
  retained before, recoverable only through the superseded values.
- Negative: the interface cannot tell a retained day from a live one, so the observed values in the file are the only
  trace of a retained loss.
- Neutral: the file grows as often as past days change (token-stats C13).

## Sources

Issue #161: on 2026-09-09 a Codex history migration rewrote 1329 of 1335 rollouts on one machine, and its live Codex
figures for the four weeks before fell to between 1% and 74% of their real values. The same machine's archive on
2026-12-28: under option 9, 21 retained Claude Code days had fallen by 15.8 billion tokens as more session files were
deleted. ADR-0007; token-stats sequence C, G6.
