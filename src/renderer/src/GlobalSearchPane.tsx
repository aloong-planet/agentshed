// The global search page (global-search spec): the questions of every listed session in every project,
// searched as the user types, the hits grouped by project and then by session. The frame is the Agents page's
// — a header holding the title, its hint slot and the search box, over a scrolling body.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { Snapshot } from '@shared/domain'
import { StartupHint } from './StartupHint'
import { useDict } from './language'
import { RichText } from './RichText'
import { SessionHitCard } from './SessionHits'
import { ChevronRight, Folder, Inbox, RefreshCw, Search } from './icons'
import { timings, useShown } from './timings'
import {
  allFolded,
  groupByProject,
  isFolded,
  NONE_FOLDED,
  resultsArea,
  toggleAll,
  toggleFold,
  type GroupedResults,
  type ProjectFolds,
  type SearchOrder
} from './global-search-groups'
import { useGlobalSearchQuery, useQuestionReading, type GlobalSearchQueryResult } from './global-search-query'

/**
 * The page as the user left it, for the rest of the run (global-search US-003/AC-05): the keyword, the sort,
 * the folded projects, the scroll position and the last answer. A module-level holder for the reason DetailPane's
 * `sessionsRecentFirst` is one: the page unmounts whenever another page is shown, and none of this is
 * persisted — a restart starts the page empty (CON-001).
 */
const page: {
  keyword: string
  order: SearchOrder
  folds: ProjectFolds
  scrollTop: number
  kept: GlobalSearchQueryResult | null
} = {
  keyword: '',
  order: 'desc',
  folds: NONE_FOLDED,
  scrollTop: 0,
  kept: null
}

export function GlobalSearchPane({
  snap,
  onOpen,
  focusRequest
}: {
  /** null before the first snapshot of a first run: nothing is known to search yet */
  snap: Snapshot | null
  /** Open a hit's session inside its project; `q` locates a question, null opens the session without one */
  onOpen: (project: string, file: string, q: number | null) => void
  /** Raised by the application menu's "Search Sessions…": the box takes the focus again, the page already on
   * screen included, where its autofocus does not run (US-004/AC-01) */
  focusRequest: number
}): JSX.Element {
  const t = useDict()
  const [keyword, setKeyword] = useState(page.keyword)
  // Searching as the user types, once typing pauses (US-001/AC-02); a return to the page searches at once
  const [debounced, setDebounced] = useState(page.keyword)
  const [order, setOrder] = useState<SearchOrder>(page.order)
  const [folds, setFolds] = useState<ProjectFolds>(page.folds)
  const body = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => {
    box.current?.focus()
  }, [focusRequest])
  useEffect(() => {
    const h = setTimeout(() => setDebounced(keyword), 200)
    return () => clearTimeout(h)
  }, [keyword])
  const reading = useQuestionReading()
  const data = useGlobalSearchQuery(debounced, page.kept)
  useEffect(() => {
    if (data !== undefined && data.keyword === debounced.trim()) page.kept = data
  }, [data, debounced])
  // Back where it was left: the kept answer is drawn on the first frame, so its scroll position applies to it
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = page.scrollTop
  }, [])

  const projects = snap?.projects ?? []
  const sessions = projects.reduce((n, p) => n + p.sessionCount, 0)
  const searched = projects.filter((p) => p.sessionCount > 0).length
  const area = resultsArea({ searchable: sessions > 0, keyword, reading, data })
  const grouped = useMemo(() => (data?.ok ? groupByProject(data.result.sessions, order) : null), [data, order])
  const hits = area === 'hits' && data?.ok && grouped ? { grouped, needle: data.keyword } : null
  const asked = keyword.trim()
  // Until the keyword's own answer comes, the area shows the one before it
  const answered = data?.keyword === asked && area !== 'blank' && area !== 'noSessions'
  useShown('search-all', asked, answered ? data : undefined)

  /** Changes the folds with one heading staying where it is on screen (global-search::US-005/AC-07): folding takes
   *  away cards scrolled past above it, so the same scroll position would show a later project */
  const changeFolds = (next: ProjectFolds, heading: Element | undefined): void => {
    timings?.folded()
    const top = heading?.getBoundingClientRect().top ?? 0
    flushSync(() => setFolds(next))
    page.folds = next
    if (heading) body.current?.scrollBy(0, heading.getBoundingClientRect().top - top)
  }
  /** The heading of the project at the top of the results */
  const headingInView = (): Element | undefined => {
    const edge = body.current?.getBoundingClientRect().top ?? 0
    return [...(body.current?.querySelectorAll('.pg') ?? [])].find((g) => g.getBoundingClientRect().bottom > edge)?.querySelector('.ph') ?? undefined
  }

  return (
    <div className="pane gsearch">
      <header className="pane-head">
        <div className="h1-row">
          <h1>{t.search.title}</h1>
          {/* The hint slot: reading the question texts takes it over the startup scan's hint (REQ-002/AC-02) */}
          {reading ? (
            <span className="scan-hint reading-hint" title={t.search.reading} role="status">
              <RefreshCw size={12} />
              <span>{t.search.reading}</span>
            </span>
          ) : (
            <StartupHint />
          )}
        </div>
        <div className="sbar">
          <input
            ref={box}
            autoFocus
            value={keyword}
            onChange={(e) => {
              setKeyword(e.target.value)
              page.keyword = e.target.value
              const next = e.target.value.trim()
              if (next !== '' && next !== asked) timings?.began('search-all', next)
            }}
            placeholder={sessions > 0 ? t.search.placeholder(searched, sessions) : t.search.placeholderNone}
          />
        </div>
      </header>
      {/* Outside the scrolling body, so it stays in view (global-search::US-005/AC-06) */}
      {hits && (
        <ResultsHeader
          grouped={hits.grouped}
          order={order}
          onOrder={(o) => {
            if (o === order) return
            setOrder(o)
            page.order = o
            // Another order is another list: from its beginning (global-search::US-001/AC-10)
            if (body.current) body.current.scrollTop = 0
          }}
          folded={allFolded(folds, hits.grouped.groups)}
          onToggleAll={() => changeFolds(toggleAll(folds, hits.grouped.groups), headingInView())}
        />
      )}
      <div
        className="pane-body"
        ref={body}
        onScroll={(e) => {
          page.scrollTop = e.currentTarget.scrollTop
        }}
      >
        {area === 'noSessions' && (
          <div className="gs-note">
            <div className="big">
              <Inbox size={30} />
            </div>
            {t.search.noSessions}
            <br />
            <span className="sub">{t.search.noSessionsSub}</span>
          </div>
        )}
        {area === 'idle' && (
          <div className="gs-note">
            <div className="big">
              <Search size={30} />
            </div>
            {t.search.idle}
            <br />
            <span className="sub">{t.search.idleSub}</span>
          </div>
        )}
        {area === 'failed' && (
          <div className="shead">
            <span>{t.search.failed}</span>
          </div>
        )}
        {area === 'noHits' && (
          <div className="shead">
            <span>{t.search.noHits(t.detail.tabSessions, t.detail.scopeFullText)}</span>
          </div>
        )}
        {hits && <Results grouped={hits.grouped} needle={hits.needle} folds={folds} onFold={(path, heading) => changeFolds(toggleFold(folds, path), heading)} onOpen={onOpen} />}
      </div>
    </div>
  )
}

/** The line over the results: the counts, the control that folds every project (global-search::US-005/AC-02) and the
 *  sort (US-001/AC-07) */
function ResultsHeader({
  grouped,
  order,
  onOrder,
  folded,
  onToggleAll
}: {
  grouped: GroupedResults
  order: SearchOrder
  onOrder: (o: SearchOrder) => void
  /** Every project is folded */
  folded: boolean
  onToggleAll: () => void
}): JSX.Element {
  const t = useDict()
  return (
    <div className="shead">
      <span>
        <RichText text={t.search.hitsFound(grouped.hits, grouped.sessions, grouped.groups.length)} />
      </span>
      <span className="qctl">
        <button className="lnk" onClick={onToggleAll}>
          {folded ? t.session.expandAll : t.session.collapseAll}
        </button>
        <span className="seg">
          <button className={order === 'desc' ? 'on' : ''} onClick={() => onOrder('desc')}>
            {t.detail.recentFirst}
          </button>
          <button className={order === 'asc' ? 'on' : ''} onClick={() => onOrder('asc')}>
            {t.detail.oldestFirst}
          </button>
        </span>
      </span>
    </div>
  )
}

/** Each project's heading over its session cards (US-001/AC-04–AC-06), the cards left out while the project is folded
 *  (global-search::US-005) */
function Results({
  grouped,
  needle,
  folds,
  onFold,
  onOpen
}: {
  grouped: GroupedResults
  /** The keyword these results answer */
  needle: string
  folds: ProjectFolds
  onFold: (path: string, heading: HTMLElement) => void
  onOpen: (project: string, file: string, q: number | null) => void
}): JSX.Element {
  const t = useDict()
  return (
    <>
      {grouped.groups.map((gr) => {
        const folded = isFolded(folds, gr.project.path)
        return (
          // Its own box, so that the pinned heading leaves with its project's last card
          <section className="pg" key={gr.project.path}>
            {/* The path is the tooltip: projects can share a name (S14) */}
            <button
              className={`ph${gr.project.stale ? ' stale' : ''}`}
              title={gr.project.path}
              aria-expanded={!folded}
              onClick={(e) => onFold(gr.project.path, e.currentTarget)}
            >
              <i className="cv">
                <ChevronRight size={11} />
              </i>
              <Folder size={13} />
              <span className="pn">{gr.project.name}</span>
              {gr.project.stale && <span className="stale-tag">{t.detail.staleTag}</span>}
              <span className="pc">{t.search.projectCounts(gr.sessions.length, gr.hits)}</span>
            </button>
            {!folded &&
              gr.sessions.map((s) => (
                <SessionHitCard
                  key={s.file}
                  side={s.side}
                  title={s.title}
                  forkState={s.forkState}
                  hits={s.hits}
                  needle={needle}
                  onOpen={() => onOpen(gr.project.path, s.file, null)}
                  onOpenHit={(i) => onOpen(gr.project.path, s.file, i)}
                />
              ))}
          </section>
        )
      })}
    </>
  )
}
