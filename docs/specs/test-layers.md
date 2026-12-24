# Test layers

> Related: ADR-0038 (test layers, rendering branch tests) · ADR-0041 (which e2e file a case goes in)

## Problem Statement

Whoever writes a test here, usually an agent, needs a rule for which layer it belongs at. Without
one the e2e suite becomes the UI's only automated coverage and nothing bounds what goes into it.
Without a rule for which of its files a case goes in, one file takes most of them, and a case that
goes elsewhere brings its own copy of the helpers.

## Solution

ADR-0038 decides what e2e is for and what it admits. A component-test layer that takes cases from e2e
is not adopted for renderer behaviour (see Out of Scope). ADR-0038 also admits component tests for one
narrow case, the rendering branches nothing else checks. ADR-0041 decides which e2e file a case goes in
and where a helper lives.

## User Stories

### test-layers::US-001 Knowing where a new test goes

As someone writing a test for a behaviour, I want one place that says which layer admits it, so that I
do not default to appending to the largest e2e file.

- test-layers::US-001/AC-01: ADR-0038 names the seams and says what e2e admits: wiring, the application's
  lifecycle, reacting to files, real layout and paint, and one case per page through the real chain.
- test-layers::US-001/AC-02: The two-seam decision ADR-0038 replaced is one of its rejected options, and its
  old number is listed under the ADR index's Retired numbers.
- test-layers::US-001/AC-03: No spec and no source comment cites a number retired into ADR-0038.

### test-layers::US-002 A rendering branch fails a test when broken

As someone changing the session page, I want the branches it takes on less common data to fail a test when I
break them, so that a wrong row or banner on those sessions does not reach anyone unnoticed.

- test-layers::US-002/AC-01: A question whose turn dispatched no subagent shows no subagent count and nothing in
  its place, while one that dispatched some shows the count.
- test-layers::US-002/AC-02: A question with no timestamp shows a dash where its time would be.
- test-layers::US-002/AC-03: A Claude session with no branch points has no banner, while one with branch points
  says how many.
- test-layers::US-002/AC-04: In a session listed flat because a question has no timestamp, newest first, expanding
  a row shows that row's turn.
- test-layers::US-002/AC-05: A tool whose recorded output is empty shows an empty output, and one with no recorded
  output says so.

### test-layers::US-003 Knowing which e2e file a case goes in

As someone writing an e2e case, I want one rule for where it goes and where its helpers live, so that a feature's
cases stay together and helpers are not copied.

- test-layers::US-003/AC-01: A case goes in the file named after the `docs/specs/` document whose rule it asserts,
  and that file is created if it does not exist yet.
- test-layers::US-003/AC-02: A case that moves between pages only to reach what it asserts goes with the feature it
  asserts on.
- test-layers::US-003/AC-03: A case whose rule is the move itself goes with the spec that states that rule, wherever
  the move starts.
- test-layers::US-003/AC-04: Where two specs each state part of a behaviour, each part's assertions go with their own
  spec.
- test-layers::US-003/AC-05: A case about how the application starts, refreshes or keeps its cache, rather than what
  a feature shows, goes in the one lifecycle file.
- test-layers::US-003/AC-06: A helper that cases of two or more features use lives in `e2e/support/`, and one that a
  single feature uses stays in that feature's file.
- test-layers::US-003/AC-07: A helper needed in a second file moves to `e2e/support/` and is not copied.
- test-layers::US-003/AC-08: A file is split only where part of it is a sub-topic that stands alone, and the new file's
  name starts with the feature's slug. Size alone is no reason.

### test-layers::US-004 One way to start the app in e2e

As someone writing an e2e case, I want one function that starts the app, so that its pinned environment and the watch
on the main process's errors do not depend on what I copied.

- test-layers::US-004/AC-01: Under `e2e/`, one file in `e2e/support/` holds the only import of Playwright's Electron
  launcher, and lint fails on a static import of it anywhere else there.
- test-layers::US-004/AC-02: Every start gets the case's own home and user data, a window that takes no foreground, and
  English pinned, and a case can add or replace an environment value.
- test-layers::US-004/AC-03: Every start collects what the main process reports through one pattern.
- test-layers::US-004/AC-04: A case whose start reports to its file's check fails when its main process reported an
  error the case did not allow.
- test-layers::US-004/AC-05: A case fails too when nothing reports an error it allowed, each allowance being judged by
  itself.

## Quality Requirements

### test-layers::QR-002 The cost of the gap tests

Scope: the component tests ADR-0038 admits, measured on one machine.

- test-layers::QR-002/AC-01: Each behaviour in test-layers::US-002, broken on purpose, fails the test naming it and
  no other, with the suite green before and after.
- test-layers::QR-002/AC-02: `vitest run` on the file takes under 2 s, by the median of 20 runs.
- test-layers::QR-002/AC-03: 20 consecutive runs without a failure.
- test-layers::QR-002/AC-04: The tests and their harness hold no more than 186 lines.

## Constraints

### test-layers::CON-005 Tests only (direct acceptance)

Scope: the gap tests. No shipped file changes, and no e2e case is moved, edited or removed.

### test-layers::CON-006 Moving a case only moves it (direct acceptance)

Scope: moving e2e cases and helpers to meet ADR-0041. `playwright test --list` names the same cases before and after,
and the text of each case and helper is unchanged, apart from `export`, import lines, comments that name the old
location and these exceptions:

- Two helpers that land in one file under one name. Copies that differ only in a temporary directory's name, in their
  options or in the names of their own parameters become one, which keeps one copy's parameter names, and helpers that
  do different things take distinct names, at their call sites too.
- A helper that reads a variable of the case that defined it, such as the case's window, takes that variable as a
  parameter when it moves, and a call to it changes only by passing that variable.
- A helper that moves into `e2e/support/` may take a name that says what it finds or does, at its call sites too.

## Failure modes and boundaries

- **A behaviour needs only the DOM and no pure function can be extracted from it.** A branch in what a component
  renders, chosen by the shape of the data, goes to a component test under ADR-0038. Anything else is written at
  e2e, as ADR-0038's consequences say. Extracting a pure function comes first where one exists.
- **A shape no provider produces.** Not tested, though the validators accept it: a sub block with inner steps, and
  a Codex page marked stripped with no parent file.
- **A derivation in new code.** Kept in a pure function and unit tested, under ADR-0038. The branches in
  test-layers::US-002 are an existing gap, tested without changing shipped code.
- **A behaviour across several interactions.** Stays in e2e.
- **An existing case fails the criterion.** ADR-0038 moves no existing case by itself, so that case is not a
  defect.
- **One case proves wiring and also asserts details.** It belongs in e2e for the wiring. Details a pure function
  or the data layer can hold go there.
- **A behaviour seen on one page and ruled by another's spec.** The rule decides, not the page: leaving the Projects
  dimension for settings and coming back keeps the selection under project-detail's rule, so that assertion belongs there.
- **A case that names no spec identifier.** Most do not. It is placed by reading what it asserts, and two authors can
  reasonably differ. Nothing checks the placement; review does.
- **A case asserting several features' rules.** When moved, it goes with its main assertion and is not split, under
  test-layers::CON-006.
- **A skip or hook at the top of a file being folded.** It would reach every case in the new file, so a skip goes in an
  untitled `test.describe` with its own cases, which leaves their names as they were.
- **A rule no spec states.** The rule goes into the spec first, and that spec then gives the case its file.
- **A first case for a feature with no document.** The document comes with the feature, so the case takes its slug.
- **A test of the e2e harness itself.** It is no feature's, and stays beside what it tests.
- **A new case for a feature whose older cases still sit in another file.** It goes in the feature's own file under
  test-layers::US-003/AC-01, and the older cases join it when they are moved.
- **A file that keeps growing.** Nothing stops it. It is split only under test-layers::US-003/AC-08.
- **A case that provokes a main-process error on purpose.** It allows that error by pattern. The check then fails only
  on the others, and on the pattern if nothing matched it.
- **An error reported after a case's last step.** The check runs after the case, once its app has closed, so it counts.
- **Several reports in one chunk of stderr.** Each line is judged by itself, so an allowed report does not carry another
  one through.
- **An import lint cannot see.** A dynamic import under `e2e/`, or a script outside it, is not caught, and such a start
  would have to pin its own environment.
- **A launch that exits before any window.** Playwright cannot drive it, so the case spawns the binary itself and is
  outside test-layers::US-004/AC-01.
- **A case with no check of its own, whose start does not report to a file's check.** Not covered by
  test-layers::US-004/AC-04. An error its main process reports fails nothing. Such cases came from the files that check
  case by case; the cases from the files with no check at all do report. Reporting would edit a case's text, so moving
  a case does not add it.

## Testing Decisions

Seams are ADR-0038's: the data layer, the contract, and e2e, with pure functions of the renderer unit tested.
Component tests, which ADR-0038 admits for rendering branches only, stand on the renderer's boundary to the main
process. A case's figures there are chosen to differ from anything that could stand in for them: an index, a
position, another count.

## Out of Scope

- **A component-test layer that takes cases from e2e: not adopted.** A pilot that mounted the real component tree
  over a fake `window.agentshed` whose payloads pass the real contract caught the same injected
  renderer bugs as the e2e cases it replaced and ran stably, but failed its time and line-count
  criteria: the criteria were a run time within one fifth of the e2e time replaced and no more
  lines of tests and harness than the e2e replaced; the pilot ran over both limits.

  Reopened by a decision that sets new criteria, because most of the time and much of the lines are
  one-time costs (the jsdom start and the harness) rather than per case. The rendering-branch tests
  ADR-0038 admits do not reopen it: they move no e2e case.
- Moving existing e2e cases to meet ADR-0038.
- A cap or budget on the size of test files: rejected under ADR-0041.
- Real-browser component tests.
- Running several e2e cases at once on one machine, and the cases that have failed repeatedly in CI.

## Further Notes

The thresholds in test-layers::QR-002 guard against drift and prove nothing about the approach.
