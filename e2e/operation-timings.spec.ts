import type {} from '../src/renderer/src/env'
// e2e for operation timings (docs/specs/operation-timings.md): each operation of the assembled app reaches the file with the
// moments the page, the preload and the main process saw of it, none before its frame is drawn, and one that something
// disturbed does not. What a line holds, what counts as disturbing and how the files are kept are src/main/timings.test.ts's;
// which input an operation counts from, and which frame it waits for, src/renderer/src/timings.test.ts's.
//
// Gaps, each with what would close it:
// - That the system sends the events these cases send themselves, and in what order. On macOS the test window is never shown
//   (AGENTSHED_NO_FOREGROUND), so it gains and loses no real focus and is never covered, and no case puts the computer to
//   sleep. How a window shown on macOS is told of the focus was read off one by hand: src/main/timings.test.ts has the times.
//   Do that again, on each system, when what is recorded of a return or a refresh changes.
// - At which point of the app's start `ready` is: that the record is opened before any other work. It takes a case that can
//   hold the app between two steps of its start.
// - A first scan that ends between the page's asking what there is to show and the answer. It takes a delay of that answer.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { test, expect, type Locator } from '@playwright/test'
import { closeApp } from './close-app'
import { failOnMainErrors, makeUserData, startApp, type Started } from './support/launch'
import { paneTab } from './support/pane-tab'
import { projectRow } from './support/project-row'
import { body, box, mkHome, searchItem } from './support/search-home'
import { toProjects, toggle } from './support/side-link'
import { scansLanded } from './support/waits'
import { windowFocus } from './support/window-focus'

const mainErrors = failOnMainErrors()

interface Recorded { name: string; version: string; start: number; end: number; moments: Record<string, number> }

/** The operations on file, in the order they were written */
function recorded(userData: string): Recorded[] {
  const folder = join(userData, 'timings')
  const ms = (nanos: string): number => Number(BigInt(nanos) / 1_000_000n)
  // A line counts once its end is there
  const lines = readdirSync(folder).sort().flatMap((file) => readFileSync(join(folder, file), 'utf8').split('\n').slice(0, -1))
  return lines.map((line) => {
    const { resource, scopeSpans } = (JSON.parse(line) as {
      resourceSpans: [{
        resource: { attributes: { key: string; value: { stringValue: string } }[] }
        scopeSpans: [{ spans: [{ name: string; startTimeUnixNano: string; endTimeUnixNano: string; events: { name: string; timeUnixNano: string }[] }] }]
      }]
    }).resourceSpans[0]
    const span = scopeSpans[0].spans[0]
    return {
      name: span.name,
      version: resource.attributes.find((a) => a.key === 'service.version')?.value.stringValue ?? '',
      start: ms(span.startTimeUnixNano),
      end: ms(span.endTimeUnixNano),
      moments: Object.fromEntries(span.events.map((e) => [e.name, ms(e.timeUnixNano)]))
    }
  })
}

/** What a case did itself: a rescan comes when it comes */
const done = (userData: string): Recorded[] => recorded(userData).filter((r) => r.name !== 'refresh')
/** An operation's name and its moments' names */
const shape = ({ name, moments }: Recorded): [string, string[]] => [name, Object.keys(moments).sort()]
const REQUEST = ['handled', 'handling', 'received', 'requested']

test('operation-timings::US-001/AC-01, REQ-001, CON-002: with the folder there, each operation is recorded with its moments, and in a development run none is', async () => {
  const { home, files } = mkHome()
  const userData = makeUserData()
  mkdirSync(join(userData, 'timings'))
  const start = (env: Record<string, string>): Promise<Started> => startApp({ userData, home, errors: mainErrors.errors, env })
  // Without the seam that stands for an installed copy
  let { app } = await start({})
  try {
    const unrecorded = await app.firstWindow()
    await expect(unrecorded.locator('.startup-display-hint')).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })
    expect(await unrecorded.evaluate(() => window.agentshed.recordTiming)).toBeNull()
    await closeApp(app)
    expect(readdirSync(join(userData, 'timings'))).toEqual([])

    // The first scan is held until the figures the run above saved are on the page, and gaining the focus scans at once
    const recording = await start({ AGENTSHED_TIMINGS: '1', AGENTSHED_SCAN_DELAY_MS: '3000', AGENTSHED_FOCUS_RESCAN_MS: '1' })
    app = recording.app
    const win = await app.firstWindow()
    const expected: [string, string[]][] = [
      ['launch', ['first-frame', 'ready', 'saved-shown', 'scan-read', 'scan-received', 'scan-sent', 'scan-started', 'usage-read']]
    ]
    await expect.poll(() => done(userData).map(shape), { timeout: 20_000 }).toEqual(expected)
    const [launched] = done(userData)
    expect([launched.version, launched.start]).toEqual(await app.evaluate(({ app }) => [app.getVersion(), Math.round(process.getCreationTime() ?? NaN)]))

    /** Does one operation and checks the one line it adds: its moments, and that all of it lies in the time it took here */
    const adds = async (name: string, moments: string[], operate: () => Promise<unknown>): Promise<void> => {
      const from = Date.now()
      await operate()
      expected.push([name, moments])
      await expect.poll(() => done(userData).map(shape), { timeout: 15_000 }).toEqual(expected)
      const line = done(userData).at(-1) as Recorded
      // Each process cuts the clock to a millisecond
      const inOrder = [from - 5, line.start, ...Object.values(line.moments), line.end, Date.now() + 5]
      expect(inOrder, `${name}, begun at ${from}`).toEqual([...inOrder].sort((a, b) => a - b))
    }

    /** Goes to another app by a shortcut, whose keys are let go there, and comes back, which starts a rescan */
    const returns = async (moments: string[], focus: () => Promise<unknown>): Promise<void> => {
      await win.evaluate(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Meta' }))
        window.dispatchEvent(new Event('blur'))
      })
      await windowFocus(app, 'blur')
      await adds('return', moments, focus)
    }
    /** The page learns of the focus, once its clock has gone past a moment, and it may be in view only then */
    const pageFocus = (after = 0, comesIntoView = false): Promise<void> => win.evaluate(([ms, comes]) => {
      while (Date.now() <= ms);
      window.dispatchEvent(new Event('focus'))
      if (comes) document.dispatchEvent(new Event('visibilitychange'))
    }, [after, comesIntoView] as const)
    const rescans = (): string[][] => recorded(userData).filter((r) => r.name === 'refresh').map((r) => Object.keys(r.moments))

    await toProjects(win)
    // A page that is late: the time the window got the focus is the main process's to say. The window is in view after that,
    // which takes nothing from the refresh it started
    let given = 0
    await returns(['in-view', 'noticed'], async () => {
      await windowFocus(app, 'focus')
      given = Date.now()
      await pageFocus(given, true)
    })
    expect(done(userData).at(-1)?.start).toBeLessThanOrEqual(given)
    await expect.poll(rescans).toEqual([expect.arrayContaining(['scan-read', 'scan-sent', 'scan-received'])])
    await toggle(win).check()
    // The page of a project whose directory is gone asks for nothing
    await adds('open-project', [], () => projectRow(win, 'stale-proj').click())
    await adds('open-project', REQUEST, () => projectRow(win, 'target-proj').click())
    await paneTab(win, 'Sessions').click()
    await adds('search-project', REQUEST, () => win.locator('.sbar input').fill('xenon'))
    await adds('search-project', REQUEST, () => win.locator('.sbar input').fill('xenon 2'))
    await adds('search-project', REQUEST, () => win.locator('.sbar .scope span', { hasText: 'Full text' }).click())
    await adds('open-session', REQUEST, () => win.locator('.hit').first().click())

    // The session of 150 questions, asked over two days
    const allDays = win.locator('.qbar .lnk')
    await adds('fold', [], () => allDays.click())
    await adds('fold', [], () => allDays.click())
    const drawn = win.evaluate(() => new Promise<number>((resolve) => {
      const changed = new MutationObserver(() => {
        changed.disconnect()
        // The page has asked for this frame already, so it hears of it first, and the frame is far from drawn then
        requestAnimationFrame(() => {
          const until = Date.now() + 50
          while (Date.now() < until);
          resolve(Date.now())
        })
      })
      changed.observe(document.querySelector('.qlist') as Element, { childList: true, subtree: true })
    }))
    await adds('fold', [], () => win.locator('.dayhd').first().click())
    expect(done(userData).at(-1)?.end, 'not before the frame with the change in it is drawn').toBeGreaterThanOrEqual(await drawn)
    const question = win.locator('.qlist .q').first()
    await adds('open-turn', REQUEST, () => question.click())
    await adds('fold', [], () => question.click())

    // Neither page shows a scan's figures, so there is no line for a scan that lands on it (operation-timings::REQ-003/AC-06)
    for (const page of [win.locator('.rail .ri.set'), searchItem(win)]) {
      await page.click()
      const landed = scansLanded(win, 1)
      // The order they come in on macOS
      await returns(['noticed'], async () => {
        await pageFocus()
        await windowFocus(app, 'focus')
      })
      await landed
    }
    await adds('search-all', REQUEST, () => box(win).press('x'))
    await adds('search-all', REQUEST, () => box(win).fill('notarize'))
    const heading = win.locator('.pg .ph').first()
    await adds('fold', [], () => heading.click())
    const allProjects = win.locator('.gsearch .shead .lnk')
    await adds('fold', [], () => allProjects.click())
    await adds('fold', [], () => allProjects.click())
    await adds('open-session', REQUEST, () => body(win).locator('.hit', { hasText: 'Child asks to notarize the fork' }).click())
    await adds('open-session', REQUEST, () => win.locator('.banner.info a').click())

    // A session whose file is gone cannot be opened, and there is no line before the next one's
    // (operation-timings::REQ-003/AC-03)
    mainErrors.allow(/agentshed:get-session-page/)
    await searchItem(win).click()
    rmSync(files.twinA)
    await body(win).locator('.pg', { hasText: 'twin' }).locator('.hit').first().click()
    await expect(win.locator('.pane-body > .none')).toBeVisible()
    await searchItem(win).click()
    await adds('fold', [], () => heading.click())
    // Loaded anew, the window shows the figures of the scan that landed on the search page
    await win.reload()
    await toProjects(win)
    await toggle(win).check()
    await adds('open-project', [], () => projectRow(win, 'stale-proj').click())
    expect(rescans()).toHaveLength(1)

    // US-001/AC-03: the folder gone, the log says once that no more is recorded, and it is not made again
    rmSync(join(userData, 'timings'), { recursive: true })
    await projectRow(win, 'filler-01').click()
    await expect.poll(() => recording.stderr.join('')).toMatch(/^\[timings\] no more is recorded until the next start: .+$/m)
    expect(existsSync(join(userData, 'timings'))).toBe(false)
  } finally {
    await closeApp(app)
    for (const dir of [home, userData]) rmSync(dir, { recursive: true, force: true })
  }
})

test('operation-timings::REQ-003/AC-01, AC-02, AC-05: an operation is not recorded once a key or a pointer button is pressed, the window comes back into view or the computer sleeps before it ends, and runs on when what is on its way is asked for again', async () => {
  const { home } = mkHome()
  const userData = makeUserData()
  mkdirSync(join(userData, 'timings'))
  // A project's content comes long after what disturbs the wait for it
  const { app } = await startApp({ userData, home, errors: mainErrors.errors, env: { AGENTSHED_TIMINGS: '1', AGENTSHED_FETCH_DELAY_MS: '1000' } })
  try {
    const win = await app.firstWindow()
    const expected = ['launch']
    await expect.poll(() => done(userData).map((r) => r.name), { timeout: 20_000 }).toEqual(expected)
    await toProjects(win)
    await toggle(win).check()
    const title = win.locator('.pane-head h1')
    const disturbances: [project: string, disturb: () => Promise<unknown>][] = [
      ['filler-01', () => win.keyboard.press('Shift')],
      ['filler-02', () => title.click()],
      ['filler-03', () => win.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))],
      ['filler-04', () => app.evaluate(({ powerMonitor }) => { powerMonitor.emit('suspend') })]
    ]
    /** The one line that has come since, checked for its name and its moments' names */
    const next = async (name: string, moments: string[], after: string): Promise<Recorded> => {
      expected.push(name)
      await expect.poll(() => done(userData).map((r) => r.name), after).toEqual(expected)
      const line = done(userData).at(-1) as Recorded
      expect(shape(line), after).toEqual([name, moments])
      return line
    }
    for (const [project, disturb] of disturbances) {
      await projectRow(win, project).click()
      await disturb()
      await expect(title).toHaveText(project)
      // The next operation's line, told from the missing one by asking for nothing
      await projectRow(win, 'stale-proj').click()
      await next('open-project', [], `after ${project}`)
    }

    /** Clicks twice, the second time while the page the first one asked for is on its way: one line, from the first */
    const twice = async (name: string, moments: string[], row: Locator): Promise<void> => {
      // Its checks before a click can take Playwright most of the second the answer is held for, so they come first
      await row.hover()
      const click = async (): Promise<void> => { await win.mouse.down(); await win.mouse.up() }
      const before = Date.now()
      await click()
      const between = Date.now()
      await win.waitForTimeout(50)
      await click()
      const { start } = await next(name, moments, `after two clicks for ${name}`)
      // Each process cuts the clock to a millisecond
      expect(start).toBeGreaterThanOrEqual(before - 1)
      expect(start).toBeLessThanOrEqual(between)
    }
    await twice('open-project', REQUEST, projectRow(win, 'target-proj'))
    await paneTab(win, 'Sessions').click()
    await twice('open-session', REQUEST, win.locator('.se', { hasText: 'xenon' }))
    // From the page of one of its sessions the project's own page is opened again, which has its content still
    await projectRow(win, 'target-proj').click()
    await next('open-project', [], 'back from a session')
    await searchItem(win).click()
    await box(win).fill('notarize')
    await next('search-all', REQUEST, 'after a search')
    const hit = body(win).locator('.hit', { hasText: 'How do I notarize the app?' })
    // The rail gives up what the hit asked for, so the next click asks anew, for a page requested before it
    await hit.evaluate((row: HTMLElement, rail) => { row.click(); (rail as HTMLElement).click() }, await searchItem(win).elementHandle())
    await twice('open-session', [], hit)
    // The Projects page is a new one after a hit, and hides these projects again
    await toggle(win).check()
    await projectRow(win, 'stale-proj').click()
    await next('open-project', [], 'after the last')
  } finally {
    await closeApp(app)
    for (const dir of [home, userData]) rmSync(dir, { recursive: true, force: true })
  }
})

test('operation-timings::REQ-001/AC-10: with nothing saved to show, the figures reach the window with the scan\'s own word and not with the answer to the page\'s request for them', async () => {
  const { home } = mkHome()
  const userData = makeUserData()
  mkdirSync(join(userData, 'timings'))
  // The scan is held until the page listens
  const { app } = await startApp({ userData, home, errors: mainErrors.errors, env: { AGENTSHED_TIMINGS: '1', AGENTSHED_SCAN_DELAY_MS: '3000' } })
  try {
    const win = await app.firstWindow()
    await expect(win.locator('.sk-page')).toBeVisible()
    const reached = await win.evaluate(() => new Promise<number>((resolve) => {
      window.agentshed.onSnapshot(() => {
        const at = Date.now()
        // The answer comes meanwhile, and the page gets to it after this
        while (Date.now() < at + 100);
        resolve(at)
      })
    }))
    await expect.poll(() => done(userData).map((r) => r.name)).toEqual(['launch'])
    expect(done(userData)[0].moments['scan-received']).toBeLessThanOrEqual(reached)
  } finally {
    await closeApp(app)
    for (const dir of [home, userData]) rmSync(dir, { recursive: true, force: true })
  }
})
