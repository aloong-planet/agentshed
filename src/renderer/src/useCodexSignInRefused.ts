// Whether OpenAI has refused Codex's sign-in for good (plan-usage::REQ-007/AC-04): the state the main process pushes,
// and one read on mount that answers only if no push has overtaken it, as for the update lifecycle (useUpdateState).
import { useEffect, useState } from 'react'

export function useCodexSignInRefused(): boolean {
  const [refused, setRefused] = useState(false)
  useEffect(() => {
    let alive = true
    let pushed = false
    const off = window.agentshed.onCodexSignInRefused((r) => {
      pushed = true
      setRefused(r)
    })
    void window.agentshed.getCodexSignInRefused().then((r) => {
      if (alive && !pushed) setRefused(r)
    })
    return () => {
      alive = false
      off()
    }
  }, [])
  return refused
}
