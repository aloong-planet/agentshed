// A row of small icon buttons with their tooltips: the session page header's (session-view::US-001) and the project
// path's (project-detail::REQ-006). A button copies a text or runs an action; what each one does is its caller's.
//
// The tooltip is a floating layer and owes a floating layer's two obligations, as the rail's update button tooltip does:
// the shared surface's viewport positioning escapes clipping, and the shared hook dismisses it when a scroll or
// a resize makes its measured position stale (it is glanced at, so a resize dismisses rather than repositions).
// It hangs below its button, anchored by the button's right edge, so the layer grows leftwards and needs no measuring
// of its own width. It is instant: the native title waits about a second.
//
// The check and the tooltip belong to what the row was drawn for: a caller keys the row by it, so neither follows to the
// next session or project.
import { useEffect, useRef, useState, type JSX, type ReactNode } from 'react'
import { FloatingBox, TIP_LOOK, type FloatingAt } from './FloatingBox'
import { useAnchorInvalidation } from './useAnchorInvalidation'
import { Check } from './icons'
import { useDict } from './language'
import { toast } from './Toast'

/** How long a copied button keeps its check (session-view::US-001/AC-06) */
const COPIED_MS = 1500

export type ActionButton = {
  /** Names the button within its row */
  act: string
  icon: (p: { size?: number }) => JSX.Element
  label: string
  /** Why the button can do nothing; its tooltip says this in place of its name */
  disabled?: string
  /** What the tooltip adds below the name */
  more?: ReactNode
} & ({ copies: string } | { run: () => void })

export function ActionButtons({ actions }: { actions: readonly ActionButton[] }): JSX.Element {
  const t = useDict()
  const [tip, setTip] = useState<{ act: string; at: FloatingAt } | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const layer = useRef<HTMLDivElement | null>(null)
  useAnchorInvalidation(tip !== null, layer, { onResize: 'dismiss', dismiss: () => setTip(null) })
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const place = (act: string, el: HTMLElement): void => {
    const r = el.getBoundingClientRect()
    setTip({ act, at: { top: r.bottom + 6, right: window.innerWidth - r.right, maxWidth: 440 } })
  }
  const copy = (act: string, text: string): void => {
    window.agentshed.copyText(text).then(
      () => {
        setCopied(act)
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => setCopied(null), COPIED_MS)
      },
      () => toast('err', t.session.copyFailed)
    )
  }
  const click = (a: ActionButton): void => {
    if (a.disabled !== undefined) return
    if ('copies' in a) copy(a.act, a.copies)
    else a.run()
  }
  const shown = tip && actions.find((a) => a.act === tip.act)

  return (
    <span className="sacts">
      {actions.map((a) => {
        const Icon = copied === a.act ? Check : a.icon
        return (
          <button
            key={a.act}
            type="button"
            className={`sact${copied === a.act ? ' done' : ''}`}
            data-act={a.act}
            aria-label={a.label}
            aria-disabled={a.disabled !== undefined || undefined}
            onClick={() => click(a)}
            onMouseEnter={(e) => place(a.act, e.currentTarget)}
            onMouseLeave={() => setTip(null)}
            onFocus={(e) => place(a.act, e.currentTarget)}
            onBlur={() => setTip(null)}
          >
            <Icon size={12} />
          </button>
        )
      })}
      {tip && shown && (
        <FloatingBox
          ref={layer}
          at={tip.at}
          // The shared tooltip form. The buttons carry their names, so the layer is hidden from assistive technology
          style={{ ...TIP_LOOK, fontSize: 12, lineHeight: 1.55 }}
        >
          <div data-testid="action-tip" aria-hidden="true">
            {shown.disabled ?? (
              <>
                {copied === shown.act ? t.detail.staleCopied : shown.label}
                {shown.more}
              </>
            )}
          </div>
        </FloatingBox>
      )}
    </span>
  )
}
