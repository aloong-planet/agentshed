// The agents page's usage by model and by project, side by side (token-stats::REQ-009).
import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ProjectEntry } from '@shared/domain'
import { nameProjectUsage, type NamedProjectUsage } from '@shared/project-usage'
import type { UsageSlice, UsageWindow } from '@shared/usage'
import { BarRow, ModelRow, useWindowLabel } from './TokenViz'
import { useDict } from './language'

/** The rows a list shows before it is opened. The height an opened list keeps is this many rows (theme.css) */
const FOLDED_ROWS = 10

export function UsageLists({ slice, projects, window: win }: { slice: UsageSlice; projects: ProjectEntry[]; window: UsageWindow }): JSX.Element {
  const t = useDict()
  const winLabel = useWindowLabel()
  const named = useMemo(() => nameProjectUsage(slice.byProject, projects), [slice.byProject, projects])
  // A model whose every reply has zero figures (token-stats A9) has no usage to list, as a directory has none (AC-01)
  const models = slice.byModel.filter((m) => m.total > 0)
  const maxModel = Math.max(1, ...models.map((m) => m.total))
  const maxProject = Math.max(1, ...named.map((p) => p.total))
  // Usage that names no model counts in the window and in no row of the by-model list (token-stats A6, AC-05)
  const noModels = slice.total > 0 ? t.token.noModelData : t.token.noUsageInWindow
  return (
    <div className="usage-lists">
      <FoldedList cls="models" empty={noModels} title={t.token.byModelIn(t.agents.byModel, winLabel(win))} window={win}>
        {models.map((m) => (
          <ModelRow key={`${m.side}:${m.model}`} model={m} max={maxModel} title={m.model} />
        ))}
      </FoldedList>
      <FoldedList cls="project-rows" empty={t.token.noUsageInWindow} title={t.token.byModelIn(t.agents.byProject, winLabel(win))} window={win}>
        {named.map((p) => (
          <ProjectRow key={p.projectKey} project={p} max={maxProject} />
        ))}
      </FoldedList>
    </div>
  )
}

function ProjectRow({ project: p, max }: { project: NamedProjectUsage; max: number }): JSX.Element {
  const t = useDict()
  const name = p.path === null ? t.agents.unknownDirectory : p.name
  const tip = p.path === null ? t.agents.unknownDirectoryTip : p.listed ? p.path : `${p.path}\n${t.agents.notAProject}`
  return (
    <BarRow
      cls="by-project"
      name={p.above === null ? name : <>{name}<span className="above"> · {p.above}</span></>}
      title={tip}
      total={p.total}
      max={max}
    />
  )
}

/** One list: its heading, its first rows, and the line that opens it. Opened, it scrolls in the height it had */
function FoldedList({ cls, title, empty, window: win, children }: {
  cls: string
  title: string
  empty: string
  window: UsageWindow
  children: ReactNode[]
}): JSX.Element {
  const t = useDict()
  const id = useId()
  const [opened, setOpened] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const rest = children.length - FOLDED_ROWS
  const open = opened && rest > 0
  // Another window is another list, read from its top; a new snapshot of the same window is not (AC-07). An opened list
  // starts at its top as well: Chromium gives a box that scrolls again the offset it had before it was closed
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [win, open])
  return (
    <>
      <div className="grp-t" id={`${id}-title`}>{title}</div>
      <div
        ref={list}
        id={id}
        className={`${cls} ${open ? 'open' : ''}`}
        role="group"
        aria-labelledby={`${id}-title`}
        tabIndex={open ? 0 : undefined}
      >
        {children.length === 0 ? <div className="none">{empty}</div> : open ? children : children.slice(0, FOLDED_ROWS)}
      </div>
      <div className="usage-fold">
        {rest > 0 && (
          <button type="button" className="stat-link" aria-expanded={open} aria-controls={id} onClick={() => setOpened(!open)}>
            {open ? t.agents.fewerRows : t.agents.moreRows(rest)}
          </button>
        )}
      </div>
    </>
  )
}
