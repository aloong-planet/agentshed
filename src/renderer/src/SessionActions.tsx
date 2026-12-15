// The session page header's three buttons (session-view::US-001): copy the session ID, show the record file in Finder,
// copy the resume command. The product only writes the clipboard and asks Finder to show a file
// (session-view::CON-001); the command is built by the shared builder, which quotes the agent data it carries
// (session-view::CON-002).
import type { JSX } from 'react'
import type { SessionPage } from '@shared/domain'
import { resumeCommand } from '@shared/session-resume'
import { errorText } from '@shared/error-text'
import { ActionButtons } from './ActionButtons'
import { Copy, FolderOpen, SquareTerminal } from './icons'
import { useDict, useLanguage } from './language'
import { toast } from './Toast'

export function SessionActions({
  page,
  projectDir,
  stale
}: {
  page: SessionPage
  /** The directory of the project the page belongs to, which the resume command changes into */
  projectDir: string
  /** The project's directory is gone (session-view::US-001/AC-08) */
  stale: boolean
}): JSX.Element {
  const t = useDict()
  const lang = useLanguage()
  const id = page.sessionId
  const command = id === null ? '' : resumeCommand(page.side, id, projectDir)
  // Copying the ID and the command both need the ID; showing the record file does not (AC-09)
  const needsId = id === null ? t.session.idUnreadable : undefined
  const reveal = (): void => {
    window.agentshed.revealSessionFile(page.file).catch((e: unknown) => toast('err', t.session.revealFailed(errorText(lang, e))))
  }

  return (
    <ActionButtons
      actions={[
        { act: 'id', icon: Copy, label: t.session.copyId, disabled: needsId, copies: id ?? '' },
        { act: 'reveal', icon: FolderOpen, label: t.session.revealFile, run: reveal },
        {
          act: 'resume',
          icon: SquareTerminal,
          label: t.session.copyResume,
          disabled: needsId,
          copies: command,
          more: (
            <>
              <div className="stip-cmd">{command}</div>
              {stale && <div className="stip-warn">{t.session.resumeStale}</div>}
            </>
          )
        }
      ]}
    />
  )
}
