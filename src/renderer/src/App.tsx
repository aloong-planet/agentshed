import type { StartupStatus } from '@shared/display-data'
import { StartupHint, StartupContext } from './StartupHint'
import { useDisplayClock } from './DisplayClock'
import { displayQuery, hydrateDisplayQueries } from './display-queries'
import { Suspense, useEffect, useLayoutEffect, useRef, useState, useTransition, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { invalidateOnSnapshot } from './query-client'
import type { AgentSide, Snapshot } from '@shared/domain'
import { withEarlyPlanUsage } from '@shared/early-plan-usage'
import type { TrendChoice } from '@shared/trend'
import type { UsageWindow } from '@shared/usage'
import { TrendChoiceContext } from './TrendChoice'
import { DEFAULT_PREFS, type Prefs } from '@shared/prefs'
import { backfillPrefs, type PrefKey } from './prefs-backfill'
import { LanguageProvider } from './language'
import {
  DEFAULT_MODE,
  DEFAULT_THEME,
  type AppearanceMode,
  type AppearanceTheme
} from '@shared/appearance'
import { dictOf, effectiveLanguage, type Language, type LanguagePreference } from '@shared/i18n'
import { ProjectsPane, type ListArrival } from './ProjectsPane'
import { sideArrival } from './side-arrival'
import { AgentsPane } from './AgentsPane'
import { AgentsSkeleton, ProjectsSkeleton } from './StartupSkeleton'
import { DetailPane } from './DetailPane'
import { NO_FIGURES, windowFigures, type WindowFigures } from './project-figures'
import { SessionPane } from './SessionPane'
import { GlobalSearchPane } from './GlobalSearchPane'
import { fetchSessionPage, sessionPageQueryKey } from './session-page-query'
import { SettingsPane } from './SettingsPane'
import { timings } from './timings'
import { Toasts, toast } from './Toast'
import { UpdateSlot } from './UpdateSlot'
import { Folder, MousePointerClick, RobotFace, Search, Settings } from './icons'

type Dim = 'agents' | 'projects' | 'search' | 'settings'

/** The session on the project stage, with how it was opened: replacing or leaving it replaces both at once */
type OpenSession = {
  file: string
  /** Ticket 08: going straight to a search hit — which question to locate when the page opens (from 1; null =
   * no locating) */
  focusQ: number | null
  /** Opened directly from a global search hit, so its page offers the way back to the results and on into the
   * project (global-search US-003). A session reached any other way — the fork banner's parent, a session
   * opened inside a project — is a new value without it; the rail leaves the value alone, so leaving for the
   * search page and coming back keeps the session with its exits (J7) */
  fromSearch: boolean
}

function applyTheme(theme: AppearanceTheme): void {
  document.documentElement.dataset.theme = theme
}

function applyLang(lang: Language): void {
  document.documentElement.lang = dictOf(lang).htmlLang
}

/**
 * Holds the window selected on a project's Overview for as long as you stay in Projects (token-stats G11). It sits in the
 * Projects dimension's detail slot, above the choice between the session page and the project's pane: neither unmounts it,
 * and leaving the dimension does, so no way out has to clear anything. A click re-renders this slot, not the project list.
 */
function ProjectWindow({
  children
}: {
  children: (win: UsageWindow, onWin: (win: UsageWindow) => void) => ReactNode
}): JSX.Element {
  const [win, setWin] = useState<UsageWindow>('all')
  return <>{children(win, setWin)}</>
}

export function App(): JSX.Element {
  const now = useDisplayClock()
  const [startup, setStartup] = useState<StartupStatus>('scanning')
  const [dim, setDim] = useState<Dim>('agents')
  const [snap, setSnap] = useState<Snapshot | null>(null)
  // Every project's figures, held beside the snapshot and replaced with it: a scan's, or before the first scan of a run
  // the ones saved with the restored snapshot (project-detail::REQ-005)
  const [figures, setFigures] = useState<WindowFigures>(NO_FIGURES)
  const queryClient = useQueryClient()
  // `selected` drives the projects list highlight and updates immediately on a click. `shownProject`
  // drives what the detail slot actually renders and is updated inside a Transition (ADR-0028,
  // project-detail T1): while the next project's detail is suspended, React keeps showing the pane
  // built from the last-committed `shownProject`, so the previous project's page stays on screen and
  // only the highlight moves at once. The same Transition wraps opening, jumping and leaving a
  // session (session-view P1, P2, P8) — one function for every update that can change what the
  // detail slot's Suspense boundary renders.
  const [selected, setSelected] = useState<string | null>(null)
  const [shownProject, setShownProject] = useState<string | null>(null)
  const [paneTurning, startPaneTransition] = useTransition()
  // Session page view state (ticket 04): when non-empty, the project detail area is replaced wholesale
  // by the session page; switching project exits it
  const [openSession, setOpenSession] = useState<OpenSession | null>(null)
  // Leaving a session page for a project lands on the "Sessions" section rather than the overview: by the pane
  // header's back control ("Back to <project> · Sessions"), or by selecting a project in the list. Once: the pane reads it
  // only when it mounts, and every other way to a new pane clears it first (project-detail::REQ-004/AC-02)
  const [landOnSessions, setLandOnSessions] = useState(false)
  // A project selected from a global search hit has its row scrolled into view in the project list
  // (projects-list C8); a one-shot request the list clears once it has done it
  const [revealSelected, setRevealSelected] = useState(false)
  // Opening the list from a side card's project count (projects-list::REQ-002): the filters it mounts with. Every other
  // way in clears them, so it opens on all sides
  const [listArrival, setListArrival] = useState<ListArrival | null>(null)
  // The pending jump from a global search hit: a later click, or leaving the search page, supersedes it
  const jumpSeq = useRef(0)
  // The number the last jump got. While it is still the current one, a hit can be clicked only with that jump's session on
  // its way: once the session is open no hit is on screen, and every way back to one takes a new number
  const lastJump = useRef(-1)
  // The application menu's "Search Sessions…" asks the search page's box for the focus: a request the page
  // answers whether it mounts now or is already on screen (global-search US-004/AC-01)
  const [searchFocus, setSearchFocus] = useState(0)
  const [theme, setTheme] = useState<AppearanceTheme>(DEFAULT_THEME)
  // The mode is only used to render the segmented control's selected state: the effective light/dark is
  // decided by the main process's themeSource,
  // and the renderer writes no DOM attribute from it (see the implementation decisions in
  // docs/specs/appearance.md)
  const [mode, setMode] = useState<AppearanceMode>(DEFAULT_MODE)
  // The effective language is computed by the main process at window creation and passed in through the
  // launch arguments, so it is **correct on the first frame** —
  // fetching it asynchronously after mount would make the first frame the default language and then jump
  // the whole page once.
  const [lang, setLang] = useState<Language>(window.agentshed.initialLanguage)
  // The language preference (which may be "follow system") is only needed by the selector, so fetching it
  // asynchronously is fine and does not affect the first frame
  const [langPref, setLangPref] = useState<LanguagePreference>('system')
  const [trendChoice, setTrendChoice] = useState<TrendChoice>(window.agentshed.initialTrendChoice)
  // The automatic update checks switch (app-update::US-002); the main process reads the stored value itself
  const [autoCheckUpdates, setAutoCheckUpdates] = useState<boolean>(DEFAULT_PREFS.autoCheckUpdates)
  // Reading Codex's usage from OpenAI (plan-usage::REQ-013); the main process reads the stored value at each scan
  const [codexUsageOnline, setCodexUsageOnline] = useState<boolean>(DEFAULT_PREFS.codexUsageOnline)
  const [claudeUsageRefresh, setClaudeUsageRefresh] = useState<boolean>(DEFAULT_PREFS.claudeUsageRefresh)
  const t = dictOf(lang)
  // Preferences the user has already changed by hand: the echo of the getPrefs call made at mount must
  // not overwrite them (#61).
  // Recorded per field rather than as a single flag; the reasoning is in backfillPrefs.
  const touchedPrefs = useRef<Set<PrefKey>>(new Set())
  // A live mirror of the preference states: the backfill happens inside an effect callback, and
  // that effect has an empty dependency list, so
  // its closure captured the values as of mount. The same use as cursorRef in LanguageSelect.
  const prefsRef = useRef<Prefs>({ theme, language: langPref, mode, ...trendChoice, autoCheckUpdates, codexUsageOnline, claudeUsageRefresh })
  const langRef = useRef<Language>(lang)
  useLayoutEffect(() => {
    prefsRef.current = { theme, language: langPref, mode, ...trendChoice, autoCheckUpdates, codexUsageOnline, claudeUsageRefresh }
    langRef.current = lang
  })
  /** A preference that did not save: the sentence in the language on screen when the failure arrives, which may not be
   * the one the click's render closed over (a language switch, or one made while the write was in flight) */
  const saveFailed = (key: 'saveTrendSpanFailed' | 'saveThemeFailed' | 'saveModeFailed' | 'saveLanguageFailed' | 'saveAutoCheckUpdatesFailed' | 'saveCodexUsageOnlineFailed' | 'saveClaudeUsageRefreshFailed'): void => {
    toast('err', dictOf(langRef.current).toast[key])
  }
  /** A rail entry (or the application menu's equivalent): drops a pending jump from a search hit */
  const navigate = (d: Dim): void => {
    jumpSeq.current++
    setListArrival(null)
    // Moving between dimensions ends the landing: the pane that read it unmounts, or a return still held on its fetch is
    // overtaken and draws no page, so the next page starts on the overview. Every way back to Projects comes through here
    // or a search hit, which clears it too, so the application menu's entries need no line of their own, and neither does a
    // side card, reached only from the agents page
    if (d !== dim) setLandOnSessions(false)
    setDim(d)
  }

  /**
   * Going from a global search hit to its session inside its project (global-search US-002): one
   * transitioned update switches to Projects, selects the project and opens the session at the hit's
   * question. The session page is fetched first, so the search page stays on screen until that page can be
   * drawn whole; a session with a saved or cached page opens at once (US-002/AC-03, session-view P1, P4).
   */
  const openFromSearch = (project: string, file: string, q: number | null): void => {
    timings?.began('open-session', file, jumpSeq.current === lastJump.current)
    const seq = ++jumpSeq.current
    lastJump.current = seq
    const go = (): void => {
      if (seq !== jumpSeq.current) return // a later click won; its page is kept in the cache (P8)
      startPaneTransition(() => {
        setListArrival(null)
        setDim('projects')
        setSelected(project)
        setShownProject(project)
        setOpenSession({ file, focusQ: q, fromSearch: true })
        setLandOnSessions(false)
        setRevealSelected(true)
      })
    }
    const page = displayQuery(queryClient, sessionPageQueryKey(file), () => fetchSessionPage(file))
    if (queryClient.getQueryData(page.queryKey) !== undefined || page.initialData() !== undefined) go()
    else void queryClient.fetchQuery(page).then(go, go)
  }

  /**
   * A side card's project count: one transitioned update switches to Projects on that side's projects and clears a
   * selection not registered there, so no frame shows all sides or a cleared stage under the old dimension
   * (projects-list::REQ-002/AC-06). It supersedes a pending jump from a search hit, like a rail click.
   */
  const openSideProjects = (side: AgentSide): void => {
    jumpSeq.current++
    const { showStale, keepSelection } = sideArrival(snap?.projects ?? [], side, selected)
    startPaneTransition(() => {
      setListArrival({ side, showStale })
      setDim('projects')
      // The list opens at its top: a reveal request a hit left behind, with no list mounted to take it, is not for here
      setRevealSelected(false)
      if (!keepSelection) {
        setSelected(null)
        setShownProject(null)
        setOpenSession(null)
      }
    })
  }

  const selectProject = (p: string | null): void => {
    // The page already on the stage is nothing to wait for
    if (p !== null && (p !== shownProject || openSession !== null)) timings?.began('open-project', p, paneTurning)
    setSelected(p)
    // From a session page the project's pane is new, and lands on Sessions. With a project on the stage, its tabs on screen
    // or not, the pane stays mounted and keeps its tab, whatever this says
    const fromSession = openSession !== null
    startPaneTransition(() => {
      setShownProject(p)
      setOpenSession(null)
      setLandOnSessions(fromSession)
    })
  }

  /**
   * A click on the project stage's page belongs to the project on screen. A switch to another project may be pending, so
   * the update takes the stage and the list's highlight back to it: the later click wins (project-detail T14)
   */
  const turnInProject = (update: () => void): void => {
    setSelected(shownProject)
    startPaneTransition(() => {
      setShownProject(shownProject)
      update()
    })
  }

  /** Opening a session inside its project: from the project's page, or from another session's */
  const openInProject = (file: string, focusQ?: number): void => {
    timings?.began('open-session', file, paneTurning)
    turnInProject(() => setOpenSession({ file, focusQ: focusQ ?? null, fromSearch: false }))
  }

  /** Leaving the session page for its project's Sessions tab: the back control, and the way on into the
   * project from a session opened from global search (global-search US-003/AC-03) */
  const backToProject = (): void => {
    turnInProject(() => {
      setOpenSession(null)
      setLandOnSessions(true)
    })
  }

  useEffect(() => {
    applyTheme(DEFAULT_THEME)
    applyLang(window.agentshed.initialLanguage)
    let alive = true
    void window.agentshed.getPrefs().then((p) => {
      if (!alive) return
      // This echo reflects the disk state **at the moment the request was made**; if the user changed a
      // field before it resolved,
      // that field keeps the local value while the rest still take the echo (#61)
      const next = backfillPrefs(prefsRef.current, p, touchedPrefs.current)
      setTheme(next.theme)
      applyTheme(next.theme)
      setLangPref(next.language)
      setMode(next.mode)
      const { trendUnit, trendSpan, trendWeeks, trendMonths } = next
      setTrendChoice({ trendUnit, trendSpan, trendWeeks, trendMonths })
      setAutoCheckUpdates(next.autoCheckUpdates)
      setCodexUsageOnline(next.codexUsageOnline)
      setClaudeUsageRefresh(next.claudeUsageRefresh)
    })
    // The usage archive's file failed (token-stats C4). The main process answers true once in a run, so asking is safe from
    // anywhere: at mount for a failure before this window subscribed, with each snapshot for one after, and on focus for
    // one that came with no focus, since a toast nobody sees would be the only one this run
    const tellArchiveFailure = (): void => {
      if (!document.hasFocus()) return
      void window.agentshed.takeArchiveNotice().then((due) => {
        if (due) toast('err', dictOf(langRef.current).toast.archiveFileFailed)
      }).catch(() => {})
    }
    window.addEventListener('focus', tellArchiveFailure)
    const show = (s: Snapshot, from: 'saved' | 'scan'): void => {
      timings?.took(from)
      setSnap(s)
    }
    let liveSnapshot = 0
    let liveStatus = false
    const offStatus = window.agentshed.onStartupStatus((status) => { liveStatus = true; setStartup(status) })
    const off = window.agentshed.onSnapshot((s, scanned) => {
      liveSnapshot++
      setStartup('ready')
      show(s, 'scan')
      setFigures(windowFigures(scanned, true))
      invalidateOnSnapshot(queryClient, s.projects)
      tellArchiveFailure()
    })
    // Plan usage read ahead of a scan lands on the snapshot shown (plan-usage::REQ-009/AC-03); none shown yet, the main
    // process has laid it onto the copy the window is about to restore
    const offPlanUsage = window.agentshed.onPlanUsage((early) => setSnap((shown) => (shown ? withEarlyPlanUsage(shown, early) : shown)))
    tellArchiveFailure()
    async function restore(): Promise<void> {
      const generation = liveSnapshot
      try {
        const { display, status } = await window.agentshed.getStartup()
        if (!alive) return
        // A scan can finish between request and response. Request its authoritative bootstrap rather
        // than hydrating obsolete sessions or throwing away all the unrelated saved page contents.
        if (generation !== liveSnapshot) { await restore(); return }
        if (!liveStatus) setStartup(status)
        hydrateDisplayQueries(queryClient, display.reads)
        // What the main process holds now: a scan's once one has completed in this run (a reloaded window), and until
        // then the saved ones
        if (!liveSnapshot) setFigures(windowFigures(display.stats, status === 'ready'))
        if (!liveSnapshot && display.snapshot) show(display.snapshot, status === 'ready' ? 'scan' : 'saved')
        else if (!display.snapshot) {
          const s = await window.agentshed.getSnapshot()
          if (alive && !liveSnapshot) show(s, 'scan')
        }
      } catch {
        if (!alive) return
        void window.agentshed.getSnapshot().then((s) => {
          if (alive && !liveSnapshot) show(s, 'scan')
        }).catch(() => {})
      }
    }
    void restore()
    // The application menu's entry points into the app (ticket 13; global-search US-004): each behaves exactly
    // like the same-named operation on the rail, going through the same state and functions rather than a
    // second set; "Search Sessions…" also asks the search page's box for the focus
    const offSettings = window.agentshed.onMenuOpenSettings(() => {
      jumpSeq.current++
      setDim('settings')
    })
    const offSearch = window.agentshed.onMenuOpenSearch(() => {
      jumpSeq.current++
      setDim('search')
      setSearchFocus((n) => n + 1)
    })
    return () => {
      alive = false
      window.removeEventListener('focus', tellArchiveFailure)
      off()
      offStatus()
      offPlanUsage()
      offSettings()
      offSearch()
    }
  }, [queryClient])

  // Of the pages, the agents' and the projects' show a snapshot's figures
  useLayoutEffect(() => timings?.changed(snap, dim === 'agents' || dim === 'projects'), [snap, dim])

  // The project on the project stage, for its session page's name and stale flag
  const shown = snap?.projects.find((p) => p.path === shownProject)

  async function onTrendChoice(choice: TrendChoice): Promise<void> {
    // The choice is saved whole, so every one of its fields is the user's from here on
    for (const field of ['trendUnit', 'trendSpan', 'trendWeeks', 'trendMonths'] as const) touchedPrefs.current.add(field)
    prefsRef.current = { ...prefsRef.current, ...choice }
    setTrendChoice(choice)
    try {
      // Main-process writes are synchronous and ordered. Responses are acknowledgements only:
      // an earlier response must never replace a more recent user choice.
      await window.agentshed.setTrendChoice(choice)
    } catch {
      saveFailed('saveTrendSpanFailed')
    }
  }

  async function onTheme(s: AppearanceTheme): Promise<void> {
    // Apply locally first, then persist: there is no intermediate state where only the settings page is
    // reskinned; on failure, re-read or toast
    touchedPrefs.current.add('theme')
    setTheme(s)
    applyTheme(s)
    try {
      const p = await window.agentshed.setTheme(s)
      setTheme(p.theme)
      applyTheme(p.theme)
    } catch {
      saveFailed('saveThemeFailed')
    }
  }

  async function onMode(m: AppearanceMode): Promise<void> {
    // Unlike the theme: light/dark takes effect when the main process sets themeSource, so the
    // renderer has nowhere to "apply locally first".
    // So the selected state is updated optimistically and the persistence result then wins
    touchedPrefs.current.add('mode')
    setMode(m)
    try {
      const p = await window.agentshed.setMode(m)
      setMode(p.mode)
    } catch {
      saveFailed('saveModeFailed')
    }
  }

  async function onAutoCheckUpdates(on: boolean): Promise<void> {
    // Takes effect at once, with no save button (app-update::REQ-003/AC-03): the main process reads the
    // stored value at each automatic check. Optimistic, and the stored result then wins, as for the mode
    touchedPrefs.current.add('autoCheckUpdates')
    setAutoCheckUpdates(on)
    try {
      const p = await window.agentshed.setAutoCheckUpdates(on)
      setAutoCheckUpdates(p.autoCheckUpdates)
    } catch {
      saveFailed('saveAutoCheckUpdatesFailed')
    }
  }

  async function onCodexUsageOnline(on: boolean): Promise<void> {
    // As the automatic update checks: optimistic, and the stored result then wins (plan-usage::REQ-013/AC-03)
    touchedPrefs.current.add('codexUsageOnline')
    setCodexUsageOnline(on)
    try {
      const p = await window.agentshed.setCodexUsageOnline(on)
      setCodexUsageOnline(p.codexUsageOnline)
    } catch {
      saveFailed('saveCodexUsageOnlineFailed')
    }
  }

  async function onClaudeUsageRefresh(on: boolean): Promise<void> {
    // As the read of Codex's usage (plan-usage::REQ-013/AC-04)
    touchedPrefs.current.add('claudeUsageRefresh')
    setClaudeUsageRefresh(on)
    try {
      const p = await window.agentshed.setClaudeUsageRefresh(on)
      setClaudeUsageRefresh(p.claudeUsageRefresh)
    } catch {
      saveFailed('saveClaudeUsageRefreshFailed')
    }
  }

  async function onLanguage(next: LanguagePreference): Promise<void> {
    // The effective language can be computed locally (the system language list arrives with the window),
    // so it is applied immediately and then persisted,
    // the same rule as the theme: no intermediate state where the settings page changed and
    // nothing else did
    const eff = effectiveLanguage(next, window.agentshed.systemLanguages)
    touchedPrefs.current.add('language')
    setLangPref(next)
    setLang(eff)
    applyLang(eff)
    // The notice is written in the language **after** the switch, or switching to English would pop up a
    // sentence in the previous language
    const nt = dictOf(eff)
    toast(
      'ok',
      next === 'system'
        ? nt.toast.languageFollowSystem(nt.languageName)
        : nt.toast.languageSwitched(nt.languageName)
    )
    try {
      const p = await window.agentshed.setLanguage(next)
      setLangPref(p.language)
    } catch {
      saveFailed('saveLanguageFailed')
    }
  }

  return (
    <LanguageProvider lang={lang}>
    <StartupContext.Provider value={startup}>
    <TrendChoiceContext.Provider value={{ choice: trendChoice, onChoice: (choice) => void onTrendChoice(choice) }}>
    <div className={`app dim-${dim}`}>
      <nav className="rail">
        <button
          className={`ri ${dim === 'agents' ? 'on' : ''}`}
          title={t.rail.agents}
          onClick={() => navigate('agents')}
        >
          <RobotFace size={17} />
        </button>
        <button
          className={`ri ${dim === 'projects' ? 'on' : ''}`}
          title={t.rail.projects}
          onClick={() => navigate('projects')}
        >
          <Folder size={17} />
        </button>
        <button
          className={`ri ${dim === 'search' ? 'on' : ''}`}
          title={t.rail.search}
          onClick={() => navigate('search')}
        >
          <Search size={17} />
        </button>
        <div className="rail-bottom">
          <UpdateSlot />
          <button
            className={`ri set ${dim === 'settings' ? 'on' : ''}`}
            title={t.rail.settings}
            onClick={() => navigate('settings')}
          >
            <Settings size={17} />
          </button>
        </div>
      </nav>
      <main className="stage">
        {dim === 'settings' ? (
          <SettingsPane
              theme={theme}
              onTheme={(s) => void onTheme(s)}
              mode={mode}
              onMode={(m) => void onMode(m)}
              language={langPref}
              onLanguage={(l) => void onLanguage(l)}
              autoCheckUpdates={autoCheckUpdates}
              onAutoCheckUpdates={(on) => void onAutoCheckUpdates(on)}
              codexUsageOnline={codexUsageOnline}
              onCodexUsageOnline={(on) => void onCodexUsageOnline(on)}
              claudeUsageRefresh={claudeUsageRefresh}
              onClaudeUsageRefresh={(on) => void onClaudeUsageRefresh(on)}
            />
        ) : dim === 'search' ? (
          <GlobalSearchPane snap={snap} onOpen={openFromSearch} focusRequest={searchFocus} />
        ) : dim === 'agents' ? (
          snap === null ? (
            <AgentsSkeleton />
          ) : (
            <AgentsPane snap={snap} onOpenSide={openSideProjects} />
          )
        ) : snap === null ? (
          <ProjectsSkeleton />
        ) : (
          <ProjectsPane
            snap={snap}
            selected={selected}
            onSelect={selectProject}
            revealSelected={revealSelected}
            onRevealed={() => setRevealSelected(false)}
            arrival={listArrival}
            detail={
              <ProjectWindow>
                {(win, onWin) => (
                  // The detail slot's one Suspense boundary (ADR-0028): the slot is already revealed when a
                  // switch happens, so the Transition around `shownProject` holds this boundary's last
                  // committed content instead of ever reaching the fallback (project-detail T1). The
                  // fallback draws nothing and is reachable only by a key change made outside a Transition.
                  <Suspense fallback={null}>
                    {shownProject && openSession ? (
                      <SessionPane
                        file={openSession.file}
                        focusQ={openSession.focusQ}
                        projectName={shown?.name ?? shownProject}
                        projectDir={shownProject}
                        stale={shown?.stale ?? false}
                        now={now}
                        onBack={backToProject}
                        onOpenSession={openInProject}
                        exits={
                          openSession.fromSearch
                            ? { stale: shown?.stale ?? false, onBackToSearch: () => navigate('search'), onGoToProject: backToProject }
                            : undefined
                        }
                      />
                    ) : shownProject ? (
                      <DetailPane
                        snap={snap}
                        figures={figures}
                        path={shownProject}
                        initialTab={landOnSessions ? 'sessions' : undefined}
                        win={win}
                        onWin={onWin}
                        onOpenSession={openInProject}
                      />
                    ) : (
                      <div className="startup-project-placeholder">
                        <div className="startup-project-heading"><b>Agentshed</b><StartupHint /></div>
                        <div className="empty">
                          <div className="big"><MousePointerClick size={30} /></div>
                          <div>{t.shell.pickProject}</div>
                        </div>
                      </div>
                    )}
                  </Suspense>
                )}
              </ProjectWindow>
            }
          />
        )}
      </main>
      <Toasts />
    </div>
    </TrendChoiceContext.Provider>
    </StartupContext.Provider>
    </LanguageProvider>
  )
}
