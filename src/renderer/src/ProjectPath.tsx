// The path in a project page's header with its two buttons, copy it and open the directory in Finder
// (project-detail::REQ-006), on the sectioned page and on a stale project's note page.
import type { JSX } from 'react'
import type { ProjectEntry } from '@shared/domain'
import { errorText } from '@shared/error-text'
import { ActionButtons } from './ActionButtons'
import { Copy, FolderOpen } from './icons'
import { useDict, useLanguage } from './language'
import { toast } from './Toast'

export function ProjectPath({ entry }: { entry: ProjectEntry }): JSX.Element {
  const t = useDict()
  const lang = useLanguage()
  const open = (): void => {
    window.agentshed.openProjectDir(entry.path).catch((e: unknown) => toast('err', t.detail.openDirFailed(errorText(lang, e))))
  }
  return (
    <div className="det-path mono">
      <span className="det-path-v">{entry.path}</span>
      <ActionButtons
        key={entry.path}
        actions={[
          { act: 'copy-path', icon: Copy, label: t.detail.copyPath, copies: entry.path },
          { act: 'open-dir', icon: FolderOpen, label: t.detail.openDir, disabled: entry.stale ? t.detail.dirGone : undefined, run: open }
        ]}
      />
    </div>
  )
}
