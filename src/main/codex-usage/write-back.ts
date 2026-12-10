// The write-back of a refresh's tokens to Codex's auth.json (plan-usage::REQ-012/AC-04). The engine replaces the file
// under Codex's own lock only while it holds exactly the text the new one was made from; when Codex changed it in the
// meantime, the text is read again and the tokens compared again, so a file that still holds the tokens the refresh
// started from is written, and one that does not is left to Codex.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { EngineModule } from '../engine-module'
import { renewedText, type Renewed } from './sign-in'

export type WriteBack = 'written' | 'moved'

export interface SignInFile {
  /** auth.json's text, null when it is gone */
  read(): Promise<string | null>
  /** Replaces auth.json by `next` under the lock when it still holds `expected`: true when written */
  replace(expected: string, next: string): Promise<boolean>
}

/** auth.json and auth.lock in Codex's directory `home`, through the engine module */
export function signInFile(engine: Pick<EngineModule, 'replaceCodexSignIn'>, home: string): SignInFile {
  return {
    read: async () => {
      try { return await readFile(join(home, 'auth.json'), 'utf8') } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw e
      }
    },
    replace: (expected, next) => engine.replaceCodexSignIn(home, Buffer.from(expected, 'utf8'), Buffer.from(next, 'utf8'))
  }
}

/** How many times a file Codex keeps changing is read again before the write-back counts as failed, to be tried later */
const ATTEMPTS = 5

/**
 * Writes the renewed tokens back: 'written', or 'moved' when auth.json no longer holds the access and refresh tokens the
 * refresh started from (or is gone), nothing written then. Rejects when the lock or the write fails.
 */
export async function writeBack(file: SignInFile, from: { access: string; refresh: string }, renewed: Renewed, now: number): Promise<WriteBack> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const current = await file.read()
    if (current === null) return 'moved'
    const next = renewedText(current, from, renewed, now)
    if (next === null) return 'moved'
    if (await file.replace(current, next)) return 'written'
  }
  throw new Error('Codex\'s auth.json kept changing while its sign-in was written back')
}
