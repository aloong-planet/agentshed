# Electron security checklist · this project's status ledger

An **item-by-item ruling** against Electron's official "Checklist: Security recommendations"
(20 items). The checklist itself and the criteria live in the `electron-scaffold` skill's
`electron-security.md`; this file records only **what this project does, where, and how it is
verified**.

- Full pass date: **2026-08-02** (Electron 43.2.0)
- Partial re-pass: **2026-10-14**, for app updates (ADR-0032) — the main process's first outbound request
  and two new IPC channels; items 1, 7, 17 and 20 re-checked
- Partial re-pass: **2026-11-05**, for launch inputs (ADR-0042) — item 21 added
- Partial re-pass: **2026-11-06**, item 21 again (ADR-0042 amended): a switch after whitespace got past the guard of
  v0.1.0-beta.7, so arguments are now compared as given
- Partial re-pass: **2026-11-20**, item 22 added: a page could name any directory as the target of a skill install or
  uninstall, the global library included
- Partial re-pass: **2026-11-21**, item 22 again, and item 17 for one new IPC channel: an install or uninstall into a
  listed project could still land in a global library, through a project that is the home directory, lies inside a
  library or has a skills directory leading into one
- Partial re-pass: **2026-11-21**, items 17 and 22 again (#405): each IPC channel's argument check and admission moved
  out of `index.ts` into `ipc-guards.ts`, and the `handle()` wrapper now takes the channel's guard; every request is
  refused or admitted as before
- Partial re-pass: **2026-11-21**, items 23 to 27 added (#515): no item covered the guards that decide which files and
  directories a page may have the main process read, or show in Finder, and item 27 records that a project's directory
  has no such guard
- Partial re-pass: **2026-11-21**, item 19 (#404): every packaging now reads the built app's fuses back and fails on one
  that differs from `electronFuses`; the hand-run `scripts/check-fuses.mjs`, which no packaging ran, is gone
- Partial re-pass: **2026-11-21**, item 27 guarded (#526): a project's detail is read, and a project counts as opened,
  only for a directory the snapshot lists; item 25 follows
- Partial re-pass: **2026-11-21**, item 26 (#527): the decision of where a skill package is listed from is a pure
  function taking its disk probes, and the handler passes the real ones; every package is admitted or refused as before
- Partial re-pass: **2026-11-21**, item 17 (#520): `pnpm lint` now fails on the forms typecheck let through, a
  registration that skips the `handle()` wrapper, an admission or bad-args check in `index.ts` and a cast to `Guard`
  outside `ipc-guards.ts`; every request is refused or admitted as before
- Partial re-pass: **2026-11-21**, item 21 again (#530): `--type=relauncher --- <program>`, read by Chromium before any
  JavaScript, was measured to run the program past the guard; it is attributed to the caller or the program itself, not
  the signed app, so it gains none of the app's granted permissions, and is an accepted trade-off, so item 21 is now ⚠️
- Partial re-pass: **2026-11-21**, item 25 (#521): both retirement passes judge each registration by its owner, so one
  restored without its saved read goes by the same rules; a scan judges plugin listings once the pages it retires are
  gone, whatever order they were made in, and retires an owner it cannot read; the package listing's guard passes on
  only the path its scope takes, so every listing's key is one the passes read; the registry's unit tests send each other
  spelling of a registered path
- Partial re-pass: **2026-11-22**, item 17 (#538): every guard returns a value built from what it checked;
  `searchSessionsArgs` and `uninstallSkillArgs` no longer pass the page's object on, and `installSkillArgs` checks and
  passes on its own copy of the sides list, refusing one with a hole or longer than the number of sides; the preference
  setters' pass-through is the one exception; every request the app makes is admitted as before
- Partial re-pass: **2026-12-10**, for Codex's plan usage from OpenAI (ADR-0059) — the main process's second kind of
  outbound request, two new IPC channels and one event; items 1, 7, 17 and 20 re-checked. 1: both requests go over
  HTTPS from the main process through Electron's `net.fetch`; the token endpoint follows `oauth_provenance.issuer` in
  Codex's own `auth.json` as Codex does, a file only its owner can write; the two `AGENTSHED_` URL seams are refused by
  a packaged build (item 21). 7: the CSP is unchanged, the renderer makes neither request. 17: `setCodexUsageOnline`
  goes through `checkedByPrefsHandlers` like the other preference setters and `getCodexSignInRefused` through `noArgs`.
  20: the preload's listener for the refusal event discards `IpcRendererEvent` and checks the value is a boolean
- Partial re-pass: **2026-12-15**, item 28 added, and items 17 and 24 for one new IPC channel: a project page has the
  system open the project's directory, the first path a page gives that the app hands to `shell.openPath`
- Partial re-pass: **2026-12-17**, for the refresh of Claude Code's plan usage (ADR-0059, plan-usage::REQ-014) — the first
  processes the main process starts: the user's shell, asked for its environment, and the `claude` it finds; items 1, 17
  and 21 re-checked. Both are started by file with a fixed argument list, the shell's one command line holding nothing but
  a random mark, so no text from the page, a project or an agent's file reaches either; the shell and
  the home are the account record's and `claude` comes from that shell's `PATH` or a fixed folder. Of Agentshed's own
  environment only the proxy variables reach them, and `claude` reads no settings of the directory it runs in, which
  `--user-data-dir` can name, so no launch input chooses a program. A program that can write the user's start-up files or
  those folders can still have Agentshed start what it put there (ADR-0059, Consequences). 1:
  Agentshed itself makes no new request. 17: `setClaudeUsageRefresh` goes through `checkedByPrefsHandlers` like the other
  preference setters. 21: the seam naming a stand-in command is an `AGENTSHED_` one, refused by a packaged build
- Partial re-pass: **2026-12-25**, for operation timings (operation-timings::US-001) — one new IPC channel, and files the
  main process writes and deletes in a folder of the settings directory; items 17, 20, 21 and 22 re-checked. 17:
  `recordTiming` goes through `timingArg`, which admits an operation of a fixed list and finite numbers and passes on a
  report built from them, so no text the page sends reaches a file. 20: the preload exposes a function that takes a report,
  or null in a run that records nothing, and no new listener. 21: the seam that lets an unpackaged run record is an
  `AGENTSHED_` one, refused by a packaged build. 22: no page names a path here: the folder is fixed, a file is named by the
  day, a link in the folder's place counts as no folder, and only files named that way are deleted
- When to redo: changing the main process's window / session / protocol / IPC configuration, the main process
  reading a new environment variable or switch, upgrading Electron's major version, introducing a new
  "render someone else's content" capability, or adding a packaging platform

| # | Item | Status here | Location / verification |
|---|---|---|---|
| 1 | Only load secure content | **Not applicable** | The renderer loads no remote content. The main process's outbound requests are the update check and the download it finds, over HTTPS to GitHub Releases (ADR-0032), the package applied only after the system updater checks its signature; and Codex's plan usage read and sign-in refresh, over HTTPS to OpenAI (ADR-0059) |
| 2 | No nodeIntegration for remote content | ✅ Default + no remote content | `createWindow` webPreferences |
| 3 | contextIsolation | ✅ Explicitly on | As above |
| 4 | sandbox | ✅ Explicitly on | As above |
| 5 | Permission requests | ✅ Requests and checks **all denied** | `security.ts installPermissionGuards` |
| 6 | Do not disable webSecurity | ✅ Default untouched | — |
| 7 | CSP | ✅ Injected as a response header, two profiles | `security.ts cspFor/installCsp`; unit tests pin that prod has no unsafe-eval and that `img-src` excludes http(s) |
| 8 | allowRunningInsecureContent | ✅ Off by default | — |
| 9 | experimentalFeatures | ✅ Off by default | — |
| 10 | enableBlinkFeatures | ✅ Unused | — |
| 11 | webview allowpopups | ✅ No webview used | — |
| 12 | webview validation | ✅ Pre-emptively intercepted | `will-attach-webview` in `installNavigationGuards` deletes preload, disables node, and calls preventDefault |
| **13** | Restrict navigation | ✅ `will-navigate` **+ `will-frame-navigate`**, hung off `web-contents-created` | `security.ts`; `isAppUrl` compares origins rather than using startsWith; unit tests cover prefix-lookalike bypasses |
| **14** | Restrict new windows | ✅ Unconditional deny, allow-listed URLs handed to the system browser | As above |
| **15** | openExternal validated | ✅ `new URL()` + **a protocol allow-list** | `externalOpenTarget`; unit tests cover casing / userinfo / dangerous protocols |
| 16 | Stay on a current Electron | ✅ **43.2.0** (upgraded from 35.7.5 on 2026-08-02) | Full verify + packaging + fuse validation re-run after the upgrade. **Correction**: the fuse wire grew from 8 to 9 (Electron 41 appended `wasmTrapHandlers` at index 8), but the first 8 **did not move**, so each of the 7 fuses `electronFuses` sets, all among the first 8, is read at the same index; fuses.json5 states explicitly that it is "append-only, never reordered", so reading by index is safe long-term |
| **17** | IPC sender validation | ✅ Every handler goes through the `handle()` wrapper | `index.ts handle()` + `assertTrustedSender`; **the wrapper guarantees a new handler is validated automatically**, and it takes the channel's argument guard from `ipc-guards.ts`, so a registration with no guard, or with an inline check, fails typecheck; `pnpm lint` fails on a registration that skips the wrapper, on an admission or bad-args check in `index.ts` and on a cast to `Guard` outside `ipc-guards.ts` (the Lint layer below); every guard returns a value built from what it checked, sharing no object or array with what the page sent, except `checkedByPrefsHandlers`, the preference setters' pass-through, whose setters refuse an object or an array (`prefs-handlers.test.ts`) |
| **18** | Avoid file:// | ✅ The renderer page runs on `app://bundle` | `app-protocol.ts`; unit tests cover encoded traversal; e2e asserts the packaged build's URL starts with `app://` |
| **19** | Fuses | ✅ **7 of them** (including disabling `grantFileProtocolExtraPrivileges`) | `electron-builder.yml electronFuses`; every packaging, in both profiles, validates by **reading the built binary** (`build/mac-packaging.cjs`, the Packaging layer below) |
| 20 | No raw API exposure in preload | ✅ Exposes wrapper functions, discarding `IpcRendererEvent` in callbacks | `preload/index.ts` (verified, no changes needed) |
| **21** | No launch input steers a packaged build (beyond the official list) | ⚠️ Exit code 64 before anything loads, on any argument other than the exact spelling of an accepted one, the development server's URL or an `AGENTSHED_*` seam in any case. No `--type` naming a process type reaches the guard, because Chromium reads it first: the measured non-relauncher names crash and run no program, while `--type=relauncher --- <program>` runs the program — an accepted trade-off, since the started program is held responsible to the caller or to itself, not the signed app, so it gains none of the app's granted permissions (ADR-0042, mac-distribution F10; Known trade-offs below) | `launch-inputs.ts` (decision) and `launch-guard.ts` (first import of main); unit tests cover the bypass vectors; the packaging asset launches the built app in both profiles |
| **22** | No page names where the main process writes or deletes (beyond the official list) | ✅ A skill install or uninstall, the only calls that write or delete at a path the page gives, goes only into a project the main process's snapshot lists, by its exact path (skill-install R3), and never changes a global library (skill-install R4) | `security.ts skillOpTarget` and `skillOpLibrary` (decisions), called through `install.ts` by the two handlers in `index.ts`; unit tests cover the bypass vectors; e2e has a page ask to uninstall from the home directory and install into an unlisted one, and to install into and uninstall from the home directory listed as a project |
| **23** | No page names a session file the main process reads (beyond the official list) | ✅ Only a path in the session allow-list, compared as given (session-view R1): the exact paths the main process's own scan produced, or the restored ones until the first scan. It admits a session's page, its turns and its freshness check; the page and turn reads wait for the first scan, judge again against the allow-list of that moment, and once more before they answer | `security.ts sessionReadTarget` (decision), called through `ipc-guards.ts listedSessionArg` and `sessionTurnArgs`, with the recheck `listedSession`; unit tests in `security.test.ts` cover traversal, prefix lookalikes, encoded traversal and Unicode normalisation, and `ipc-guards.test.ts` each channel's refusals; e2e sends a path outside the allow-list to the session page and to the freshness check over the real channel |
| **24** | No page has Finder show a file beyond a listed session's, or a directory beyond item 28's (beyond the official list) | ✅ The call that shows a session's record file admits only what item 23 admits, then only while the file is there, and an entry restored before the first scan only while it is a regular file (session-view::US-001/AC-07, AC-10) | `security.ts sessionRevealTarget` (decision, taking the handler's probes), called through `ipc-guards.ts revealSessionArg`; unit tests in `security.test.ts` cover another type, empty, traversal, a prefix lookalike, an encoding and another case against real files, and `ipc-guards.test.ts` a gone file and a restored link; e2e has a restored session replaced by a link refused |
| **25** | No page names a memory file, plugin package root or skill file the main process reads beyond what it registered (beyond the official list) | ✅ The read registry: exact paths, by kind, that the main process's own enumerations registered, namely the scan (memory files, plugin roots), an opened project page (its memory files and plugin roots, and the project) and a skill file listing (the files it listed). Until its owner registers again, a memory file or skill file restored from the last launch admits only while it is a regular file and a restored plugin root only while it is a directory, never a link; a project, restored or registered since, admits only while the snapshot lists it (item 27; agents-overview::CON-002, skills-view C8, C9, plugins-view H8). A scan or a project page retires a registration whose project, plugin root or skill it no longer lists, judging each by its owner by the same rules whether or not its saved read restored beside it, and a scan judges a plugin listing once the pages it retires are gone; a scan also retires a restored registration whose owner is none of the scan, a project page and a skill file listing, or whose listing key is not exactly one listing's, since nothing in this build registers it again: the package listing's guard passes on only the path its scope takes, so every key a listing registers under is one the passes read. The memory file read judges again after its delay, and the package listing judges its root only after its delay | `read-registrations.ts ReadRegistry.admission` (decision), `retireAfterScan` and `retireAfterDetail` (retirement), called through `ipc-guards.ts memoryFileArg`, `admitMemoryFile`, `listSkillFilesArgs` (the arguments a listing's registration is keyed by), `admitSkillPackage` and `skillFileArg`, with `source-identity.ts regularTarget` as the probe `index.ts` passes them. Unit tests: `read-registrations.test.ts` covers a replaced owner's old path, another owner's same path, another spelling of a registered path of each kind (a trailing separator, a `.` or `..` segment, a prefix lookalike, a path inside it, percent-encoding, another Unicode normalisation or letter case), and both retirement passes, for registrations made this launch and ones restored without their saved read, a plugin listing made before or after the page that alone held its root, and owners and keys it cannot read; `display-store.test.ts` restores each way found of a registration coming back without its read (a listing or a project page naming a newer build's side) and has the first scan retire it; `ipc-guards.test.ts` covers an unregistered path, a project whose page was not opened, a restored registration that is a link or gone, or a file for a plugin root, and a listing sent with a path its scope does not take. e2e has an unregistered plugin root, an unopened project's package and a restored memory file replaced by a link refused, a project page read again retiring the listing of a skill it no longer shows while keeping the other's, and a restored listing of a project still listed kept through the scan and the page |
| **26** | No page names where a skill package is listed from beyond a skills directory (beyond the official list) | ✅ A package listing reads only an entry one segment below a skills directory (a side's global library, a skills directory of an opened project, or `skills/` in a registered plugin root, item 25), named by one segment that is not a plugin namespace, and judged where the entry is. An entry that is a link is followed wherever it leads (skills-view C9, A6), and so is a link inside the package, except into a directory the walk is inside or one holding the package; every text file the walk reaches is registered for reading (item 25). The walk's refusals end a link cycle (skills-view::REQ-003/AC-05) and confine nothing, so they are no part of the decision | `skill-package-root.ts skillPackageRoot` with `firstGlobalSkillEntry` and `inKnownSkillsDir`, and `pluginSkillPackageRoot` (decisions, taking three probes: whether a path leads to something, whether an entry is there itself, and where a path really leads, each answering the refusing way when it cannot tell), called through `providers/skill-package.ts resolveSkillRoot` and `resolvePluginSkillRoot`, which pass the disk's probes, by the `listSkillFiles` handler in `index.ts`. Unit tests in `skill-package-root.test.ts`, through injected probes, cover an entry that cannot be looked at, an entry whose directory or target has no real path to be told, a name with `..`, `/`, `\` or `.` or no name, a plugin namespace, a project package with no project named, a skills directory itself, a directory below a package, a directory that resolves outside every skills directory (a lookalike, a spelling with `..`), an entry outside every skills directory that is a link into one, an entry that is a directory when looked for and a link once followed, and a library that is itself a link; the cases in `providers/skill-package.test.ts` and `providers/antigravity-components.test.ts`, against real directories, check that the disk's probes are wired in, an entry in a library that cannot be entered included |
| **27** | No page names a directory the main process reads as a project (beyond the official list) | ✅ Only a directory the main process's snapshot lists as a project, compared as given, a stale one included: the restored snapshot until the first scan, the latest scan's after it (project-detail::CON-001). A request is judged when it arrives and again after its wait for the first scan, before anything of the directory is read or registered, and a project counts as opened, for a package listing from it (item 25), only while the snapshot of that moment lists it | `shared/listed-project.ts isListedProject` (decision), called through `ipc-guards.ts projectDetailArgs`, `openProjectDirArg` (item 28), the recheck `listedProject` and `admitSkillPackage`, against the projects `index.ts guardState` passes, and by the window's `invalidateOnSnapshot`, which refetches a project's detail only while the window's new snapshot lists it (a window that takes a snapshot after the main process has replaced it can still ask for a project the newer one dropped; that request is refused like any other, and the page keeps its saved copy); unit tests in `shared/listed-project.test.ts` cover a trailing separator, `.` and `..` segments, a prefix lookalike, a directory inside a project, an encoding, another Unicode normalisation, another case and an unlisted directory, `ipc-guards.test.ts` the guard's refusal before any probe of the disk, through the recheck it shares, and a restored or live registration the snapshot no longer lists, and `global-search-query.test.ts` the window's refetch; e2e asks over the real channel, across a restart, for a directory neither snapshot lists, refused while the first scan is held, and for a project only the restored snapshot lists, refused after the scan with nothing of it registered, and `skill-install.spec.ts` has the unlisted directories' details refused |
| **28** | No page has the system run what it opens (beyond the official list) | ✅ `shell.openPath` runs a script and starts an application, and macOS takes a directory for one by its name alone, so the one call to it opens only a directory item 27's rule admits, judged on arrival and again before the call, followed to the directory it really leads to, and only when the system's program for it is its program for the home directory. A directory with any other program, or none that can be told, is shown in Finder, which runs nothing; a path that leads to a file gets neither (project-detail::CON-002) | `project-dir.ts projectDirOpening` (decision, taking the handler's probes) and `realDirectory`, after `ipc-guards.ts openProjectDirArg` and before the recheck `listedProject`; unit tests in `project-dir.test.ts` cover a directory named as an application, a link to one, an opener that cannot be told for the directory or for the home directory, a file, a link to a file and a dangling link, and `ipc-guards.test.ts` the guard; e2e has a directory named `x.app` and a link to one shown, a project's directory replaced by a script refused, an unlisted directory refused over the real channel, and a project a scan drops while the system is being asked refused by the recheck. The system's answer is the real one only where e2e runs on macOS: on CI's Linux a stand-in answers |

## The gates put in place (the tools are unreliable — these are the defence)

| Layer | Content |
|---|---|
| Unit tests | `src/main/security.test.ts` (navigation allow/deny, external-link allow-list, IPC sender, the CSP profiles, the session read allow-list, the skill install and uninstall target, the global libraries an install or uninstall must not change), `src/shared/listed-project.test.ts` (the directories a project's detail is read for), `src/main/project-dir.test.ts` (which project directories the system opens, and which are only shown), `src/main/ipc-guards.test.ts` (each IPC channel's argument check and admission, against every input it refuses; a registration with no guard or an inline check fails typecheck; each guard that takes an object sent its arguments with a stray field at every level, its result compared strictly and sharing no object or array with what was sent, each that takes a primitive sent that primitive in an array and in an object and refusing both, and a guard exported with no row saying what it takes fails the file), `src/main/read-registrations.test.ts` (the read registry's owners, the exact spellings it admits and its retirement passes), `src/main/skill-package-root.test.ts` (where a skill package may be listed from, judged through injected probes), `src/main/providers/skill-package.test.ts` (a skill package's root and its container check), `src/main/app-protocol.test.ts` (7 cases: path resolution and encoded traversal) |
| e2e | The packaged build's URL must be `app://`; clicking a link inside a document leaves **the window URL unchanged**; a full pass through the new sections produces no main-process errors; a page's skill install or uninstall outside the app's projects, or into a global library, is refused; a page's read of a session outside the allow-list, of the detail of a directory the snapshot does not list, of a plugin root nothing registered, of a package from a project whose page was not opened or of a skill file whose listing a project page's read retired, its read of a restored memory file and its showing of a restored session in Finder after either was replaced by a link, and its opening of a directory no project lists, are refused over the real channel |
| Lint | `pnpm lint`, by `no-restricted-syntax` in `eslint.config.js`: under `src/`, any use of `ipcMain` but the import and the call that is the whole body of `index.ts`'s `handle()`, a WebContents' `ipc` (or a frame's, or a service worker's), the `ipc-message` events, a Session's internal `-ipc-` events and any use of `MessageChannelMain`; in `index.ts`, the read registry's `admission` and the bad-args error, by name or code; outside `ipc-guards.ts`, a cast whose type names `Guard` and an import that renames it. `scripts/eslint-ipc-rules.test.mjs` lints a snippet of each form with that config and fails when a selector stops reporting one |
| Packaging | Every packaging, in both profiles, runs `build/mac-packaging.cjs`, which reads the fuse wire of each built app's Electron Framework binary, every slice, right after the build, and fails before any signature, launch or DMG check when a fuse differs from `electronFuses` in `electron-builder.yml` or a key there maps to no fuse. It also launches the built app with inputs it must refuse, and with only its settings directory |

## Backlog (outside the current change surface, destination already assigned)

- **A forward-looking hit for Electron 44**: the renderer's `clipboard` module is going away
  (deprecated in 40). This project does not currently use clipboard in the renderer; if a "copy
  content" feature is added later, it will go through preload + contextBridge or the W3C Async
  Clipboard API.

## Known trade-offs

- **The CSP's dev profile is relaxed** (`unsafe-inline` / `unsafe-eval` / `ws:`): required by vite
  HMR, applies only in dev, and the packaged build uses the strict profile.
- **`isAppUrl`'s prod branch accepts both `app:` and `file:`**: the latter covers edge loads such as
  devtools and internal pages, which do not carry this app's IPC surface.
- **`grantFileProtocolExtraPrivileges` is disabled** (measured 2026-08-02): what it constrains is the
  extra privileges of **pages loaded from `file://`**, whereas `net.fetch(file://…)` reading from disk
  inside the main process is a different path — with it disabled, e2e passed 11/11 (`app://` page
  loads and on-demand reads of artifact and memory files both work), so the inference is confirmed by
  measurement.
- **`will-frame-navigate` is a gap in the official checklist** (which mentions only `will-navigate`,
  and that only covers the main frame); this project hangs both.
- **The relauncher process type runs a program the guard cannot reach** (item 21): `--type=relauncher --- <program>`,
  read by Chromium before any JavaScript, runs the program on a direct start, through `open`, and through the main or a
  helper executable. macOS holds the caller, or through `open` the program itself, responsible for it, not the signed
  app, so it gains none of the app's granted permissions; accepted as a documented trade-off (ADR-0042, mac-distribution
  F10).
