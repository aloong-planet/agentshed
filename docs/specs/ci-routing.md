# CI routing

## Problem Statement

Without routing, every pull request pays for application tests and Electron E2E even when its changes
affect only documentation. Skipping the whole workflow would strand required checks, while accepting every
skipped job would hide failures in jobs that should have run. A test
command that runs only on a developer's machine, such as the development smoke run, raises the same
question before each delivery, and a second set of path rules would drift from the routing's.

## Solution

Classify a pull request's complete change set, run the application's checks when it is affected, and
report a stable CI gate. The same routing names the scope a test command that runs only locally depends on.

## Functional Requirements

### ci-routing::REQ-001 Select checks by impact

- ci-routing::REQ-001/AC-01: Changes confined to ordinary documentation, root READMEs, package READMEs
  or documentation prototypes skip the application tests and Electron E2E, while repository policy
  checks still run.
- ci-routing::REQ-001/AC-03: Application implementation, tests, build tooling and application-specific
  configuration run application checks and Electron E2E.
- ci-routing::REQ-001/AC-05: A change set that holds any path selecting the application selects it,
  whatever else the set holds. Shared dependency/tooling configuration, CI definitions, the routing/gate
  implementation and unknown paths select the application.
- ci-routing::REQ-001/AC-06: A default-branch push selects the application scope whatever it changed; only
  a pull request is routed by its changed paths.

### ci-routing::REQ-002 Classify the whole change set

- ci-routing::REQ-002/AC-01: A pull request compares its merge base with its head, including earlier
  commits in the same pull request.
- ci-routing::REQ-002/AC-02: Deletions and both sides of a move participate. Whitespace and newlines in
  filenames do not split or discard paths, and large diffs are not restricted to an API's file limit.
- ci-routing::REQ-002/AC-03: An unsupported event fails classification, and so do a pull request's
  missing commits, failed Git operations or malformed input.
- ci-routing::REQ-002/AC-04: Classification exposes explicit boolean strings and a readable explanation
  of the selected scope, including unknown-path fallback.

### ci-routing::REQ-003 Report a reliable stable gate

- ci-routing::REQ-003/AC-01: The gate waits for classification, repository policy and every application job,
  and evaluates their results even after an upstream failure or skip.
- ci-routing::REQ-003/AC-02: Classification and repository policy must succeed. Classification outputs
  must be exactly the strings true or false; missing or malformed outputs fail the gate.
- ci-routing::REQ-003/AC-03: A selected application job must succeed. Failure, cancellation, missing results
  or an unexpected skip fail the gate. An unselected job may succeed or be skipped, but may not fail.
- ci-routing::REQ-003/AC-04: A selected application job that runs on several machines succeeds only when it
  succeeds on every one of them.

### ci-routing::REQ-004 Preserve the verification boundary

- ci-routing::REQ-004/AC-01: Application checks keep typechecking, the full lint, unit and script tests,
  copy checks, and the build performed by Electron E2E.
- ci-routing::REQ-004/AC-02: Repository language, raw-NUL and shared-piece/document/prototype checks
  remain unconditional. The full local verification command remains available.
- ci-routing::REQ-004/AC-03: Pull request and default-branch push triggers, cancellation of obsolete
  runs, the separate message-language workflow and release triggers retain their existing behavior.
- ci-routing::REQ-004/AC-04: The online ruleset requires `CI gate` and
  `message language (PR title, body, commits)`, with no legacy forwarding check or independently
  required application job. Removing the compatibility job follows successful verification of the gate
  and the online ruleset switch; opening an implementation PR alone does not change that ruleset.
- ci-routing::REQ-004/AC-05: Electron E2E is divided between machines that run at the same time, and every
  case runs on exactly one of them.
- ci-routing::REQ-004/AC-06: A machine whose E2E cases fail leaves the others running, and its report is kept
  separately from theirs.

### ci-routing::REQ-005 Name the scope a local command depends on

- ci-routing::REQ-005/AC-01: Called with `--local-command <command>`, the routing writes the lines it
  writes without arguments and then, when `<command>` equals a declared command character for
  character, one more line `local-scope=<scope>`, naming the scope whose selection means that command
  needs a local run. Any other command adds no line.
- ci-routing::REQ-005/AC-02: Called without arguments, as CI calls it, the routing writes no
  `local-scope` line. Any other argument list fails classification, and no output is written: an
  argument other than `--local-command`, `--local-command` with no command or an empty one, or anything
  after the command.
- ci-routing::REQ-005/AC-03: `pnpm smoke` is declared under the smoke scope: its line is
  `local-scope=smoke`.
- ci-routing::REQ-005/AC-04: Every tracked file that `pnpm smoke` reads selects the smoke scope, the
  renderer's stylesheets apart.
- ci-routing::REQ-005/AC-05: The smoke scope is selected whenever the application scope is, except for a
  pull request in which every path selecting the application is a stylesheet (`.css`) of the renderer. No CI
  job depends on the smoke scope.

## Failure modes and boundaries

- A code change followed by a documentation-only commit in the same pull request still selects
  application checks (ci-routing::REQ-002/AC-01).
- Moving code into documentation still selects the application scope; deleting the last source
  file does not turn the change into an empty set (ci-routing::REQ-002/AC-02).
- Markdown used as application content or a fixture stays in the application's scope rather than
  receiving a repository-wide extension exemption (ci-routing::REQ-001/AC-03).
- A new directory is reported and selects the application scope rather than silently joining documentation
  (ci-routing::REQ-001/AC-05).
- A missing merge base, truncated/failed Git output, or absent classification output cannot turn into
  a green documentation-only result (ci-routing::REQ-002/AC-03; ci-routing::REQ-003/AC-02).
- A failed, cancelled or unexpectedly skipped selected job cannot make the final check pass by
  dependency skipping (ci-routing::REQ-003/AC-01 and ci-routing::REQ-003/AC-03).
- A pull request with a valid empty diff still runs policy checks and produces a gate result
  (ci-routing::REQ-004/AC-02).
- Editing only PR metadata retains the separate message-language recheck; it does not launch application
  tests (ci-routing::REQ-004/AC-03).
- An application merge followed, before its default-branch run finishes, by a documentation-only merge:
  the newer push cancels the unfinished run, and its own run checks the application, so the application
  change is still checked on the default branch. The same holds for any number of merges in a row: the
  last run checks the application (ci-routing::REQ-001/AC-06; ci-routing::REQ-004/AC-03).
- A default-branch run that failed is not hidden by the next merge: that push runs the application checks
  again, whatever it changed (ci-routing::REQ-001/AC-06).
- A default-branch push reads no comparison, so a push with no changed files, or one whose earlier commit
  cannot be read, still runs the application checks rather than failing or selecting none
  (ci-routing::REQ-001/AC-06).

## Implementation Decisions

For a pull request, use a complete local Git comparison with NUL-delimited paths and rename detection
disabled; a push reads no comparison. A default-branch push selects the application scope because a newer push
cancels the unfinished run on the same branch (ci-routing::REQ-004/AC-03): each run has to cover what
the run it cancels would have checked. Do not introduce another dependency or a privileged
pull-request event to classify changes.

## Out of Scope

Zero Actions runs for documentation, selecting checks by changed paths on a default-branch push,
business-module-level test selection, merge queue enablement,
Cloudflare account changes, release behavior changes, and automatic PR merging.
