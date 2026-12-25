# Operation timings

> Related: ADR-0042 (a packaged build refuses every launch input outside an allow-list)

## Problem Statement

Someone who finds the app slow has an impression and no figures: which operation it was, what the wait was made of, and
whether it is getting longer cannot be told by eye. An installed copy cannot be watched from outside either (ADR-0042).

## Solution

A user who wants figures turns on a record. The app then writes down, in files of its own on that machine, how long the
operations they wait for took and when each passed its steps.

## User Stories

### operation-timings::US-001 Keep figures of what I wait for

As a user who finds the app slow at times, I want it to write down how long the operations I wait for took and when each
passed its steps, so that real use shows which step to look at.

- operation-timings::US-001/AC-01: With a folder named `timings` in the settings directory when the app starts, each
  operation of operation-timings::REQ-001 adds one line to a file in that folder when it ends.
- operation-timings::US-001/AC-02: With no such folder when the app starts, nothing is recorded for that run, and the app
  makes neither the folder nor a file.
- operation-timings::US-001/AC-03: A folder made while the app runs counts from the next start. When the folder is gone as a
  line is to be added, the recording ends until the next start, and the folder is not made again.

## Functional Requirements

### operation-timings::REQ-001 The operations and their moments

A line holds an operation's name, when it started, when it ended, and the moments it passed in between, by the names below;
a moment that did not come is left out. *Drawn* means that the window has drawn a frame showing it. An operation that a
click or a key begins starts at the time the system gives that input.

- operation-timings::REQ-001/AC-01: `launch` runs from the creation of the app's process until the figures of the run's
  first scan are drawn. Its moments: `ready`, the app begins its own work; `first-frame`, the window's first frame is drawn;
  `saved-shown`, the figures an earlier run saved are drawn; and the scan's (operation-timings::REQ-001/AC-10).
- operation-timings::REQ-001/AC-02: `refresh` runs from the start of a scan after the first until that scan's figures are
  drawn. Its moments: the scan's, except `scan-started`; and `in-view` (operation-timings::REQ-001/AC-03), when it comes
  after the figures have reached the window.
- operation-timings::REQ-001/AC-03: `return` runs from the window's getting the focus back, having lost it, until the next
  frame is drawn. Its moments: `noticed`, the page learns of the focus; and `in-view`, the window comes into view, having
  been hidden, minimised or covered entirely.
- operation-timings::REQ-001/AC-04: `search-project` runs from the last change to the keyword, or to what is searched, on a
  project's Sessions tab until the results, or that there are none, are drawn. Its moments: the request's
  (operation-timings::REQ-002).
- operation-timings::REQ-001/AC-05: `search-all` runs from the last change to the keyword on the search page until the
  results, or that there are none, are drawn. Its moments: the request's.
- operation-timings::REQ-001/AC-06: `fold` runs from the input that folds or unfolds what the page already holds until the
  change is drawn: on the search page one project's results or all of them, on a session's page one day, all days, or a
  question that was open. It has no moments.
- operation-timings::REQ-001/AC-07: `open-turn` runs from the input that opens a question on a session's page until its turn
  is drawn. Its moments: the request's.
- operation-timings::REQ-001/AC-08: `open-project` runs from the selection of a project in the list until its page is drawn
  with its content. Its moments: the request's.
- operation-timings::REQ-001/AC-09: `open-session` runs from the input that opens a session, in a list, a search hit or
  another session, until its page is drawn with its content. Its moments: the request's.
- operation-timings::REQ-001/AC-10: The scan's moments are `scan-started`; `usage-read`, plan usage has been read ahead of
  the scan's figures ([plan-usage::REQ-009/AC-03](plan-usage.md)); `scan-read`, the scan has its figures; `scan-sent`, they
  have been sent to the window; and `scan-received`, they have reached it.

### operation-timings::REQ-002 The request's moments (direct acceptance)

An operation that waits for content its page does not hold carries four moments: `requested`, the page asks for it;
`handling`, the app starts on the request; `handled`, the answer is ready; and `received`, the answer has reached the page.
All four are recorded when the page asked and was answered between the operation's start and its end, and none otherwise.

### operation-timings::REQ-003 What is not recorded

- operation-timings::REQ-003/AC-01: An operation that a click or a key begins is not recorded once another key or pointer
  button is pressed before it ends.
- operation-timings::REQ-003/AC-02: No operation is recorded during which the computer slept. Nor is one during which the
  window was hidden, minimised or covered entirely, except a `return`, and a `refresh` under
  operation-timings::REQ-003/AC-07.
- operation-timings::REQ-003/AC-03: An operation that ends in a failure is not recorded, nor is the `launch` of a run whose
  first scan fails; the scans after that one are recorded as `refresh`.
- operation-timings::REQ-003/AC-04: A `return` is not recorded once the window loses the focus again before it ends.
- operation-timings::REQ-003/AC-05: Selecting the project, or opening the session, whose page is the next to be drawn begins
  no operation. Done before that page's content is on the page, it is also not another press under
  operation-timings::REQ-003/AC-01 for the operation waiting for that page.
- operation-timings::REQ-003/AC-06: A scan leaves no line when its figures reach the window while it shows the search page or
  the settings page, or when the window is reloaded after the scan has begun and before they are drawn.
- operation-timings::REQ-003/AC-07: A `refresh` during which the window comes into view is recorded when the window has the
  focus from the start of the scan until the figures are drawn.

### operation-timings::REQ-004 The files

- operation-timings::REQ-004/AC-01: A line goes into the file `<YYYY-MM-DD>.jsonl`, named for the day in UTC on which it is
  written.
- operation-timings::REQ-004/AC-02: When a run starts recording and with each line it adds, files named for a day more than
  14 days before the current one in UTC are deleted, and then the oldest until the rest hold 20 MiB (20,971,520 bytes) or
  less.
- operation-timings::REQ-004/AC-03: Anything in the folder that is not a file named that way is neither counted nor deleted.

## Constraints

### operation-timings::CON-001 Names and times only (direct acceptance)

Applies to: every line. A line holds nothing but the names given in this spec, times, random identifiers, and the app's name
and version: never a path, a project's or session's name, a keyword, any content or the text of an error.

### operation-timings::CON-002 Installed copies only (direct acceptance)

Applies to: the whole record. A development run records nothing, with the folder or without it.

## Failure modes and boundaries

- When a line cannot be written or an old file cannot be deleted, the folder read-only or the disk full, the recording ends
  as it does when the folder is gone (operation-timings::US-001/AC-03). The app's log says so once and the user is not told.
- Something named `timings` that is not a folder counts as no folder, and so does a link to a folder.
- When the system does not give the time the process was created, the run's first scan is recorded neither as `launch` nor as
  `refresh`.
- An operation that would end before it started, because the clock was set back, is not recorded.

## Implementation Decisions

- **A line** is one `TracesData` message of the OpenTelemetry protocol in its JSON encoding, holding one span, and the file
  is one its file exporter could have written: UTF-8, a line feed after each line. The app never reads a line back, whichever
  version wrote it.

  | Field | Type | Holds |
  |---|---|---|
  | `resourceSpans[0].resource.attributes` | list of `{key, value: {stringValue}}` | `service.name`: `agentshed`; `service.version`: the app's version |
  | `resourceSpans[0].scopeSpans[0].scope.name` | string | `agentshed` |
  | `resourceSpans[0].scopeSpans[0].spans[0]` | object | The operation, in the fields below |
  | `traceId` | 32 hexadecimal digits | Random, a new one for each line |
  | `spanId` | 16 hexadecimal digits | Random |
  | `name` | string | The operation's name |
  | `kind` | number | `1` |
  | `startTimeUnixNano`, `endTimeUnixNano` | decimal string | Nanoseconds since 1970 in UTC, to the millisecond |
  | `events` | list of `{timeUnixNano, name}` | The moments, in order of time |

## Out of Scope

- A switch or a view of the figures in the interface: the figures are for finding out why the app is slow, which is done
  outside it.
- Sending the figures anywhere.
- Operations not named in operation-timings::REQ-001.
