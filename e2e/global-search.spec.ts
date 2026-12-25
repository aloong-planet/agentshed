// E2E: global search (docs/specs/global-search.md) under the built Electron app, over a fixture home — the
// rail item and the page, typing and the grouped results, folding the projects and the heading pinned while its
// project is looked through, the reading state, a hit opening its session inside its project, the page kept for the
// run, the results following the data, the session page's two exits from a hit — back to the results as left, or on
// into the project — each kept on one line, and ⌘⇧F with the Edit menu's "Search Sessions…" opening the page with the
// focus in its box.
//
// Known gaps, recorded rather than faked:
//   - The untitled fallback (US-001/AC-06) is unreachable: every listed session has a title, since the
//     indexers fall back to the file name.
//   - A reading that fails as a whole (S15) has no seam in the running app; the results area's branch for it is
//     the presentation unit's, the main side the corpus's.
//   - The key press ⌘⇧F itself: in the test's window neither Playwright's key press nor
//     webContents.sendInputEvent reaches the application menu (measured 2026-10-20 with the existing ⌘, item).
//     The binding is asserted on the installed item, and the handler is run through the item's own click, as the
//     application menu's e2e runs its items. Re-test: by hand, ⌘⇧F in a running app from settings, a session page
//     and the search page itself shows the page with the cursor in the box; automate it once a key event reaches
//     the menu in the test's window.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { closeApp } from './close-app'
import { launchWindow as launch, closeWindow as close } from './support/launch'
import { searchGroup } from './support/search-group'
import { claude, appendQuestion, mkHome, searchItem, box, body, NOTARIZE_HEADER, exits, openHit, clickSearchSessions } from './support/search-home'
import { ERR } from '../src/shared/errors'

const headings = (win: Page) => win.locator('.gsearch .ph .pn')

test('the global search page: the rail item, typing, results grouped by project, sorting, and every answer the results area gives', async () => {
  const { home, paths } = mkHome()
  const l = await launch(home)
  const { win } = l
  try {
    // The rail's top group: Agents, Projects, Search (appearance D1, US-001/AC-01)
    await expect(win.locator('.rail .ri')).toHaveCount(4)
    await expect(searchItem(win)).toHaveAttribute('title', 'Search')
    await searchItem(win).click()
    await expect(win.locator('.app')).toHaveClass(/dim-search/)
    await expect(searchItem(win)).toHaveClass(/\bon\b/)
    await expect(win.locator('.gsearch .pane-head h1')).toHaveText('Search')
    // The Agents page's frame: no project column (REQ-005)
    await expect(win.locator('.side')).toHaveCount(0)
    // 30 listed sessions in 27 projects with a session: the empty project and the unregistered directory are not counted
    await expect(box(win)).toHaveAttribute('placeholder', 'Search the questions in 30 sessions across 27 projects…')
    await expect(body(win).locator('.gs-note')).toContainText('Search what you asked in every project’s sessions.')

    // As you type, no Enter (US-001/AC-02)
    await box(win).fill('notarize')
    await expect(win.locator('.gsearch .shead').first()).toHaveText(`${NOTARIZE_HEADER}Collapse allNewest firstOldest first`)
    await expect(win.locator('.gsearch .shead b')).toHaveText('10')
    // Grouped by project, newest first: the forks (1–2 days), the stale project (10), the twins (15, 16), the target (20)
    await expect(headings(win)).toHaveText(['fork-proj', 'stale-proj', 'twin', 'twin', 'target-proj'])
    // Each heading's chevron and folder icon
    await expect(win.locator('.gsearch .ph svg')).toHaveCount(10)
    await expect(win.locator('.gsearch .ph.stale .pn')).toHaveText('stale-proj')
    await expect(win.locator('.gsearch .ph.stale .stale-tag')).toHaveText('Stale')
    const stalePn = await win.locator('.gsearch .ph.stale .pn').evaluate((el) => getComputedStyle(el).textDecorationLine)
    expect(stalePn).toBe('line-through')
    // Two projects with one name, told apart by the path tooltip (S14)
    expect(await win.locator('.gsearch .ph', { hasText: 'twin' }).evaluateAll((els) => els.map((e) => e.getAttribute('title')))).toEqual([paths.twinA, paths.twinB])
    await expect(win.locator('.gsearch .ph', { hasText: 'target-proj' }).locator('.pc')).toHaveText('1 session · 5 hits')

    // The cards (US-001/AC-06): side badge, title, fork markers, hit count
    await expect(searchGroup(win, 'Child asks to notarize the fork').locator('.pill.fork')).toContainText('fork')
    await expect(searchGroup(win, 'Child asks to notarize the fork').locator('.badge.cx')).toBeVisible()
    await expect(searchGroup(win, 'Orphan asks to notarize too').locator('.pill.forkq')).toContainText('uncertain strip')
    const t1 = searchGroup(win, 'How do I notarize the app?')
    await expect(t1.locator('.badge.cl')).toBeVisible()
    await expect(t1.locator('.gh .d')).toHaveText('5 hits')
    // The rows: original turn numbers, every occurrence marked, relative time
    await expect(t1.locator('.hit .idx')).toHaveText(['01', '02', '03', '04', '05'])
    await expect(t1.locator('.hit').nth(1).locator('mark')).toHaveText(['Notarize', 'notarize'])
    await expect(t1.locator('.hit .d').first()).toHaveText('20 days ago')
    // Introduced content: a question holding HTML shows its characters and creates no element (the spec's last entry)
    await expect(t1.locator('.hit').nth(2).locator('.t')).toHaveText('<b>bold</b> & <img src=y onerror=alert(1)> about notarize')
    await expect(t1.locator('.hit .t b, .hit .t img')).toHaveCount(0)
    // One line per question (S8): a question written over several lines reads on one line, its breaks as spaces,
    // and a long one does not wrap but is cut — every row keeps one height
    const heights = await t1.locator('.hit').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)))
    expect(new Set(heights).size, `row heights ${heights.join(', ')}`).toBe(1)
    const long = await t1.locator('.hit').nth(4).locator('.t').evaluate((el) => ({ cut: el.scrollWidth > el.clientWidth, overflow: getComputedStyle(el).textOverflow }))
    expect(long).toEqual({ cut: true, overflow: 'ellipsis' })
    await win.screenshot({ path: 'e2e-out/global-search-results-light.png' })

    // Oldest first reverses both layers (US-001/AC-07)
    await win.locator('.gsearch .shead .seg button', { hasText: 'Oldest first' }).click()
    await expect(headings(win)).toHaveText(['target-proj', 'twin', 'twin', 'stale-proj', 'fork-proj'])
    await expect(win.locator('.gsearch .grp .gh .t').filter({ hasText: /Child|Orphan/ })).toHaveText(['Child asks to notarize the fork', 'Orphan asks to notarize too'])
    await win.locator('.gsearch .shead .seg button', { hasText: 'Newest first' }).click()
    await expect(headings(win)).toHaveText(['fork-proj', 'stale-proj', 'twin', 'twin', 'target-proj'])

    // Clearing shows the idle hint at once; a keyword of spaces is empty (S3, S4)
    await box(win).fill('')
    await expect(body(win).locator('.gs-note')).toBeVisible({ timeout: 150 })
    await box(win).fill('   ')
    await expect(body(win).locator('.gs-note')).toContainText('Search what you asked')
    // No hit (US-001/AC-08)
    await box(win).fill('kubernetes')
    await expect(win.locator('.gsearch .shead')).toHaveText('No hits. Only questions are searched here — to search answers and tool output, open the project and switch its “Sessions” tab to “Full text”.')
    // Over 200 characters the main process refuses the search: the failure line, never "no hits" (S4, REQ-003/AC-01);
    // changing the keyword searches again (REQ-003/AC-02)
    await box(win).fill('a'.repeat(201))
    await expect(win.locator('.gsearch .shead')).toHaveText('This search could not be completed. Change the keyword to try again.')
    await box(win).fill('notarize')
    await expect(win.locator('.gsearch .shead').first()).toContainText(NOTARIZE_HEADER)

    // Every hit, no cap (US-001/AC-09)
    await box(win).fill('x')
    await expect(win.locator('.gsearch .shead').first()).toContainText('Found 150 hits · 1 session · 1 project')
    await expect(body(win).locator('.hit')).toHaveCount(150)
    // The box stays in view while the results scroll (REQ-005)
    const before = await box(win).boundingBox()
    await body(win).evaluate((el) => { el.scrollTop = el.scrollHeight })
    await expect.poll(() => body(win).evaluate((el) => el.scrollTop)).toBeGreaterThan(1000)
    expect(await box(win).boundingBox()).toEqual(before)
    await expect(box(win)).toBeInViewport()
    await win.screenshot({ path: 'e2e-out/global-search-scrolled-light.png' })

    // From anywhere in the app the Search item shows the page as left (US-003/AC-05): through settings and back
    const scrolled = await body(win).evaluate((el) => el.scrollTop)
    await win.locator('.ri.set').click()
    await expect(win.locator('.ri.set')).toHaveClass(/\bon\b/)
    await searchItem(win).click()
    await expect(box(win)).toHaveValue('x')
    await expect(body(win).locator('.hit')).toHaveCount(150)
    await expect.poll(() => body(win).evaluate((el) => el.scrollTop)).toBe(scrolled)
    // The dark appearance, for the evidence screenshots: the launcher pins light, as every launcher here does
    const lightCard = await body(win).locator('.grp').first().evaluate((el) => getComputedStyle(el).backgroundColor)
    await win.emulateMedia({ colorScheme: 'dark' })
    await expect.poll(() => body(win).locator('.grp').first().evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(lightCard)
    await win.screenshot({ path: 'e2e-out/global-search-scrolled-dark.png' })
    await box(win).fill('notarize')
    await expect(win.locator('.gsearch .shead').first()).toContainText(NOTARIZE_HEADER)
    await body(win).evaluate((el) => { el.scrollTop = 0 })
    await win.screenshot({ path: 'e2e-out/global-search-results-dark.png' })

    // The one handler error is the refused 201-character keyword
    expect(l.errors).toHaveLength(1)
    expect(l.errors[0]).toContain(ERR.badArgs)
  } finally {
    await close(l, home)
  }
})

test('reading the question texts: the header hint while it runs, nothing in the results area, then the results for the latest keyword', async () => {
  const { home } = mkHome()
  const l = await launch(home, { AGENTSHED_FETCH_DELAY_MS: '3000' })
  const { win } = l
  try {
    await expect(win.locator('.pane-head h1')).toHaveText('Agents')
    // The startup skeleton has that title too. A search page opened before the first scan lands has no session to read,
    // and that reading can be over before the checks below
    await expect(win.locator('.startup-display-hint')).toHaveAttribute('data-state', 'ready', { timeout: 15000 })
    await searchItem(win).click()
    // Showing the page starts the reading, before anything is typed (REQ-002/AC-01); the hint slot says so in place
    // of the startup hint (REQ-002/AC-02), and the idle hint still shows for an empty keyword
    const hint = win.locator('.gsearch .reading-hint')
    await expect(hint).toHaveText('Reading the sessions’ questions…')
    await expect(win.locator('.gsearch .startup-display-hint')).toHaveCount(0)
    await expect(body(win).locator('.gs-note')).toContainText('Search what you asked')
    await win.screenshot({ path: 'e2e-out/global-search-reading.png' })
    // A keyword typed meanwhile: nothing in the results area, no "searching" state (S1), sampled inside the window
    await box(win).fill('notarize')
    await win.waitForTimeout(400)
    await expect(hint).toBeVisible()
    await expect(body(win)).toHaveText('')
    // Leaving and coming back while it runs: the reading goes on, the hint shows again (S16)
    await win.locator('.rail .ri').nth(0).click()
    await searchItem(win).click()
    await expect(hint).toBeVisible()
    await expect(box(win)).toHaveValue('notarize')
    // Then the results for the latest keyword, and the hint gone
    await box(win).fill('stale')
    await expect(win.locator('.gsearch .shead').first()).toContainText('Found 1 hit · 1 session · 1 project', { timeout: 15000 })
    await expect(hint).toHaveCount(0)
    expect(l.errors).toEqual([])
  } finally {
    await close(l, home)
  }
})

test('going to a hit: the search page holds, then Projects with the project selected and in view and the session at that question; the page is kept for the run', async () => {
  const { home } = mkHome()
  let l = await launch(home, { AGENTSHED_FETCH_DELAY_MS: '1500' })
  let { win } = l
  try {
    await searchItem(win).click()
    await box(win).fill('xenon')
    await expect(body(win).locator('.hit')).toHaveCount(150, { timeout: 15000 })
    await win.locator('.gsearch .shead .seg button', { hasText: 'Oldest first' }).click()
    await body(win).evaluate((el) => { el.scrollTop = 400 })
    await expect.poll(() => body(win).evaluate((el) => el.scrollTop)).toBe(400)

    // A hit: inside the delay the search page is still on screen (US-002/AC-03), then the stage switches at once
    const row = body(win).locator('.hit', { hasText: 'xenon 37' })
    await row.click()
    await expect(win.locator('.app')).toHaveClass(/dim-search/)
    await expect(win.locator('.gsearch')).toBeVisible()
    await expect(win.locator('.side')).toHaveCount(0)
    // The position the page is left at: the click scrolled the row into view first
    const left = await body(win).evaluate((el) => el.scrollTop)
    expect(left).toBeGreaterThan(400)
    await expect(win.locator('.pane-head .stitle')).toHaveText('xenon 1', { timeout: 10000 })
    await expect(win.locator('.app')).toHaveClass(/dim-projects/)
    // The project selected and scrolled into view: it sits below the list's fold (US-002/AC-01, projects-list C8)
    const sel = win.locator('.side .row.sel')
    await expect(sel.locator('.nm')).toHaveText('target-proj')
    await expect(sel).toBeInViewport()
    expect(await win.locator('.side .list').evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    // The session page at that question with the arrival highlight (D4); its two exits (US-003/AC-01)
    const located = win.locator('.qlist .q.located.focused')
    await expect(located).toHaveCount(1)
    await expect(located.locator('.txt')).toHaveText('xenon 37')
    await expect(located).toBeInViewport()
    await expect(exits(win)).toHaveText(['Back to search results', 'Go to target-proj · Sessions'])

    // The rail's Search item shows the page as left: keyword, sort, scroll position (US-003/AC-05)
    await searchItem(win).click()
    await expect(box(win)).toHaveValue('xenon')
    await expect(win.locator('.gsearch .shead .seg button.on')).toHaveText('Oldest first')
    await expect.poll(() => body(win).evaluate((el) => el.scrollTop)).toBe(left)

    // A card header opens its session without locating a question; a session with a saved page opens at once (US-002/AC-02, AC-03)
    await body(win).locator('.grp .gh').first().click()
    await expect(win.locator('.pane-head .stitle')).toHaveText('xenon 1', { timeout: 700 })
    await expect(win.locator('.qlist .q.located, .qlist .q.focused')).toHaveCount(0)
    // A card header's session is opened from the results too: it has the two exits (US-003/AC-01)
    await expect(exits(win)).toHaveText(['Back to search results', 'Go to target-proj · Sessions'])

    // Two hits clicked before the first page arrives: the later click wins, the earlier page is kept (J9)
    await searchItem(win).click()
    await box(win).fill('notarize')
    await expect(win.locator('.gsearch .shead').first()).toContainText(NOTARIZE_HEADER)
    await body(win).locator('.hit', { hasText: 'Child asks to notarize the fork' }).click()
    await body(win).locator('.hit', { hasText: 'Notarize the stale build' }).click()
    await expect(win.locator('.pane-head .stitle')).toHaveText('Notarize the stale build', { timeout: 10000 })
    // A stale project's hit: the project is selected, but the list hides stale rows by default (J2)
    await expect(win.locator('.side .row.sel')).toHaveCount(0)
    await expect(win.locator('.side .opts input[type="checkbox"]')).not.toBeChecked()
    await searchItem(win).click()
    await body(win).locator('.hit', { hasText: 'Child asks to notarize the fork' }).click()
    await expect(win.locator('.qlist .q.located .txt')).toHaveText('Child asks to notarize the fork', { timeout: 700 })

    // The two sorts are independent (S12, CON-002): global search is on oldest first; the project's Sessions tab
    // still opens newest first, and changing it leaves global search's alone
    await exits(win).nth(1).click()
    await win.locator('.pane-head .tabs .tab', { hasText: 'Sessions' }).click()
    await expect(win.locator('.pane-body .grp-t .seg button.on')).toHaveText('Newest first')
    await win.locator('.pane-body .grp-t .seg button', { hasText: 'Oldest first' }).click()
    await searchItem(win).click()
    await expect(win.locator('.gsearch .shead .seg button.on')).toHaveText('Oldest first')
    await win.locator('.gsearch .shead .seg button', { hasText: 'Newest first' }).click()
    await win.locator('.rail .ri').nth(1).click()
    await win.locator('.side .row', { hasText: 'fork-proj' }).click()
    await win.locator('.pane-head .tabs .tab', { hasText: 'Sessions' }).click()
    await expect(win.locator('.pane-body .grp-t .seg button.on')).toHaveText('Oldest first')
    expect(l.errors).toEqual([])

    // After a restart the page starts empty (US-003/AC-05, CON-001)
    await closeApp(l.app)
    l = await launch(home, {}, l.userData)
    win = l.win
    await searchItem(win).click()
    await expect(box(win)).toHaveValue('')
    await expect(body(win).locator('.gs-note')).toContainText('Search what you asked')
    expect(l.errors).toEqual([])
  } finally {
    await close(l, home)
  }
})

test('a hit whose session file is gone opens the session page to its own error, with no crash (J8)', async () => {
  const { home, files } = mkHome()
  const l = await launch(home)
  const { win } = l
  try {
    await searchItem(win).click()
    await box(win).fill('twin')
    await expect(body(win).locator('.hit')).toHaveCount(2)
    rmSync(files.twinA)
    await body(win).locator('.hit').first().click()
    await expect(win.locator('.pane-body .none')).toContainText('Cannot open this session')
    // The way back is there on the error page too (US-003/AC-01), and leads to the results as left
    await expect(exits(win)).toHaveText(['Back to search results', 'Go to twin · Sessions'])
    await exits(win).first().click()
    await expect(win.locator('.app')).toHaveClass(/dim-search/)
    await expect(box(win)).toHaveValue('twin')
    // The page's fetch is refused, which is the one handler error this case provokes
    expect(l.errors).toHaveLength(1)
    expect(l.errors[0]).toContain(ERR.sessionFileUnreadable)
  } finally {
    await close(l, home)
  }
})

test('folding the projects: one by its heading, all by the header control; kept through the sort, another keyword, leaving and a rescan that brings a project in (US-005)', async () => {
  const { home, paths } = mkHome()
  const l = await launch(home, { AGENTSHED_RESCAN_MS: '1500' })
  const { win } = l
  const heading = (name: string) => win.locator('.gsearch .ph', { hasText: name })
  const control = win.locator('.gsearch .shead .lnk')
  const cards = body(win).locator('.grp')
  // Which way each heading's chevron points: the angle its transform turns it by, polled until its transition has ended
  const chevrons = () => win.locator('.gsearch .ph .cv').evaluateAll((els) => els.map((el) => {
    const m = new DOMMatrix(getComputedStyle(el).transform)
    return Math.round((Math.atan2(m.b, m.a) * 180) / Math.PI)
  }))
  const DOWN = 90
  const RIGHT = 0
  try {
    await searchItem(win).click()
    await box(win).fill('notarize')
    await expect(cards).toHaveCount(6)
    await expect.poll(chevrons).toEqual([DOWN, DOWN, DOWN, DOWN, DOWN])

    // One project by its heading, its two cards gone and the counts as they were (AC-01, AC-04)
    await heading('fork-proj').click()
    await expect(cards).toHaveCount(4)
    await expect(searchGroup(win, 'Child asks to notarize the fork')).toHaveCount(0)
    await expect(heading('fork-proj').locator('.pc')).toHaveText('2 sessions · 2 hits')
    await expect(win.locator('.gsearch .shead')).toContainText(NOTARIZE_HEADER)
    await expect.poll(chevrons).toEqual([RIGHT, DOWN, DOWN, DOWN, DOWN])
    await heading('fork-proj').click()
    await expect(cards).toHaveCount(6)

    // All of them, then the one to look through (AC-02)
    await control.click()
    await expect(cards).toHaveCount(0)
    await expect(headings(win)).toHaveText(['fork-proj', 'stale-proj', 'twin', 'twin', 'target-proj'])
    await expect(control).toHaveText('Expand all')
    await expect.poll(chevrons).toEqual([RIGHT, RIGHT, RIGHT, RIGHT, RIGHT])
    await win.screenshot({ path: 'e2e-out/global-search-folded-light.png' })
    await heading('target-proj').click()
    await expect(cards).toHaveCount(1)
    await expect(control).toHaveText('Collapse all')
    await expect.poll(chevrons).toEqual([RIGHT, RIGHT, RIGHT, RIGHT, DOWN])
    await win.screenshot({ path: 'e2e-out/global-search-folded-one-open-light.png' })
    await win.emulateMedia({ colorScheme: 'dark' })
    await win.screenshot({ path: 'e2e-out/global-search-folded-one-open-dark.png' })
    await win.emulateMedia({ colorScheme: 'light' })

    // The sort changes no fold (AC-04)
    await win.locator('.gsearch .shead .seg button', { hasText: 'Oldest first' }).click()
    await expect(headings(win)).toHaveText(['target-proj', 'twin', 'twin', 'stale-proj', 'fork-proj'])
    await expect(cards).toHaveCount(1)

    // Another keyword: the projects it brings in come folded (AC-03)
    await box(win).fill('filler question 1')
    await expect(headings(win).filter({ hasText: 'filler-' })).toHaveCount(11)
    await expect(cards).toHaveCount(0)

    // Left and come back to, the page has its folds (AC-05)
    await box(win).fill('notarize')
    await expect(cards).toHaveCount(1)
    await win.locator('.ri.set').click()
    await expect(win.locator('.gsearch')).toHaveCount(0)
    await searchItem(win).click()
    await expect(headings(win)).toHaveCount(5)
    await expect(cards).toHaveCount(1)
    await expect(searchGroup(win, 'How do I notarize the app?')).toBeVisible()

    // A rescan brings a project in: folded like the rest, the opened one still open (AC-03, AC-05)
    claude(home, paths.empty, 'empty-1', ['notarize in a project new to the results'], 0)
    await expect(heading('empty-proj')).toBeVisible({ timeout: 15000 })
    await expect(cards).toHaveCount(1)
    await expect(searchGroup(win, 'How do I notarize the app?')).toBeVisible()

    // Shown again, every one
    await control.click()
    await control.click()
    await expect(cards).toHaveCount(7)
    expect(l.errors).toEqual([])
  } finally {
    await close(l, home)
  }
})

test('the results line and the heading of the project being looked through stay in place as the results scroll; folded from there, one or all, the heading keeps its place, and it hides no focused hit; another sort starts from the top (US-005, US-001/AC-10)', async () => {
  const { home } = mkHome()
  const l = await launch(home)
  const { win } = l
  const heading = (name: string) => win.locator('.gsearch .ph', { hasText: name })
  // Where a heading's box is, from the top edge of the scrolling body; `+ 0` since a hair above it rounds to -0, which
  // toBe tells from 0
  const at = (name: string) => heading(name).evaluate((el) => {
    const top = (el.closest('.pane-body') as HTMLElement).getBoundingClientRect().top
    const r = el.getBoundingClientRect()
    return { top: Math.round(r.top - top) + 0, bottom: Math.round(r.bottom - top) + 0 }
  })
  // What is drawn along the body's top edge, over the cards' whole width: the heading's name, or the element in its place
  const topEdge = () => body(win).evaluate((el) => {
    const r = el.getBoundingClientRect()
    const c = (el.querySelector('.grp') as HTMLElement).getBoundingClientRect()
    return [c.left + 1, (c.left + c.right) / 2, c.right - 1].map((x) => {
      const hit = document.elementFromPoint(x, r.top + 1)
      return hit?.closest('.ph')?.querySelector('.pn')?.textContent ?? hit?.className
    })
  })
  // The mouse itself: a locator's click scrolls its target into view first, and where the page scrolls is the question
  const clickHeading = async (name: string) => {
    const b = await heading(name).boundingBox()
    if (!b) throw new Error(`${name}'s heading is not drawn`)
    await win.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
  }
  const scrollTo = async (top: number) => {
    await body(win).evaluate((el, t) => { el.scrollTop = t }, top)
    await expect.poll(() => body(win).evaluate((el) => Math.round(el.scrollTop))).toBe(top)
  }
  try {
    await searchItem(win).click()
    await box(win).fill('on')
    await win.locator('.gsearch .shead .seg button', { hasText: 'Oldest first' }).click()
    // One long project, then many short ones
    await expect(headings(win)).toHaveCount(24)
    await expect(headings(win).nth(0)).toHaveText('target-proj')
    await expect(headings(win).nth(1)).toHaveText('fork-proj')
    // Before any scrolling: the first heading already stands where it is pinned, under the results line
    const line = win.locator('.gsearch .shead')
    const rest = await line.boundingBox()
    expect((await at('target-proj')).top).toBe(0)

    // Amid the long project: its heading at the top edge, no card above or beside it (AC-06)
    await scrollTo(1500)
    expect(await line.boundingBox()).toEqual(rest)
    await expect(line).toContainText('24 projects')
    expect((await at('target-proj')).top).toBe(0)
    expect(await topEdge()).toEqual(['target-proj', 'target-proj', 'target-proj'])
    // Opaque, so the cards passing under it do not show through: the window's own ground
    expect(await heading('target-proj').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
      await win.evaluate(() => getComputedStyle(document.body).backgroundColor)
    )
    await win.screenshot({ path: 'e2e-out/global-search-pinned-light.png' })
    await win.emulateMedia({ colorScheme: 'dark' })
    await win.screenshot({ path: 'e2e-out/global-search-pinned-dark.png' })
    await win.emulateMedia({ colorScheme: 'light' })

    // A hit under the heading that takes the keyboard focus comes out from under it (AC-08)
    const under = await body(win).evaluate((el) => {
      const edge = (el.querySelector('.ph') as HTMLElement).getBoundingClientRect().bottom
      const hits = [...el.querySelectorAll<HTMLElement>('.hit')]
      const next = hits.findIndex((h) => h.getBoundingClientRect().top >= edge)
      hits[next].focus({ preventScroll: true })
      return { next, covered: edge - hits[next - 1].getBoundingClientRect().top }
    })
    expect(under.covered).toBeGreaterThan(0)
    await win.keyboard.press('Shift+Tab')
    const focused = body(win).locator('.hit').nth(under.next - 1)
    await expect(focused).toBeFocused()
    await expect.poll(() => focused.evaluate((el) =>
      el.getBoundingClientRect().top - (document.querySelector('.gsearch .ph') as HTMLElement).getBoundingClientRect().bottom
    )).toBeGreaterThanOrEqual(0)

    // The next project's heading pushes it out, then takes the top edge (AC-06)
    await scrollTo(1500)
    const next = 1500 + (await at('fork-proj')).top
    await scrollTo(next - 10)
    expect((await at('fork-proj')).top).toBe(10)
    expect((await at('target-proj')).bottom).toBeLessThanOrEqual(10)
    await scrollTo(next + 10)
    expect((await at('fork-proj')).top).toBe(0)
    expect(await topEdge()).toEqual(['fork-proj', 'fork-proj', 'fork-proj'])

    // Folded from the top edge, the project keeps its heading there, the next one right below it (AC-07)
    await scrollTo(1500)
    await clickHeading('target-proj')
    await expect(heading('target-proj')).toHaveAttribute('aria-expanded', 'false')
    await expect.poll(async () => (await at('target-proj')).top).toBe(0)
    expect((await at('fork-proj')).top).toBe((await at('target-proj')).bottom)
    // The chevron's turn over, for the screenshot
    await expect.poll(() => heading('target-proj').locator('.cv').evaluate((el) => el.getAnimations().length)).toBe(0)
    await win.screenshot({ path: 'e2e-out/global-search-pinned-then-folded-light.png' })
    // Opened again, it shows its cards from the first, under the same heading
    await clickHeading('target-proj')
    await expect(heading('target-proj')).toHaveAttribute('aria-expanded', 'true')
    await expect.poll(async () => (await at('target-proj')).top).toBe(0)
    const first = await body(win).evaluate((el) =>
      (el.querySelector('.grp') as HTMLElement).getBoundingClientRect().top - (el.querySelector('.ph') as HTMLElement).getBoundingClientRect().bottom
    )
    expect(Math.round(first) + 0).toBe(0)

    // Another sort is another list: from its beginning (US-001/AC-10)
    await scrollTo(1500)
    await line.locator('.seg button', { hasText: 'Newest first' }).click()
    await expect(headings(win).last()).toHaveText('target-proj')
    expect(await body(win).evaluate((el) => el.scrollTop)).toBe(0)

    // Every project folded, and shown again, from amid the results: the project at the top keeps its place (AC-07). In the
    // lowest window the app allows, low enough for the folded headings to scroll too
    await l.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(800, 520))
    await expect.poll(() => win.evaluate(() => window.innerWidth)).toBe(800)
    const control = line.locator('.lnk')
    const fifth = (await headings(win).nth(4).textContent()) as string
    await control.click()
    await expect(body(win).locator('.grp')).toHaveCount(0)
    await scrollTo((await at(fifth)).top)
    expect((await at(fifth)).top).toBe(0)
    await control.click()
    await expect(body(win).locator('.grp')).toHaveCount(25)
    await expect.poll(async () => (await at(fifth)).top).toBe(0)
    expect(await body(win).evaluate((el) => el.scrollTop)).toBeGreaterThan(200)
    await control.click()
    await expect(body(win).locator('.grp')).toHaveCount(0)
    await expect.poll(async () => (await at(fifth)).top).toBe(0)
    expect(l.errors).toEqual([])
  } finally {
    await close(l, home)
  }
})

test('the results follow the data: a rescan brings a new hit in by transfusion; with every session gone, the no-session state', async () => {
  const { home, files } = mkHome()
  const l = await launch(home, { AGENTSHED_RESCAN_MS: '1500' })
  const { win } = l
  try {
    await searchItem(win).click()
    await box(win).fill('xenon')
    await expect(body(win).locator('.hit')).toHaveCount(150)
    await win.locator('.gsearch .shead .seg button', { hasText: 'Oldest first' }).click()
    await body(win).evaluate((el) => { el.scrollTop = 300 })
    await expect.poll(() => body(win).evaluate((el) => el.scrollTop)).toBe(300)
    // A session gains a matching question (REQ-004/AC-01, D1)
    appendQuestion(files.many, 'xenon newcomer')
    await expect(body(win).locator('.hit')).toHaveCount(151, { timeout: 15000 })
    await expect(body(win).locator('.hit').last().locator('.t')).toHaveText('xenon newcomer')
    await expect(box(win)).toHaveValue('xenon')
    await expect(win.locator('.gsearch .shead .seg button.on')).toHaveText('Oldest first')
    expect(await body(win).evaluate((el) => el.scrollTop)).toBe(300)
    // Everything goes (D4): the box and its keyword stay, the placeholder names no number
    rmSync(join(home, '.claude', 'projects'), { recursive: true, force: true })
    rmSync(join(home, '.codex', 'sessions'), { recursive: true, force: true })
    await expect(body(win).locator('.gs-note')).toContainText('No sessions to search yet.', { timeout: 15000 })
    await expect(box(win)).toHaveValue('xenon')
    await expect(box(win)).toHaveAttribute('placeholder', 'Search questions…')
    expect(l.errors).toEqual([])
  } finally {
    await close(l, home)
  }
})

test('nothing to search: the box stays, its placeholder names no number, and the page says so (REQ-006)', async () => {
  const home = mkdtempSync(join(tmpdir(), 'agentshed-e2e-gs-empty-'))
  const proj = join(home, 'demo-proj')
  mkdirSync(proj, { recursive: true })
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ projects: { [proj]: {} } }))
  const l = await launch(home)
  const { win } = l
  try {
    await searchItem(win).click()
    await expect(box(win)).toBeVisible()
    await expect(box(win)).toHaveAttribute('placeholder', 'Search questions…')
    await expect(body(win).locator('.gs-note')).toHaveText('No sessions to search yet.Once an agent has had a conversation in a registered project, it can be searched here.')
    expect(l.errors).toEqual([])
  } finally {
    await close(l, home)
  }
})

test('during the startup scan the search runs over the restored sessions, and the scan then keeps the results (S2)', async () => {
  const { home } = mkHome()
  const first = await launch(home)
  await expect(first.win.locator('.pane-head h1')).toHaveText('Agents')
  await expect(first.win.locator('.startup-display-hint')).toHaveAttribute('data-state', 'ready', { timeout: 15000 })
  await closeApp(first.app)
  const l = await launch(home, { AGENTSHED_SCAN_DELAY_MS: '6000' }, first.userData)
  const { win } = l
  try {
    await searchItem(win).click()
    await box(win).fill('stale')
    await expect(win.locator('.gsearch .shead').first()).toContainText('Found 1 hit · 1 session · 1 project')
    // The reading is done and the scan is still held: the hint slot is the startup hint's again
    await expect(win.locator('.gsearch .startup-display-hint')).toHaveAttribute('data-state', 'scanning')
    await expect(win.locator('.gsearch .startup-display-hint')).toHaveAttribute('data-state', 'ready', { timeout: 15000 })
    await expect(win.locator('.gsearch .shead').first()).toContainText('Found 1 hit · 1 session · 1 project')
    expect(l.errors).toEqual([])
  } finally {
    await close(l, home)
  }
})

test('on a first launch a keyword typed before the first scan lands never reads as no hits: nothing to search, then the reading, then the results (S2)', async () => {
  const { home } = mkHome()
  const l = await launch(home, { AGENTSHED_SCAN_DELAY_MS: '6000', AGENTSHED_FETCH_DELAY_MS: '2000' })
  const { win } = l
  try {
    await searchItem(win).click()
    // What the page shows from here on: each text of the results area in order, and whether the reading hint came
    await win.locator('.gsearch').evaluate((pane) => {
      const shown = { results: [] as string[], reading: false }
      const note = (): void => {
        const text = pane.querySelector('.pane-body')?.textContent ?? ''
        if (shown.results.at(-1) !== text) shown.results.push(text)
        shown.reading ||= pane.querySelector('.reading-hint') !== null
      }
      note()
      new MutationObserver(note).observe(pane, { childList: true, subtree: true, characterData: true })
      Object.assign(window, { shown })
    })
    const shown = (): Promise<{ results: string[]; reading: boolean }> => win.evaluate(() => (window as unknown as { shown: { results: string[]; reading: boolean } }).shown)
    await box(win).fill('stale')
    // Past the typing pause, so a keyword that is searched would have been
    await win.waitForTimeout(400)
    await expect(body(win).locator('.gs-note')).toContainText('No sessions to search yet.')
    await expect(win.locator('.gsearch .startup-display-hint')).toHaveAttribute('data-state', 'scanning')
    expect((await shown()).reading).toBe(false)
    await expect(body(win).locator('.ph .pn')).toHaveText('stale-proj', { timeout: 20000 })
    const { results, reading } = await shown()
    expect(results).toEqual([expect.stringContaining('No sessions to search yet.'), '', expect.stringContaining('stale-proj')])
    expect(reading).toBe(true)
    await expect(win.locator('.gsearch .shead').first()).toContainText('Found 1 hit · 1 session · 1 project')
    expect(l.errors).toEqual([])
  } finally {
    await close(l, home)
  }
})

// ── #272: the way back to the results from a hit's session, or on into its project (US-003, J3–J7) ──

const LEFT = 'm15 18-6-6 6-6'
const RIGHT = 'm9 18 6-6-6-6'

test('a session opened from a hit: back to the results as they were left, or on into its project', async () => {
  const { home, files } = mkHome()
  const l = await launch(home, { AGENTSHED_RESCAN_MS: '1500' })
  const { win } = l
  try {
    await searchItem(win).click()
    await box(win).fill('xenon')
    await expect(body(win).locator('.hit')).toHaveCount(150, { timeout: 15000 })
    await win.locator('.gsearch .shead .seg button', { hasText: 'Oldest first' }).click()
    await body(win).evaluate((el) => { el.scrollTop = 400 })
    // The row brought into view before the click, so the position the page is left at is measured, not raced
    const row = body(win).locator('.hit', { hasText: 'xenon 37' })
    await row.scrollIntoViewIfNeeded()
    const left = await body(win).evaluate((el) => el.scrollTop)
    expect(left).toBeGreaterThan(400)
    await row.click()
    await expect(win.locator('.qlist .q.located .txt')).toHaveText('xenon 37', { timeout: 15000 })

    // One row of two exits where the back control sits: back to the results (left chevron), then into the
    // project (right chevron) — US-003/AC-01, session-view P10
    await expect(exits(win)).toHaveText(['Back to search results', 'Go to target-proj · Sessions'])
    expect(await exits(win).evaluateAll((els) => els.map((e) => e.querySelector('path')?.getAttribute('d')))).toEqual([LEFT, RIGHT])
    await win.screenshot({ path: 'e2e-out/global-search-exits-light.png' })
    const lightExit = await exits(win).first().evaluate((el) => getComputedStyle(el).color)
    await win.emulateMedia({ colorScheme: 'dark' })
    await expect.poll(() => exits(win).first().evaluate((el) => getComputedStyle(el).color)).not.toBe(lightExit)
    await win.screenshot({ path: 'e2e-out/global-search-exits-dark.png' })
    await win.emulateMedia({ colorScheme: 'light' })

    // A rescan while the session is on screen (J3): the session gains a matching question
    appendQuestion(files.many, 'xenon newcomer')
    await expect(win.locator('.qlist .q')).toHaveCount(151, { timeout: 15000 })

    // Back to the results as they were left — keyword, sort, scroll — and current for the keyword (US-003/AC-02)
    await exits(win).first().click()
    await expect(win.locator('.app')).toHaveClass(/dim-search/)
    await expect(box(win)).toHaveValue('xenon')
    await expect(win.locator('.gsearch .shead .seg button.on')).toHaveText('Oldest first')
    await expect(body(win).locator('.hit')).toHaveCount(151)
    await expect.poll(() => body(win).evaluate((el) => el.scrollTop)).toBe(left)
    expect(l.errors).toEqual([])
  } finally {
    await close(l, home)
  }
})

test('on into the project: its Sessions tab, or a stale project\'s note; a session reached from there or through the fork banner has the single back control', async () => {
  const { home } = mkHome()
  const l = await launch(home)
  const { win } = l
  try {
    // Into the project's Sessions tab (US-003/AC-03); a session opened there has the single back control (J4)
    await openHit(win, 'notarize', 'How do I notarize the app?')
    await exits(win).nth(1).click()
    await expect(win.locator('.pane-head h1')).toHaveText('target-proj')
    await expect(win.locator('.pane-head .tabs .tab.on')).toHaveText('Sessions')
    // Once, like the back control: leaving by the rail and coming back starts on Overview (project-detail::REQ-004/AC-02)
    await win.locator('.rail .ri').nth(0).click()
    await expect(win.locator('.pane-head h1')).toHaveText('Agents')
    await win.locator('.rail .ri').nth(1).click()
    await expect(win.locator('.pane-head h1')).toHaveText('target-proj')
    await expect(win.locator('.pane-head .tabs .tab.on')).toHaveText('Overview')
    await win.locator('.pane-head .tabs .tab', { hasText: 'Sessions' }).click()
    await win.locator('.pane-body .card .se', { hasText: 'xenon 1' }).click()
    await expect(win.locator('.pane-head .stitle')).toHaveText('xenon 1')
    await expect(win.locator('.pane-head .sback')).toHaveText(['Back to target-proj · Sessions'])

    // A stale project: the exit reads "Go to <project>" and lands on its stale note page (US-003/AC-03)
    await openHit(win, 'notarize', 'Notarize the stale build')
    await expect(exits(win)).toHaveText(['Back to search results', 'Go to stale-proj'])
    await exits(win).nth(1).click()
    await expect(win.locator('.pane-head h1')).toHaveText('stale-proj')
    await expect(win.locator('.pane-head .stale-tag')).toBeVisible()
    await expect(win.locator('.pane-head .tabs')).toHaveCount(0)

    // The fork parent through the banner: the single back control, which leads to the project's Sessions tab
    // (US-003/AC-04, J5)
    await openHit(win, 'notarize', 'Child asks to notarize the fork')
    await expect(exits(win)).toHaveCount(2)
    // The child's located question is its question 01, so a focus carried into the parent would land on the
    // parent's question 01; the parent opens with none
    await expect(win.locator('.qlist .q.focused .idx')).toHaveText('01')
    await win.locator('.banner a').click()
    await expect(win.locator('.qlist .q .txt')).toHaveText(['Parent question about signing'])
    await expect(win.locator('.qlist .q.located, .qlist .q.focused')).toHaveCount(0)
    await expect(win.locator('.pane-head .sback')).toHaveText(['Back to fork-proj · Sessions'])
    await win.locator('.pane-head .sback').click()
    await expect(win.locator('.pane-head h1')).toHaveText('fork-proj')
    await expect(win.locator('.pane-head .tabs .tab.on')).toHaveText('Sessions')
    expect(l.errors).toEqual([])
  } finally {
    await close(l, home)
  }
})

test('leaving the session for the search page and coming back keeps it with its exits; selecting another project replaces it (J6, J7)', async () => {
  const { home } = mkHome()
  const l = await launch(home)
  const { win } = l
  try {
    await openHit(win, 'notarize', 'How do I notarize the app?')
    // J7: to the search page, a new keyword, back to Projects — the session is still there with its two exits,
    // and "Back to search results" shows the new results
    await searchItem(win).click()
    await box(win).fill('stale')
    await expect(win.locator('.gsearch .shead').first()).toContainText('Found 1 hit · 1 session · 1 project')
    await win.locator('.rail .ri').nth(1).click()
    await expect(win.locator('.pane-head .stitle')).toHaveText('How do I notarize the app?')
    await expect(exits(win)).toHaveText(['Back to search results', 'Go to target-proj · Sessions'])
    await exits(win).first().click()
    await expect(box(win)).toHaveValue('stale')
    await expect(body(win).locator('.hit')).toHaveCount(1)

    // J6: with the session on screen, another project selected in the list replaces it; the Search item still
    // shows the page as left, and Projects then shows that project
    await win.locator('.rail .ri').nth(1).click()
    await expect(win.locator('.pane-head .stitle')).toHaveText('How do I notarize the app?')
    await win.locator('.side .row', { hasText: 'filler-01' }).click()
    await expect(win.locator('.pane-head h1')).toHaveText('filler-01')
    await expect(win.locator('.pane-head .tabs .tab.on')).toHaveText('Sessions')
    await searchItem(win).click()
    await expect(box(win)).toHaveValue('stale')
    await win.locator('.rail .ri').nth(1).click()
    await expect(win.locator('.pane-head h1')).toHaveText('filler-01')
    await expect(win.locator('.pane-head .stitle')).toHaveCount(0)
    expect(l.errors).toEqual([])
  } finally {
    await close(l, home)
  }
})

/**
 * Each control in the session page's exits row: its text's line boxes (counted as app-update.spec counts
 * them), whether the text is cut and drawn with an ellipsis, and whether the control ends inside the header's
 * content box; with how many tops the controls sit on
 */
async function exitsFit(win: Page): Promise<{ controls: { lines: number; cut: boolean; overflow: string; inside: boolean }[]; tops: number }> {
  return win.evaluate(() => {
    const lines = (el: Element): number => {
      const range = document.createRange()
      range.selectNodeContents(el)
      const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0).sort((a, b) => a.top - b.top)
      let count = 0
      let bottom = -Infinity
      for (const r of rects) {
        if (r.top >= bottom - 1) {
          count++
          bottom = r.bottom
        } else bottom = Math.max(bottom, r.bottom)
      }
      return count
    }
    const head = document.querySelector('.pane-head') as HTMLElement
    const contentRight = head.getBoundingClientRect().right - parseFloat(getComputedStyle(head).paddingRight)
    const buttons = [...document.querySelectorAll('.pane-head .exits .sback')]
    return {
      controls: buttons.map((b) => {
        const text = b.querySelector('span') as HTMLElement
        return { lines: lines(text), cut: text.scrollWidth > text.clientWidth, overflow: getComputedStyle(text).textOverflow, inside: b.getBoundingClientRect().right <= contentRight + 0.5 }
      }),
      tops: new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().top))).size
    }
  })
}

test('a long project name at the window\'s minimum width: the two exits, and the single back control, each stay on one line, cut with an ellipsis (J11)', async () => {
  const { home } = mkHome()
  // A registered project whose directory name is longer than the header can show, in the shape real directory
  // names take; "quasar" is in no other fixture text
  const name = 'a-project-with-a-rather-long-directory-name-kept-for-the-quarterly-reports'
  const dir = join(home, 'work', name)
  mkdirSync(dir, { recursive: true })
  const registry = join(home, '.claude.json')
  const config = JSON.parse(readFileSync(registry, 'utf8')) as { projects: Record<string, object> }
  config.projects[dir] = {}
  writeFileSync(registry, JSON.stringify(config))
  claude(home, dir, 'long-1', ['quasar readings for the report'], 5)
  const l = await launch(home)
  const { win } = l
  try {
    // The narrowest window the app allows (its main window's minimum width)
    await l.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(800, 700))
    await expect.poll(() => win.evaluate(() => window.innerWidth)).toBe(800)

    // The two exits: one row, each text on one line and cut, the row inside the header
    await openHit(win, 'quasar', 'quasar readings for the report')
    await expect(exits(win)).toHaveText(['Back to search results', `Go to ${name} · Sessions`])
    const cut = { lines: 1, cut: true, overflow: 'ellipsis', inside: true }
    await expect.poll(() => exitsFit(win)).toEqual({ controls: [cut, cut], tops: 1 })
    await win.screenshot({ path: 'e2e-out/global-search-exits-long.png' })

    // The single back control, on a session opened inside that project: the same
    await exits(win).nth(1).click()
    await expect(win.locator('.pane-head .tabs .tab.on')).toHaveText('Sessions')
    await win.locator('.pane-body .card .se', { hasText: 'quasar readings for the report' }).click()
    await expect(win.locator('.pane-head .sback')).toHaveText([`Back to ${name} · Sessions`])
    await expect.poll(() => exitsFit(win)).toEqual({ controls: [cut], tops: 1 })
    expect(l.errors).toEqual([])
  } finally {
    await close(l, home)
  }
})

// ── #273: ⌘⇧F and the Edit menu's "Search Sessions…" (US-004, J10) ──

/** The installed Edit menu's last two entries: "separator", or the item's id, label, accelerator and the three
 * flags a click on the item's handler does not check */
async function editMenuTail(app: ElectronApplication): Promise<string[]> {
  return app.evaluate(({ Menu }) =>
    (Menu.getApplicationMenu()?.items[1]?.submenu?.items ?? [])
      .slice(-2)
      .map((i) =>
        i.type === 'separator'
          ? 'separator'
          : `${i.id} | ${i.label} | ${i.accelerator ?? ''} | enabled ${String(i.enabled)} | visible ${String(i.visible)} | registerAccelerator ${String(i.registerAccelerator)}`
      )
  )
}

/** Every accelerator in the installed application menu, submenus included, as "id or role | accelerator" */
async function menuAccelerators(app: ElectronApplication): Promise<string[]> {
  return app.evaluate(({ Menu }) => {
    const out: string[] = []
    const walk = (items: Electron.MenuItem[]): void => {
      for (const i of items) {
        if (i.accelerator) out.push(`${i.id || i.role || i.label} | ${i.accelerator}`)
        if (i.submenu) walk(i.submenu.items)
      }
    }
    walk(Menu.getApplicationMenu()?.items ?? [])
    return out
  })
}

/** A chord with its modifiers in one spelling and order: Cmd, Command, CmdOrCtrl, CommandOrControl, and Super and
 * Meta (which Electron's accelerator documentation maps to Cmd on macOS) as one */
const chord = (accelerator: string): string =>
  accelerator
    .split('+')
    .map((k) => k.toLowerCase())
    .map((k) =>
      ['cmd', 'command', 'cmdorctrl', 'commandorcontrol', 'super', 'meta'].includes(k) ? 'cmd' : k === 'control' ? 'ctrl' : k === 'option' ? 'alt' : k
    )
    .sort()
    .join('+')

test('⌘⇧F through the application menu: from settings, a session page and the search page itself, the page as left with the focus in its box; the item follows the language (US-004, J10)', async () => {
  const { home } = mkHome()
  const l = await launch(home)
  const { app, win } = l
  try {
    // The test window is never shown: focus emulation lets it hold a real focus, as token-stats.spec.ts does
    const cdp = await win.context().newCDPSession(win)
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
    // The Edit menu ends with a separator and the item, bound to ⌘⇧F (US-004/AC-02)
    await win.waitForSelector('.rail')
    const item = 'enabled true | visible true | registerAccelerator true'
    expect(await editMenuTail(app)).toEqual(['separator', `searchSessions | Search Sessions… | CmdOrCtrl+Shift+F | ${item}`])
    // The chord is the item's alone, however another entry might spell it: the fold itself first, then every
    // accelerator installed — the roles' own included, as the undo role's shows
    expect(chord('Shift+CommandOrControl+F')).toBe(chord('CmdOrCtrl+Shift+F'))
    expect(chord('Super+Shift+F')).toBe(chord('CmdOrCtrl+Shift+F'))
    expect(chord('Control+Command+F')).not.toBe(chord('CmdOrCtrl+Shift+F'))
    const accelerators = await menuAccelerators(app)
    expect(accelerators).toContain('undo | CommandOrControl+Z')
    expect(accelerators.filter((a) => chord(a.split(' | ')[1]) === chord('CmdOrCtrl+Shift+F'))).toEqual(['searchSessions | CmdOrCtrl+Shift+F'])

    // From settings, a keyword typed before: the page as left, its box focused (US-004/AC-01, J10)
    await searchItem(win).click()
    await box(win).fill('notarize')
    await expect(win.locator('.gsearch .shead').first()).toContainText(NOTARIZE_HEADER)
    await win.locator('.ri.set').click()
    await expect(win.locator('.app')).toHaveClass(/dim-settings/)
    await clickSearchSessions(app)
    await expect(win.locator('.app')).toHaveClass(/dim-search/)
    await expect(box(win)).toHaveValue('notarize')
    await expect(box(win)).toBeFocused()

    // From a hit's session page (J10)
    await body(win).locator('.hit', { hasText: 'How do I notarize the app?' }).click()
    await expect(win.locator('.qlist .q.located .txt')).toHaveText('How do I notarize the app?', { timeout: 15000 })
    await clickSearchSessions(app)
    await expect(win.locator('.app')).toHaveClass(/dim-search/)
    await expect(box(win)).toHaveValue('notarize')
    await expect(box(win)).toBeFocused()

    // On the search page itself, with the focus taken away by the sort switch: the box takes it back, and the page
    // is otherwise as left
    await win.locator('.gsearch .shead .seg button', { hasText: 'Oldest first' }).click()
    await expect(box(win)).not.toBeFocused()
    await clickSearchSessions(app)
    await expect(box(win)).toBeFocused()
    await expect(box(win)).toHaveValue('notarize')
    await expect(win.locator('.gsearch .shead .seg button.on')).toHaveText('Oldest first')

    // The item follows the in-app language, and still opens the page (US-004/AC-02)
    await win.locator('.ri.set').click()
    await win.getByTestId('language-trigger').click()
    await win.getByTestId('language-pop').locator('[data-lang="zh"]').click()
    await expect.poll(async () => (await editMenuTail(app))[1]).toBe(`searchSessions | 搜索会话… | CmdOrCtrl+Shift+F | ${item}`)
    await clickSearchSessions(app)
    await expect(win.locator('.gsearch .pane-head h1')).toHaveText('搜索')
    await expect(box(win)).toBeFocused()
    await expect(box(win)).toHaveValue('notarize')
    expect(l.errors).toEqual([])
  } finally {
    await close(l, home)
  }
})
