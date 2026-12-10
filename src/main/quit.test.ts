// The order a quit settles things in (quit.ts), over the real display store on a temporary directory and a
// stand-in for stopping the scan worker. That the app's quit handler calls it with the display store's flush and the
// scan client's close is wiring no case guards: the e2e case for quitting during a scan runs through the handler,
// but e2e cannot make a scan's result arrive while the worker stops, which takes a scan with a long synchronous
// stretch, that is, a home of real size.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { emptySnapshot } from '@shared/domain'
import { emptyDisplayData } from '@shared/display-data'
import { DisplayStore, engineWrite } from './display-store'
import { settleForQuit } from './quit'
import { TEST_ENGINE } from './testing/engine'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'agentshed-quit-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

/** The scan time of the display copy on disk */
const onDisk = (): number | undefined => new DisplayStore(dir).get().snapshot?.scannedAt

it('a quit waits for the scan worker to stop, and a display save that landed while it stopped is on disk when the quit goes on', async () => {
  const store = new DisplayStore(dir, { write: engineWrite(TEST_ENGINE) })
  const save = (scannedAt: number): void => store.record({ ...emptyDisplayData(), snapshot: emptySnapshot(scannedAt) })
  let stops = 0
  let stopped = (): void => {}
  let settled = false
  save(1)
  await expect.poll(onDisk).toBe(1)
  // Quit from the window, which has focus: a change then waits for the quit's flush (agents-overview::REQ-008)
  store.focusChanged(true)

  const quitting = settleForQuit(
    () => store.flush(),
    () => {
      stops++
      return new Promise<void>((resolve) => (stopped = resolve))
    }
  ).then(() => {
    settled = true
  })
  // The scan's result arriving while the worker finishes its step
  save(2)
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(settled, 'the worker has not stopped yet').toBe(false)
  expect(onDisk(), 'nothing writes it before the worker has stopped').toBe(1)
  stopped()
  await quitting

  expect(stops).toBe(1)
  expect(onDisk()).toBe(2)
})

it('a quit waits for a refresh of Codex\'s sign-in under way, beside the scan worker, before it goes on (plan-usage::REQ-012/AC-05)', async () => {
  let renewed = (): void => {}
  let settled = false
  const quitting = settleForQuit(() => Promise.resolve(), () => Promise.resolve(), () => new Promise<void>((resolve) => (renewed = resolve)))
    .then(() => { settled = true })
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(settled, 'the write-back is still under way').toBe(false)
  renewed()
  await quitting
  expect(settled).toBe(true)
})
