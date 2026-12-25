import './launch-guard'
import { ReadRegistry, retireAfterDetail, retireAfterScan } from './read-registrations'
import { DisplayStore, engineWrite } from './display-store'
import { sourceIdentity, pageRevision, questionRevision, readSessionRanges, readSessionTurn, recordFileBytes, regularTarget } from './source-identity'
import { readTurnRanges, TURN_LIMIT_SEAM, turnLimitBytes } from './turn-limit'
import { KEPT_TURNS_SEAM, keptTurnsUnits, TURN_KEEP_SEAM, turnKeepBytes, turnKept } from './turn-keep'
import { keptTurnUnits, turnsToRelease } from '@shared/kept-turns'
import { emptyDisplayData, savedReadKey, savedTurnKey, type SavedRead, type StartupStatus } from '@shared/display-data'
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, net, powerMonitor, protocol, session, shell } from 'electron'
import { readFile } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  CMD,
  EVT,
  type SkillLandingResult,
  type SkillHoldings,
  type SkillLibraryDirs,
  type ListSkillFilesResult
} from '@shared/ipc'
import type { CappedText, EarlyPlanUsage, PlanUsage, ProjectEntry, ProjectFigures, ProjectStats, SessionPage, SessionTurn, Snapshot } from '@shared/domain'
import { assertEarlyPlanUsage, assertSnapshot, assertProjectFigures, assertProjectDetail, assertSessionPage, assertSessionTurn, assertSearchResult, assertGlobalSearchResult } from '@shared/validate'
import { mergeKey } from '@shared/path-key'
import { searchProjectSessions } from './providers/search-sessions'
import { QuestionCorpus, corpusProjects } from './providers/question-corpus'
import { readProjectDetail } from './providers/project-detail'
import { savedInstructionPaths } from './providers/global'
import { CACHE_VERSION, sessionReadSource } from './providers/token-stats'
import { settleScan } from './providers/scanner'
import { startScans, type ScanClient } from './scan-client'
import { scanCombination } from './scan-protocol'
import { ENGINE_BUILD, engineModulePath, loadEngineModule, threadEngineModule } from './engine-module'
import { settleForQuit } from './quit'
import { availableParallelism, userInfo } from 'node:os'
import { UsageArchive } from './providers/archive'
import { installIntoListedProject, libraryDirs, skillHoldings, uninstallFromListedProject } from './providers/install'
import { projectDirOpening, realDirectory } from './project-dir'
import { APP_HOST, registerAppProtocol } from './app-protocol'
import { realRoots } from './roots'
import {
  assertTrustedSender,
  installCsp,
  installNavigationGuards,
  installPermissionGuards
} from './security'
import {
  admitMemoryFile,
  admitSkillPackage,
  checkedByPrefsHandlers,
  copyTextArgs,
  globalSearchArgs,
  installSkillArgs,
  listSkillFilesArgs,
  listedProject,
  listedSession,
  listedSessionArg,
  memoryFileArg,
  noArgs,
  openProjectDirArg,
  projectDetailArgs,
  revealSessionArg,
  searchSessionsArgs,
  sessionTurnArgs,
  skillFileArg,
  skillHoldingsArgs,
  timingArg,
  uninstallSkillArgs,
  type GuardState,
  type Register
} from './ipc-guards'
import { rescanIntervalMs, shouldRescanOnFocus } from './rescan'
import { PrefsStore } from './prefs-store'
import { refusedLaunch } from './refused-launch'
import { applyAppearanceMode } from './appearance-mode'
import { createPrefsHandlers } from './prefs-handlers'
import { buildMenuTemplate } from './app-menu'
import { ERR, appError } from '@shared/errors'
import { effectiveLanguage, type Language } from '@shared/i18n'
import { changesPlanUsage, withEarlyPlanUsage } from '@shared/early-plan-usage'
import { readPlanUsageAhead } from './plan-usage-ahead'
import { ClaudeCommand } from './claude-usage/command'
import { ClaudeRefresh, withLaterClaudeReading } from './claude-usage/refresh'
import { CodexOnline, USAGE_URL } from './codex-usage/online'
import { CodexReadings, withCodexPlanUsage } from './codex-usage/pick'
import { TOKEN_URL } from './codex-usage/sign-in'
import { signInFile } from './codex-usage/write-back'
import { APP_VERSION_ARG, KEPT_TURNS_ARG, LANG_ARG, SYS_LANGS_ARG, TIMINGS_ARG, TREND_CHOICE_ARG, UPDATES_ARG } from '@shared/ipc'
import { trendChoiceArg } from '@shared/trend'
import { DEFAULT_PREFS } from '@shared/prefs'
import { IDLE_UPDATE, parseSettingsCheck, parseUpdateNotice, parseUpdateState, type CheckOutcome, type SettingsCheck, type UpdateNotice, type UpdateState } from '@shared/update'
import { UpdateController } from './update-controller'
import { SettingsChecks } from './settings-check'
import { recordRunVersion } from './run-version'
import { chooseUpdateSource, electronUpdateSource, scriptedUpdateSource } from './update-source'
import { systemPreferredLanguages } from './system-language'
import { openTimings, type Timings } from './timings'
import {
  listSkillPackageFiles,
  readSkillFileText,
  resolvePluginSkillRoot,
  resolveSkillRoot
} from './providers/skill-package'

// The app:// scheme must have its privileges registered **before** app ready (#18); dev goes over vite
// http and does not load
// app://, so registering has no side effect there. standard = a non-opaque origin (a secure context +
// the storage fast path),
// secure = equivalent to https, supportFetchAPI = required by modulepreload.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true }
  }
])

// The single-instance lock: a refused launch has initialised nothing, so exiting outright is safest
// (quit goes through before-quit and can hang). The runtime answers no both for a second instance and for a
// settings directory it cannot create the lock in, so refusedLaunch tells them apart (#367).
const gotTheLock = app.requestSingleInstanceLock()
if (!gotTheLock) {
  const refusal = refusedLaunch(app.getPath('userData'), systemPreferredLanguages)
  if (!refusal) {
    app.exit(0)
  } else {
    // Not while this module loads: a dialog shown then looks the same and takes the foreground the same, but it is missing
    // from the accessibility tree. Ready is the signal, bounded, since on macOS ready never arrives while a first instance
    // is running; by then the dialog is in the tree without it (all measured 2026-11-05).
    void Promise.race([app.whenReady(), new Promise((resolve) => setTimeout(resolve, 3000))]).then(() => {
      // Test silencing, on every platform: a modal dialog takes the foreground and waits for a click nobody makes. It says
      // whether ready came, which is all that tells this wait from the dialog being shown while the module loads
      if (process.env['AGENTSHED_NO_FOREGROUND']) console.error(`${refusal.title}\n${refusal.message}\nready: ${app.isReady()}`)
      else dialog.showErrorBox(refusal.title, refusal.message)
      app.exit(1)
    })
  }
}

// Test silencing (injected by e2e and smoke, the same kind of seam as AGENTSHED_HOME_OVERRIDE; never set
// in production):
// one round of local verification starts a couple of dozen instances, and on macOS each launch activates
// and steals the foreground, so the user can do nothing meanwhile.
// **Measured: the activation policy does not stop it** (with accessory / dock.hide it still steals focus
// on 12-13 of 15 ticks
// — the theft comes from BrowserWindow's default show doing makeKey plus activation, not from the Dock),
// so silent mode
// simply does not show the window: Playwright drives over CDP, and DOM and layout assertions do not need
// a visible window; backgroundThrottling is turned off alongside,
// so a hidden window's throttled timers do not introduce new timing flakes into the tests.
const QUIET = process.platform === 'darwin' && Boolean(process.env['AGENTSHED_NO_FOREGROUND'])
if (QUIET) {
  app.setActivationPolicy('accessory')
  app.dock?.hide()
}

let mainWindow: BrowserWindow | null = null
let prefsStore: PrefsStore | null = null
let updates: UpdateController | null = null
let settingsChecks: SettingsChecks | null = null
// The scan worker's client (ADR-0043): the token engine, its cache and the rollouts' first-line readings live
// on that thread, and a scan or a question-index read is a request to it
let scans: ScanClient | null = null
// Global search's question texts (ADR-0034): built on the page's first demand in a run, then kept up to date
// after every scan; held in memory only
let questionCorpus: QuestionCorpus | null = null
let archive: UsageArchive | null = null
/** The record of how long operations take, null in a run that keeps none (docs/specs/operation-timings.md) */
let timings: Timings | null = null
let perProjectStats = new Map<string, ProjectStats>()
// The session read allow-list (ticket 04): an exact path Set the application's own scan produces, and the
// only thing range reads honour.
// It contains listed sessions plus subagent and nested transcripts (07 needs to expand the latter).
let sessionWhitelist = new Set<string>()
// file → tokens: the consumption figure in the session page header, sharing its source with the list
// (the SessionMeta computed in the same build pass)
let sessionTokens = new Map<string, number>()

// ── Snapshot and refresh (deduplicated: a second trigger while one is in flight is ignored) ──
let displayStore: DisplayStore | null = null
let savedReads = new Map<string, SavedRead>()
let startupStatus: StartupStatus = 'scanning'
let firstScanComplete = false
let liveScanReady: () => void = () => {}
const firstLiveScan = new Promise<void>((resolve) => { liveScanReady = resolve })
let current: Snapshot | null = null
// Codex's plan usage from OpenAI (plan-usage::REQ-011): the controller, the two readings the card picks from
// (plan-usage::REQ-001/AC-05), and whether OpenAI has refused Codex's sign-in for good (plan-usage::REQ-007/AC-04)
let claudeRefresh: ClaudeRefresh | null = null
/** The reading a run of Claude Code's usage command brought since the last scan began (plan-usage::REQ-014/AC-06) */
let refreshedClaude: PlanUsage | undefined
let codexOnline: CodexOnline | null = null
const codexReadings = new CodexReadings()
let codexRefused = false
let readRegistry = new ReadRegistry()
/** A change to the display copy, recorded without copying the data; the store writes it when the window has no focus
 * (agents-overview::REQ-008) */
function persistDisplay(): void {
  if (!displayStore) return
  displayStore.record({ snapshot: current, stats: [...perProjectStats], sessionFiles: [...sessionWhitelist],
    registrations: readRegistry.snapshot(), reads: [...savedReads.values()] })
}
type SavedTurn = Extract<SavedRead, { kind: 'turnContent' }>
/** Each kept turn's measure against the total limit, taken once */
const turnUnits = new WeakMap<SavedTurn, number>()
function unitsOf(read: SavedTurn): number {
  let units = turnUnits.get(read)
  if (units === undefined) { units = keptTurnUnits(read.data); turnUnits.set(read, units) }
  return units
}
/** Keeps a turn as the latest fetched, the earliest kept leaving first until it fits the total limit (ADR-0053), the
 * renderer deciding the same with the same rule; one over the limit alone is not kept */
function keepTurn(read: SavedTurn): void {
  const key = savedReadKey(read)
  savedReads.delete(key)
  const kept: [string, number][] = []
  for (const [k, r] of savedReads) if (r.kind === 'turnContent') kept.push([k, unitsOf(r)])
  const released = turnsToRelease(kept, unitsOf(read), KEPT_TURNS)
  if (released === null) return
  for (const k of released) savedReads.delete(k)
  savedReads.set(key, read)
}
function remember(read: SavedRead): void {
  if (read.kind === 'sessionPage') {
    for (const [key, saved] of savedReads) if (saved.kind === 'turnContent' && saved.file === read.file && saved.revision !== read.data.questions[saved.i]?.revision) savedReads.delete(key)
  }
  if (read.kind === 'turnContent') {
    const page = savedReads.get(JSON.stringify(['sessionPage', read.file]))
    if (page?.kind !== 'sessionPage' || page.data.questions[read.i]?.revision !== read.revision) return
    keepTurn(read)
  } else savedReads.set(savedReadKey(read), read)
  persistDisplay()
}
function setStartupStatus(status: StartupStatus): void {
  startupStatus = status
  mainWindow?.webContents.send(EVT.startupStatus, status)
}

/** The notice that the usage archive's file failed (token-stats C4): 'due' while the last merge failed and the window has
 * not taken it, since the sentence says "right now". Kept here because a reload is a new renderer in the same run, and
 * the failure can come before the window subscribes */
let archiveNotice: 'none' | 'due' | 'taken' = 'none'

let inflight: Promise<Snapshot> | null = null
/** The last successful scan moment; the throttle baseline for focus triggers (token-stats E1) */
let lastScanAt: number | null = null

/** Test seam (the same injection family as the rescan intervals): holds the **first** scan open so
 * e2e can assert the startup skeleton as a stable state instead of racing it (spec A4). 0 in
 * production — rescanIntervalMs falls back to it on unset/invalid input. */
const SCAN_DELAY_MS = rescanIntervalMs(process.env['AGENTSHED_SCAN_DELAY_MS'], 0)
let firstScanDelayed = false
/** Test seam (the same family): holds every scan open once it has read the agents' data, so that e2e can have a reading
 * arrive while a scan holds an earlier one (plan-usage::REQ-014/AC-06). 0 in production. */
const SCAN_END_DELAY_MS = rescanIntervalMs(process.env['AGENTSHED_SCAN_END_DELAY_MS'], 0)
// Fixture-only scan failure injection, paired with the existing delay/automatic retry seams.
let scanFailures = rescanIntervalMs(process.env['AGENTSHED_SCAN_FAILURES'], 0)
/** Developer override (spec C15): accept every live figure for the archive, even a same-stamp decrease on
 * a past day. Development changes accounting code without changing either version component, so a
 * legitimate decrease would otherwise be retained as if it were a loss. Never set in production. */
const ARCHIVE_FORCE_ACCEPT = process.env['AGENTSHED_ARCHIVE_FORCE_ACCEPT'] === '1'
/** Test seam (the same injection family as the rescan intervals and the scan delay): an artificial
 * delay before a project-detail or session-page fetch resolves, letting e2e assert that a switch
 * holds the previous page instead of blanking it (project-detail T1, session-view P1, ADR-0028); the
 * same knob also covers listSkillFiles and readMemoryFile, letting e2e assert the widget-level query
 * layer's reopen-is-cached behaviour (issue #177), and holds each reading of global search's question
 * texts, letting e2e assert the reading state (global-search REQ-002/AC-02). 0 in production. */
const FETCH_DELAY_MS = rescanIntervalMs(process.env['AGENTSHED_FETCH_DELAY_MS'], 0)
/** Test seam (the same family): an artificial delay before the renderer's initial getPrefs resolves,
 * letting e2e change a preference while that read is in flight and assert the read does not undo it
 * (#61). The launch-argument read at window creation is not delayed. 0 in production. */
const PREFS_DELAY_MS = rescanIntervalMs(process.env['AGENTSHED_PREFS_DELAY_MS'], 0)
/** The turn limit (session-view, the in-turn fetch states): 64 MiB, which e2e lowers through its seam */
const TURN_LIMIT_BYTES = turnLimitBytes(process.env[TURN_LIMIT_SEAM])
/** The keep size (ADR-0053): 8 MiB, which e2e lowers through its seam */
const TURN_KEEP_BYTES = turnKeepBytes(process.env[TURN_KEEP_SEAM])
/** The total limit on kept turns (ADR-0053): 128 Mi UTF-16 units, which e2e lowers through its seam; the renderer gets it
 * at launch */
const KEPT_TURNS = keptTurnsUnits(process.env[KEPT_TURNS_SEAM])

/** Lays a reading taken outside a scan onto the snapshot held and sends it to the window; whether it changed anything */
function showPlanUsage(read: EarlyPlanUsage): boolean {
  // Codex's record goes through the pick, so that a newer provider reading is not replaced (plan-usage::REQ-001/AC-05)
  const codex = read.codex === undefined ? undefined : codexReadings.recorded(read.codex)
  const early = { ...read, ...(codex === undefined ? {} : { codex }) }
  if (current) {
    if (!changesPlanUsage(current, early)) return false
    current = withEarlyPlanUsage(current, early)
  }
  mainWindow?.webContents.send(EVT.planUsage, early)
  return true
}

/** Reads Claude Code's record once its usage command has run, and shows it (plan-usage::REQ-014/AC-06) */
async function rereadClaudePlanUsage(): Promise<PlanUsage | undefined> {
  if (!scans) throw appError(ERR.engineNotReady)
  const read = await scans.planUsage(realRoots())
  assertEarlyPlanUsage(read)
  const claude = read.claude
  refreshedClaude = claude
  if (claude !== undefined && showPlanUsage({ claude })) persistDisplay()
  return claude
}

async function doScan(): Promise<Snapshot> {
  if (inflight) return inflight
  const worker = scans
  const usage = archive
  if (!worker || !usage) throw appError(ERR.engineNotReady)
  if (!firstScanComplete) setStartupStatus('scanning')
  // Nothing in here may throw before its first await: the finally below would then run before `inflight` is
  // assigned, and every later trigger would join that rejected promise
  inflight = (async () => {
    try {
      const timing = timings?.scan()
      // The seam's hold goes with the first scan's request, so that scan is under way on the worker while held
      const holdMs = firstScanDelayed ? 0 : SCAN_DELAY_MS
      firstScanDelayed = true
      refreshedClaude = undefined
      // Plan usage is read on its own, ahead of the scan's other work, and goes to the window as soon as it is read
      // (plan-usage::REQ-009/AC-03): asked first, the worker answers it while the scan runs. Once this scan's snapshot is
      // out, its own reading stands and the early one is dropped.
      // A reading that changes nothing shown, as a rescan's mostly is, goes nowhere. One that does is not written to the
      // display copy on its own: the scan's snapshot follows and is, and the next launch reads ahead again.
      // Codex's usage from OpenAI is read beside the scan, at most once a minute (plan-usage::REQ-011/AC-01)
      codexOnline?.start()
      const ahead = readPlanUsageAhead(() => worker.planUsage(realRoots()), (read) => { timing?.usageRead(); showPlanUsage(read) })
      // The scan worker reads the agents' data (ADR-0043). The archive merge, the figures derived from its
      // effective rows and everything the window is told stay here
      const out = await worker.scan(realRoots(), holdMs)
      timing?.read()
      if (SCAN_END_DELAY_MS > 0) await new Promise((resolve) => setTimeout(resolve, SCAN_END_DELAY_MS))
      if (scanFailures > 0) { scanFailures--; throw new Error('Injected scan failure') }
      const settled = settleScan(out, usage, { forceAccept: ARCHIVE_FORCE_ACCEPT })
      // After the merge, which writes the token figures into the scan's snapshot: the copy the Codex reading is laid onto
      // must carry them (plan-usage::REQ-001/AC-05)
      // A run of Claude Code's usage command that ended since this scan read the record keeps its reading
      // (plan-usage::REQ-014/AC-06)
      const snap = withLaterClaudeReading(withCodexPlanUsage(out.snapshot, codexReadings.recorded(out.snapshot.sides.codex.planUsage)), refreshedClaude)
      if (archiveNotice !== 'taken') archiveNotice = settled.fileFailed ? 'due' : 'none'
      assertSnapshot(snap)
      // Every project's figures go to the window beside the snapshot, so a page drawn from its copy shows this scan's
      // (project-detail::REQ-005); checked here as the snapshot is
      const figures: ProjectFigures = [...settled.stats]
      assertProjectFigures(figures)
      perProjectStats = settled.stats
      sessionWhitelist = out.sessionFiles
      const tokensByFile = new Map<string, number>()
      let claudeActivity: number | undefined
      for (const sessions of out.sessions.values()) for (const s of sessions) {
        tokensByFile.set(s.file, s.tokens)
        if (s.side === 'claude' && s.at !== null && s.at > (claudeActivity ?? -Infinity)) claudeActivity = s.at
      }
      sessionTokens = tokensByFile
      lastScanAt = Date.now() // The baseline for focus throttling (token-stats E1)
      readRegistry.replace({ owner: 'scan',
        memoryFiles: snap.global.memory.flatMap(m => m.files.map(f => f.file)),
        pluginRoots: [...snap.global.plugins.flatMap(p => p.installPath ? [p.installPath] : []),
          ...snap.global.codexPlugins.flatMap(p => p.root ? [p.root] : []),
          ...snap.global.antigravityPlugins.map(p => p.root)], projects: [], skillFiles: [] })
      retireAfterScan(readRegistry, snap)
      ahead.settle()
      current = snap
      firstScanComplete = true
      liveScanReady()
      // An authoritative absence retires saved session identities, while a failed scan never does.
      for (const [key, r] of savedReads) if ((r.kind === 'sessionPage' || r.kind === 'turnContent') && !sessionWhitelist.has(r.file)) savedReads.delete(key)
      persistDisplay()
      setStartupStatus('ready')
      // Before the snapshot goes out, so the search the renderer sends on receiving it waits for these texts
      // (global-search REQ-004); a corpus never asked for is not built
      void questionCorpus?.refresh().catch((e: unknown) => console.error('[global-search] reading the question texts failed:', e))
      mainWindow?.webContents.send(EVT.snapshot, snap, figures)
      timing?.sent()
      claudeRefresh?.scanned(snap.sides.claude.planUsage, claudeActivity)
      return snap
    } catch (error) {
      if (!firstScanComplete) setStartupStatus('waiting')
      throw error
    } finally {
      inflight = null
    }
  })()
  return inflight
}

/**
 * The single entry point for IPC registration (#17): every handler goes through this wrapper, which
 * validates the sender, then judges the request by the channel's guard from ./ipc-guards (#405), before
 * executing on what the guard admitted.
 * A wrapper rather than a line inside each handler — **doing it one by one inevitably misses one**, and
 * the wrapper makes "a new handler
 * is validated automatically" the default, so forgetting to wire one up, or to name its guard, fails
 * compilation rather than silently leaving it undefended.
 * A guard throws before the handler runs, as the sender check does, and the page gets the same refusal as from a handler
 * that rejects: Electron's invoke awaits the listener inside a try and replies with what it caught either way, logging
 * `Error occurred in handler for '<channel>'` (read from the bundled framework, 2026-11-21).
 */
const handle: Register = (channel, guard, run) => {
  ipcMain.handle(channel, (e, raw: unknown) => {
    assertTrustedSender(e.senderFrame?.url, process.env['ELECTRON_RENDERER_URL'])
    const admitted = guard(raw, guardState())
    return timings ? timings.handled(channel, () => run(admitted)) : run(admitted)
  })
}
/** What a guard judges against, as it is at this moment: a scan can replace an allow-list across an await */
function guardState(): GuardState {
  return { sessions: sessionWhitelist, sessionsRestored: !firstScanComplete, projects: current?.projects ?? [], registry: readRegistry, regular: regularTarget, exists: existsSync }
}

handle(CMD.getStartup, noArgs, () => ({ display: { ...(displayStore?.get() ?? emptyDisplayData()), snapshot: current, reads: [...savedReads.values()] }, status: startupStatus }))
handle(CMD.takeArchiveNotice, noArgs, () => {
  if (archiveNotice !== 'due') return false
  archiveNotice = 'taken'
  return true
})
handle(CMD.getSnapshot, noArgs, async () => {
  if (current) return current
  return doScan()
})
handle(CMD.getProjectDetail, projectDetailArgs, async (path) => {
  if (!firstScanComplete) await firstLiveScan
  if (FETCH_DELAY_MS > 0) await new Promise((r) => setTimeout(r, FETCH_DELAY_MS))
  // The recheck of project-detail::CON-001/AC-02, after the waits and before anything is read or registered
  listedProject(guardState(), path)
  const detail = readProjectDetail(realRoots(), path)
  detail.stats = perProjectStats.get(mergeKey(path)) ?? null
  // Exit validation: contract drift throws at the boundary rather than rendering as undefined (the same
  // rule as the snapshot).
  // It covers the whole detail payload including the stats.sessions block (validateProjectDetail reuses
  // that validator internally).
  assertProjectDetail(detail)
  readRegistry.replace({ owner: `project:${path}`, memoryFiles: [...detail.memory.topics.map(t => t.file),
    ...(detail.memory.mainFile !== null ? [detail.memory.mainFile.file] : [])],
    // The package roots this page's plugin skill rows preview from: Claude's plugins as this project sees them, and
    // Antigravity's, which are global and read again for the page (a plugin installed since the last scan included)
    projects: [path], pluginRoots: [...detail.plugins.flatMap(p => p.installPath ? [p.installPath] : []),
      ...detail.skills.flatMap(s => s.origin === 'plugin' && s.side === 'antigravity' && s.pluginRoot ? [s.pluginRoot] : [])], skillFiles: [] })
  retireAfterDetail(readRegistry, path, detail)
  remember({ kind: 'projectDetail', path, data: detail })
  return detail
})
// The allow-list comes first: the guard refuses an invalid path before it is even stat-ed (fail-closed)
handle(CMD.getSessionPage, listedSessionArg, async (file) => {
  if (!firstScanComplete) await firstLiveScan
  listedSession(guardState(), file)
  if (!scans) throw appError(ERR.engineNotReady)
  if (FETCH_DELAY_MS > 0) await new Promise((r) => setTimeout(r, FETCH_DELAY_MS))
  listedSession(guardState(), file)
  // The ranges are in the session file, or in an Antigravity conversation's transcript, derived from the admitted path
  const source = sessionReadSource(realRoots(), file)
  const identity = sourceIdentity(source)
  const q = await scans.sessionQuestions(realRoots(), file)
  // The text is read live by range (spec D2a: the index holds no text), and never whole
  const { texts } = await readSessionRanges(source, q.questions.map((r) => ({ start: r[0], end: r[1] })))
  const questions = q.questions.map((rec, idx) => {
    // A single bad line only hurts itself: that entry shows a placeholder without affecting the other
    // questions or dragging down the page
    const text = threadEngineModule().questionText(q.side, texts[idx])
    // Unreadable means passing null: the wording belongs to the renderer (ticket 07), and the main
    // process emits no user-facing natural language
    return { revision: questionRevision(identity, file, rec[0], rec[1], texts[idx]), i: idx + 1, text, at: rec[3], tools: rec[4], subagents: rec[5] }
  })
  listedSession(guardState(), file)
  if (sourceIdentity(source) !== identity) throw appError(ERR.sessionNotIndexed)
  const page: SessionPage = {
    revision: pageRevision(identity, q.questions),
    file,
    side: q.side,
    title: q.title,
    at: q.at,
    tokens: sessionTokens.get(file) ?? 0,
    // The record file's size — the one Finder shows (an Antigravity conversation's database, not its transcript)
    bytes: recordFileBytes(file),
    forkState: q.forkState,
    forkPoints: q.forkPoints,
    forkParentTitle: q.forkParentTitle,
    forkParentFile: q.forkParentFile,
    sessionId: q.sessionId,
    questions
  }
  assertSessionPage(page)
  remember({ kind: 'sessionPage', file, data: page })
  return page
})
// The same allow-list comes first (fail-closed); the predicate is read-only and triggers no rebuild
handle(CMD.sessionFresh, listedSessionArg, (file) => regularTarget(file) && scans ? scans.isFresh(file) : false)
handle(CMD.getSessionTurn, sessionTurnArgs, async (a) => {
  const file = a.file
  if (!firstScanComplete) await firstLiveScan
  listedSession(guardState(), file)
  if (!scans) throw appError(ERR.engineNotReady)
  // The range comes from the application's own index (sessionQuestions rebuilds the single file when
  // the signature does not match),
  // and a byte range from the renderer is not accepted — all this channel can fetch is "the turn of a
  // given question"
  listedSession(guardState(), file)
  const readStarted = performance.now()
  const source = sessionReadSource(realRoots(), file)
  const identity = sourceIdentity(source)
  const q = await scans.sessionQuestions(realRoots(), file)
  if (a.i >= q.questions.length) throw appError(ERR.turnOutOfRange, { i: a.i, total: q.questions.length })
  const rec = q.questions[a.i]
  // A whole turn = from after the question up to the next one ([turn start, turn end); the page already
  // has the question in full; re-read that selected question only to validate its source identity). A body over the
  // turn limit is not read at all; its question still is, so that a rewrite shows as one, not as this turn's reason
  const read = await readTurnRanges((s, question, body) => readSessionTurn(q.side, s, question, body), source, rec, TURN_LIMIT_BYTES)
  const revision = questionRevision(identity, file, rec[0], rec[1], read.question)
  if (a.revision !== undefined && a.revision !== revision) throw appError(ERR.sessionNotIndexed)
  listedSession(guardState(), file)
  if (sourceIdentity(source) !== identity) throw appError(ERR.sessionNotIndexed)
  if (read.body === null) {
    // A turn kept before it grew past the limit can no longer be kept either: its copy leaves with the reason
    if (savedReads.delete(savedTurnKey(file, revision, a.i))) persistDisplay()
    throw appError(ERR.turnTooLong, { bytes: read.bodyBytes, limit: TURN_LIMIT_BYTES })
  }
  const turn: SessionTurn = { blocks: read.body.blocks, bytesRead: read.bytesRead }
  // A body over the keep size is shown but never kept: not in the display copy, and (by the mark) not in the renderer
  const kept = turnKept(read.bodyBytes, TURN_KEEP_BYTES)
  if (!kept) turn.unkept = true
  assertSessionTurn(turn)
  const saved: SavedTurn = { kind: 'turnContent', file, i: a.i, revision, ms: Math.max(1, Math.round(performance.now() - readStarted)),
    bodyBytes: read.bodyBytes, data: turn }
  if (kept) remember(saved)
  // An unkept turn also retires a copy kept earlier under its key: one restored, or kept before the turn grew
  else if (savedReads.delete(savedReadKey(saved))) persistDisplay()
  return turn
})
handle(CMD.searchSessions, searchSessionsArgs, async (a) => {
  if (!scans) throw appError(ERR.engineNotReady)
  // The session set comes from the main process's own statistics (the renderer cannot supply file
  // paths); an unregistered project is naturally empty
  const sessions = perProjectStats.get(mergeKey(a.path))?.sessions ?? []
  const r = await searchProjectSessions(scans, realRoots(), sessions, a.needle, a.fullText)
  assertSearchResult(r)
  return r
})
handle(CMD.readSearchQuestions, noArgs, async () => {
  if (!questionCorpus) throw appError(ERR.engineNotReady)
  await questionCorpus.load()
})
handle(CMD.globalSearch, globalSearchArgs, async (needle) => {
  if (!questionCorpus) throw appError(ERR.engineNotReady)
  const r = await questionCorpus.search(needle)
  assertGlobalSearchResult(r)
  return r
})
handle(CMD.readMemoryFile, memoryFileArg, async (file) => {
  if (FETCH_DELAY_MS > 0) await new Promise((r) => setTimeout(r, FETCH_DELAY_MS))
  admitMemoryFile(guardState(), file)
  let raw: string
  try {
    raw = readFileSync(file, 'utf8')
  } catch {
    throw appError(ERR.memoryFileUnreadable)
  }
  // Only report whether it was truncated; the renderer appends the marker in the current language
  // (ticket 07)
  const text = raw.length > 500_000
    ? { text: raw.slice(0, 500_000), truncated: true }
    : { text: raw, truncated: false }
  remember({ kind: 'memoryContent', file, data: text })
  return text
})
handle(CMD.copyText, copyTextArgs, (text) => {
  clipboard.writeText(text)
})

handle(CMD.revealSessionFile, revealSessionArg, (file) => {
  shell.showItemInFolder(file)
})

// Asked for a file URL, the system answers with the program it would open that path with; it opens nothing (measured on
// Electron 43.2.0). It rejects for a path it has no program for
const openerOf = async (path: string): Promise<string | null> => {
  try {
    return (await app.getApplicationInfoForProtocol(pathToFileURL(path).href)).path
  } catch {
    return null
  }
}
handle(CMD.openProjectDir, openProjectDirArg, async (path) => {
  const opening = await projectDirOpening(path, app.getPath('home'), { directory: realDirectory, opener: openerOf })
  if (!opening.ok) throw appError(opening.code)
  listedProject(guardState(), path)
  if (opening.how === 'show') shell.showItemInFolder(opening.dir)
  else if ((await shell.openPath(opening.dir)) !== '') throw appError(ERR.projectDirNotOpened)
})

// The renderer names the target of an install or uninstall, so it goes only into a project the current snapshot lists
// (skill-install R3): the restored one until the first scan completes, which is the snapshot the renderer shows then
const listedProjects = (): ProjectEntry[] => current?.projects ?? []
handle(CMD.installSkill, installSkillArgs, (args): SkillLandingResult[] => installIntoListedProject(realRoots(), listedProjects(), args))
handle(CMD.uninstallSkill, uninstallSkillArgs, (args) => uninstallFromListedProject(realRoots(), listedProjects(), args))
// The live projects of the current snapshot: the renderer names the skill, never the paths probed. Before the first
// scan they are the restored snapshot's, or none without one, and the install itself still refuses a same name (A4)
handle(CMD.skillHoldings, skillHoldingsArgs, (name): SkillHoldings => {
  return skillHoldings((current?.projects ?? []).filter((p) => !p.stale).map((p) => p.path), name)
})
// The same live projects, probed for the skills directories an install would change a global library through
// (skill-install R4); the install itself still refuses one the picker has not yet disabled
handle(CMD.skillLibraryDirs, noArgs, (): SkillLibraryDirs => {
  return libraryDirs(realRoots(), (current?.projects ?? []).filter((p) => !p.stale).map((p) => p.path))
})

handle(CMD.listSkillFiles, listSkillFilesArgs, async (a): Promise<ListSkillFilesResult> => {
  if (FETCH_DELAY_MS > 0) await new Promise((r) => setTimeout(r, FETCH_DELAY_MS))
  // The package's root is admitted after the delay, against the registrations of that moment (H8, fail-closed)
  admitSkillPackage(guardState(), a)
  let root: string | null
  if (a.scope === 'plugin') {
    // The skill name is sanitised inside the resolver
    root = resolvePluginSkillRoot(a.pluginRoot as string, a.name)
  } else {
    // The container check (C9, applied to the entry point before resolution) happens inside
    // resolveSkillRoot
    root = resolveSkillRoot({
      side: a.side,
      name: a.name,
      scope: a.scope,
      projectPath: a.projectPath,
      roots: realRoots()
    })
  }
  if (!root) {
    throw appError(ERR.skillPackageUnavailable)
  }
  const listing = listSkillPackageFiles(root)
  const result = { files: listing.files }
  const read: SavedRead = { kind: 'skillFiles', args: a, data: result }
  readRegistry.replace({ owner: savedReadKey(read), skillFiles: listing.files.map(f => f.absPath), memoryFiles: [], projects: [], pluginRoots: [] })
  remember(read)
  return result
})
handle(CMD.readSkillFile, skillFileArg, (absPath): CappedText => {
  try {
    const text = readSkillFileText(absPath)
    remember({ kind: 'skillContent', file: absPath, data: text })
    return text
  } catch {
    throw appError(ERR.skillFileUnreadable)
  }
})

// The preference handlers' logic lives in ./prefs-handlers (injectable, unit tested); this only wires
// them up.
// `store` is passed as a getter rather than an instance: prefsStore is only assigned at whenReady, while
// the channels are registered right now.
const prefsHandlers = createPrefsHandlers({ store: () => prefsStore, theme: nativeTheme })
handle(CMD.getPrefs, noArgs, async () => {
  if (PREFS_DELAY_MS > 0) await new Promise((r) => setTimeout(r, PREFS_DELAY_MS))
  return prefsHandlers.getPrefs()
})
handle(CMD.setTheme, checkedByPrefsHandlers, (theme) => prefsHandlers.setTheme(theme))
handle(CMD.setLanguage, checkedByPrefsHandlers, (language) => {
  try {
    return prefsHandlers.setLanguage(language)
  } finally {
    // **The menu must be rebuilt**, not constructed once at startup (ticket 13): it is a native control,
    // and its copy does not update automatically when the renderer's language changes. A failed write
    // included: the language is in effect until a restart, and the menu stays with the window
    applyMenu()
  }
})
handle(CMD.setTrendChoice, checkedByPrefsHandlers, (choice) => prefsHandlers.setTrendChoice(choice))
handle(CMD.setMode, checkedByPrefsHandlers, (mode) => prefsHandlers.setMode(mode))
// App updates (app-update): the controller owns the lifecycle; these only read it and pass on the click
handle(CMD.getUpdateState, noArgs, (): UpdateState => updates?.state() ?? IDLE_UPDATE)
handle(CMD.installUpdate, noArgs, () => {
  updates?.install()
})
handle(CMD.checkForUpdates, noArgs, (): Promise<CheckOutcome> => settingsChecks?.check() ?? Promise.resolve({ kind: 'unavailable' }))
handle(CMD.getSettingsCheck, noArgs, (): SettingsCheck => settingsChecks?.state() ?? { checking: false, outcome: null })
handle(CMD.setAutoCheckUpdates, checkedByPrefsHandlers, (on) => prefsHandlers.setAutoCheckUpdates(on))
// Codex's plan usage from OpenAI (plan-usage::REQ-013, REQ-007/AC-04): turned off, the next scan starts no read; a read
// under way finishes (CodexOnline)
handle(CMD.setCodexUsageOnline, checkedByPrefsHandlers, (on) => prefsHandlers.setCodexUsageOnline(on))
// The refresh of Claude Code's usage (plan-usage::REQ-013/AC-04): turned off, none starts; a run under way finishes
handle(CMD.setClaudeUsageRefresh, checkedByPrefsHandlers, (on) => prefsHandlers.setClaudeUsageRefresh(on))
handle(CMD.getCodexSignInRefused, noArgs, (): boolean => codexRefused)
handle(CMD.recordTiming, timingArg, (seen) => timings?.record(seen))
const PRELOAD = join(__dirname, '../preload/index.cjs')

/** Rebuild the application menu in the currently effective language; must be called again after a
 * language change */
function applyMenu(): void {
  const send = (channel: string) => (): void => mainWindow?.webContents.send(channel)
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(
      buildMenuTemplate(
        initialLanguage(),
        { openSettings: send(EVT.menuOpenSettings), checkForUpdates: () => void menuCheck(), openSearch: send(EVT.menuOpenSearch) },
        updateChoice() !== null
      )
    )
  )
}

/**
 * "Check for Updates…" in the application menu (app-update::REQ-005): the main process's own check, which
 * joins one in flight like any other (US-003/AC-05); its outcome, the update found or the update already in
 * flight reaches the renderer as a notice, answered with a toast (US-003/AC-01, AC-04)
 */
async function menuCheck(): Promise<void> {
  const outcome: CheckOutcome = await (updates?.check() ?? Promise.resolve({ kind: 'unavailable' }))
  sendUpdateNotice({ code: 'menuCheck', outcome })
}

function sendUpdateNotice(notice: UpdateNotice): void {
  // Exit validation, the same rule as every other payload (ADR-0001)
  if (!parseUpdateNotice(notice)) throw appError(ERR.contractType, { path: 'updateNotice', expect: 'UpdateNotice' })
  mainWindow?.webContents.send(EVT.updateNotice, notice)
}

/** The effective language at window creation = the preference + the system language list. The system is
 * only consulted when the preference is "follow system" */
function initialLanguage(): Language {
  const pref = prefsStore?.get().language ?? DEFAULT_PREFS.language
  return effectiveLanguage(pref, systemPreferredLanguages())
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 800,
    minHeight: 520,
    title: 'Agentshed',
    show: !QUIET,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: !QUIET,
      // The effective language is created together with the window so the renderer has the correct
      // language on its **first frame**.
      // Fetching it asynchronously over IPC would make the first frame the default language and then
      // jump the whole page once —
      // a theme change is just a recolour and is hard to notice, whereas a language change moves
      // every word, and that has to be avoided.
      additionalArguments: [
        `${TREND_CHOICE_ARG}${trendChoiceArg(prefsHandlers.getPrefs())}`,
        `${KEPT_TURNS_ARG}${KEPT_TURNS}`,
        `${LANG_ARG}${initialLanguage()}`,
        `${SYS_LANGS_ARG}${systemPreferredLanguages().join(',')}`,
        `${APP_VERSION_ARG}${app.getVersion()}`,
        `${UPDATES_ARG}${updateChoice() ? 1 : 0}`,
        `${TIMINGS_ARG}${timings ? 1 : 0}`
      ]
    }
  })
  // The display copy waits while the window has focus, and is written once it has none (agents-overview::REQ-008)
  mainWindow.on('focus', () => displayStore?.focusChanged(true))
  mainWindow.on('blur', () => displayStore?.focusChanged(false))
  mainWindow.on('hide', () => displayStore?.focusChanged(false))
  mainWindow.on('minimize', () => displayStore?.focusChanged(false))
  mainWindow.on('closed', () => {
    mainWindow = null
    displayStore?.focusChanged(false)
  })
  // The page is loaded once as the window opens, and anew each time after that
  mainWindow.webContents.once('did-navigate', () => {
    mainWindow?.webContents.on('did-navigate', () => timings?.reloaded())
  })
  if (process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void mainWindow.loadURL(`app://${APP_HOST}/index.html`) // #18: no file://
  }
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  }
})

// Host security guards (the official Security Checklist #5/#12/#13/#14/#15; the decision layer is in
// security.ts).
// Hung off web-contents-created rather than a single window: this covers every webContents, and new ones
// are governed automatically.
// The criteria and the item-by-item status are in docs/ops/electron-security.md.
app.on('web-contents-created', (_e, contents) => {
  installNavigationGuards(contents, process.env['ELECTRON_RENDERER_URL'])
})

void app.whenReady().then(() => {
  if (!gotTheLock) return
  // Ahead of everything below: it notes when the app's own work begins (operation-timings::REQ-001/AC-01)
  timings = openTimings({
    dir: app.getPath('userData'),
    version: app.getVersion(),
    packaged: app.isPackaged,
    env: process.env,
    created: process.getCreationTime(),
    now: Date.now,
    log: (line) => console.error(`[timings] ${line}`)
  })
  powerMonitor.on('suspend', () => timings?.suspended())
  // Packaged macOS apps use the bundle icon; unpackaged runs use the development artwork.
  if (process.platform === 'darwin' && !app.isPackaged) {
    const icon = nativeImage.createFromPath(join(__dirname, '../../build/icon-dev.png'))
    if (!icon.isEmpty()) app.dock?.setIcon(icon)
  }
  installPermissionGuards(session.defaultSession)
  installCsp(session.defaultSession, Boolean(process.env['ELECTRON_RENDERER_URL']))
  // Handlers must be registered before the window is built (loadURL app://…); __dirname = out/main, and
  // the build output is in out/renderer
  registerAppProtocol(join(__dirname, '../renderer'))
  prefsStore = new PrefsStore(app.getPath('userData'))
  // Must come **before** building the window: themeSource decides how the first frame evaluates
  // prefers-color-scheme,
  // and setting it afterwards renders one frame in the system's light/dark and then jumps the whole page
  // once (the spec's implementation decision)
  applyAppearanceMode(nativeTheme, prefsStore.get().mode)
  // Scans run on the scan worker (ADR-0043), which starts the parse workers itself (#159): every core but
  // one, up to four, the four set by the project owner on 2026-11-16 (#453). The files go to them largest first.
  // Measured on an instrumented packaged cold scan of 7,454 files, 21.0 GB of lines once decompressed (#453): the
  // four finished within 1 ms of each other, 8.9 s of parsing for 34.6 s of parse work, while the largest file alone
  // took 4.9 s, so the work over the workers bounds the time, not the largest file.
  // The engine module (ADR-0046): the scan worker, its parse workers and, after a worker failure, this process load it;
  // this process also writes the display copy through it
  const engine = {
    path: engineModulePath({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, mainDir: __dirname, env: process.env }),
    build: ENGINE_BUILD
  }
  scans = startScans({
    script: join(__dirname, 'scan-worker.js'),
    parseScript: join(__dirname, 'parse-worker.js'),
    cacheDir: app.getPath('userData'),
    poolSize: Math.min(4, Math.max(1, availableParallelism() - 1)),
    engine,
    // What a stored group result came from (token-stats, Implementation Decisions, Cache)
    combination: scanCombination(app.isPackaged, app.getVersion())
  })
  // The listed set as it stands: the snapshot's projects, stale ones included, with each one's listed
  // sessions — the restored ones until the first scan completes (global-search S2)
  questionCorpus = new QuestionCorpus(scans, () => ({ roots: realRoots(), projects: corpusProjects(current?.projects ?? [], perProjectStats) }), {
    pause: FETCH_DELAY_MS > 0 ? () => new Promise((r) => setTimeout(r, FETCH_DELAY_MS)) : undefined
  })
  // The accounting stamp (ADR-0026): the application version covers combination-layer changes, the cache
  // structure version covers parser changes — together they identify the accounting code, so a lower
  // figure under the same stamp can only mean the data shrank
  archive = new UsageArchive(app.getPath('userData'), { stamp: `${app.getVersion()}+c${CACHE_VERSION}` })
  displayStore = new DisplayStore(app.getPath('userData'), { write: engineWrite(engine), savedInstructionPaths: savedInstructionPaths(realRoots()) })
  const restored = displayStore.get()
  current = restored.snapshot
  perProjectStats = new Map(restored.stats)
  sessionWhitelist = new Set(restored.sessionFiles)
  for (const stats of perProjectStats.values()) for (const s of stats.sessions) sessionTokens.set(s.file, s.tokens)
  // Restored turns in the order they were kept, so that the total limit in effect now binds a copy saved under another
  savedReads = new Map()
  for (const r of restored.reads) if (r.kind === 'turnContent') keepTurn(r); else savedReads.set(savedReadKey(r), r)
  readRegistry = new ReadRegistry(restored.registrations)
  // A restored Codex reading keeps its source, so a provider reading stays one beside the records (plan-usage::REQ-001/AC-05)
  codexReadings.restore(current?.sides.codex.planUsage)
  const codexHome = realRoots().codexHome
  codexOnline = new CodexOnline({
    enabled: () => prefsStore?.get().codexUsageOnline ?? false,
    home: codexHome,
    readText: async (file) => {
      try { return await readFile(file, 'utf8') } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw e
      }
    },
    signInFile: signInFile({ replaceCodexSignIn: (home, expected, next) => loadEngineModule(engine).replaceCodexSignIn(home, expected, next) }, codexHome),
    // Electron's network stack, which follows the system's proxy settings (plan-usage::REQ-011/AC-02)
    fetch: (url, init) => net.fetch(url, init),
    now: Date.now,
    log: (line) => console.error(`[plan-usage] ${line}`),
    userAgent: `Agentshed/${app.getVersion()}`,
    // Test seams: e2e points the read and the refresh at a local stand-in; a packaged build refuses a launch carrying them
    usageUrl: process.env['AGENTSHED_CODEX_USAGE_URL'] ?? USAGE_URL,
    tokenUrl: process.env['AGENTSHED_CODEX_TOKEN_URL'] ?? TOKEN_URL,
    onReading: (usage) => {
      const codex = codexReadings.provided(usage)
      if (!current || codex === undefined || !changesPlanUsage(current, { codex })) return
      current = withEarlyPlanUsage(current, { codex })
      mainWindow?.webContents.send(EVT.planUsage, { codex })
      persistDisplay()
    },
    onRefused: (refused) => {
      codexRefused = refused
      mainWindow?.webContents.send(EVT.codexSignInRefused, refused)
    }
  })
  claudeRefresh = startClaudeRefresh()
  createWindow()
  applyMenu()
  void doScan().catch((error: unknown) => console.error('[startup] scan failed:', error))
  startUpdates()
  // Automatic snapshot refresh (token-stats sequence E) — since the manual control was removed
  // (2026-08-23) this is the **only** way a running window gets fresh data: focus (throttled) + a timed
  // backstop, both going through doScan, whose in-flight deduplication keeps two triggers that coincide
  // from scanning twice (E2). A trigger that fails keeps the current snapshot and waits for the next one
  // (E3). Injecting the intervals from the environment is a test seam (E5).
  const autoScan = (): void => {
    void doScan().catch((e: unknown) => {
      // E3: silently keep the current snapshot, but leave a trace of the failure — a programming error
      // must not be swallowed without a sound
      // In English: application logs travel with a user's bug report (pasted into an issue) and their
      // readers may not read Chinese;
      // a build script's output stays on the developer's machine, where that reasoning does not apply
      console.error('[auto-rescan] scan failed, keeping the current snapshot:', e)
    })
  }
  setInterval(autoScan, rescanIntervalMs(process.env['AGENTSHED_RESCAN_MS'], 300_000))
  const focusThrottleMs = rescanIntervalMs(process.env['AGENTSHED_FOCUS_RESCAN_MS'], 60_000)
  app.on('browser-window-focus', () => {
    timings?.focused()
    if (shouldRescanOnFocus(Date.now(), lastScanAt, focusThrottleMs)) autoScan()
  })
  app.on('browser-window-blur', () => timings?.blurred())
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

/**
 * The refresh of Claude Code's usage (plan-usage::REQ-014), or null in a run over a fixture home: the real command would
 * query with the developer's own sign-in and write the real ~/.claude.json. Such a run refreshes only with a stand-in for
 * the command, named by a test seam that a packaged build refuses.
 */
function startClaudeRefresh(): ClaudeRefresh | null {
  const standIn = process.env['AGENTSHED_CLAUDE_COMMAND']
  if (process.env['AGENTSHED_HOME_OVERRIDE'] !== undefined && standIn === undefined) return null
  const log = (line: string): void => console.error(`[plan-usage] ${line}`)
  const command = new ClaudeCommand({ env: process.env, user: userInfo, cwd: app.getPath('userData'), log, command: standIn })
  return new ClaudeRefresh({
    enabled: () => prefsStore?.get().claudeUsageRefresh ?? false,
    now: Date.now,
    setTimer: (fn, ms) => {
      const timer = setTimeout(fn, ms)
      return () => clearTimeout(timer)
    },
    run: () => command.run(),
    reread: rereadClaudePlanUsage,
    log
  })
}

/**
 * App updates (ADR-0032, as amended): one check at launch and one every 24 hours while the switch allows,
 * a found update downloading in the background, and the lifecycle pushed to the renderer. A development
 * run has no source and never checks; the e2e seam declares a scripted one (see chooseUpdateSource).
 */
function startUpdates(): void {
  const choice = updateChoice()
  const source = choice?.kind === 'scripted'
    ? scriptedUpdateSource(choice.script)
    : choice ? electronUpdateSource(app.getVersion()) : null
  updates = new UpdateController({
    source,
    autoChecksOn: () => prefsStore?.get().autoCheckUpdates ?? DEFAULT_PREFS.autoCheckUpdates,
    now: () => Date.now(),
    setTimer: (fn, ms) => {
      const timer = setTimeout(fn, ms)
      return () => clearTimeout(timer)
    },
    publish: (state: UpdateState) => {
      // Exit validation, the same rule as every other payload (ADR-0001)
      if (!parseUpdateState(state)) throw appError(ERR.contractType, { path: 'updateState', expect: 'UpdateState' })
      mainWindow?.webContents.send(EVT.updateState, state)
      settingsChecks?.onUpdateState(state)
    },
    notify: sendUpdateNotice
  })
  settingsChecks = new SettingsChecks({
    check: () => updates?.check() ?? Promise.resolve({ kind: 'unavailable' }),
    publish: (state: SettingsCheck) => {
      if (!parseSettingsCheck(state)) throw appError(ERR.contractType, { path: 'settingsCheck', expect: 'SettingsCheck' })
      mainWindow?.webContents.send(EVT.settingsCheck, state)
    },
    // Only a run that checks for updates reads and writes the record: a development run's userData ("agentshed")
    // and the installed copy's ("Agentshed") are one directory on macOS's default case-insensitive volume, and a
    // working build's version must not stand in the installed copy's way
    firstRunAfterUpdate: choice ? recordRunVersion(app.getPath('userData'), app.getVersion()) : false
  })
  updates.start()
  // On waking from sleep, one check if one fell due meanwhile (app-update::REQ-006/AC-02)
  powerMonitor.on('resume', () => updates?.wake())
}

/** Where this run's app updates come from, or null when it never checks (a development run) */
function updateChoice(): ReturnType<typeof chooseUpdateSource> {
  return chooseUpdateSource({ packaged: app.isPackaged, env: process.env })
}

app.on('window-all-closed', () => {
  // A catalogue-style tool has no background duties, so closing every window quits (macOS included)
  app.quit()
})

// Orphan prevention in dev: electron-vite (Ctrl+C) does not kill electron when it exits, and Electron
// swallows SIGINT —
// so poll the parent process and exit once the parent (vite) is gone, avoiding a zombie left in the
// Dock. Dev only.
if (process.env['ELECTRON_RENDERER_URL']) {
  const vitePid = process.ppid
  const parentWatch = setInterval(() => {
    try {
      process.kill(vitePid, 0)
    } catch {
      clearInterval(parentWatch)
      app.quit()
    }
  }, 1000)
}

// Normal quit waits for pending atomic writes, and for the scan worker to stop between two steps of what it is
// doing, so that no cache write is cut short (ADR-0043); the order is settleForQuit's. Forced termination may lose
// only unfinished writes.
let quitFlushed = false
app.on('before-quit', (event) => {
  const store = displayStore
  if (quitFlushed || !store) return
  event.preventDefault()
  const flush = (): Promise<void> => store.flush().catch((error: unknown) => console.error('[display-cache] quit flush failed:', error))
  void settleForQuit(flush, () => scans?.close() ?? Promise.resolve(), () => codexOnline?.settle() ?? Promise.resolve()).finally(() => {
    quitFlushed = true
    app.quit()
  })
})
