import type {} from '../src/renderer/src/env'
import { appendFileSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, chmodSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { closeApp } from './close-app'
import { AGENT_SIDES } from '../src/shared/validate'
import { localDayOffset } from './support/dates'
import { mkUsageHome, mkEmptyProjectHome, writeWithDirs } from './support/homes'
import { makeUserData, launch, close, launchWindow, closeWindow, launchAppearance, startApp, failOnMainErrors } from './support/launch'
import { mkHome, box, body, exits, openHit, clickSearchSessions } from './support/search-home'
import { effectiveDark, near, rgb, type Rgb } from './support/colors'
import { ERR } from '../src/shared/errors'

const mainErrors = failOnMainErrors()

const dateKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
/** A row of the usage archive on the Codex side, `daysAgo` days back */
const archiveRow = (daysAgo: number, projectKey: string, model: string, total: number): object =>
  ({ day: dateKey(localDayOffset(daysAgo)), side: 'codex', projectKey, model, input: total, output: 0, cacheRead: 0, cacheWrite: 0, total })

test('the archive: a seeded historical archive file → the trend includes an archived span with a note, and the main process reports no errors', async () => {
  // Build a historical row whose source file is long gone (simulating the state after the agent cleaned up
  // old sessions)
  const userData = makeUserData()
  writeFileSync(
    join(userData, 'usage-archive.json'),
    JSON.stringify({
      version: 1,
      rows: [
        {
          day: '2020-01-01',
          side: 'claude',
          projectKey: '/legacy',
          model: 'claude-legacy',
          input: 1,
          output: 1,
          cacheRead: 0,
          cacheWrite: 0,
          total: 12345
        }
      ]
    })
  )
  // A fixture home is mandatory: this case only cares about the archive file in userData, but without an
  // injected home it scanned
  // **the developer's real ~/.claude**; and since makeUserData() gives a fresh temporary directory every
  // time, the token cache
  // is always cold, so the first-paint time follows each person's data volume. CI stayed green because its
  // home is empty, while locally with 600MB+
  // of data it failed two runs out of three (2026-08-03, ticket 03a).
  const { app, errors } = await startApp({ userData, home: mkEmptyProjectHome() })
  const win = await app.firstWindow()
  await expect(win.locator('.pane-head h1')).toHaveText('Agents')
  // The archive note appears (that day's source file is absent → it counts toward archivedDays)
  await expect(win.locator('.arch-note')).toBeVisible()
  expect(errors).toEqual([])
  await closeApp(app)
  rmSync(userData, { recursive: true, force: true })
})

test('the archive retains a past day whose live figure fell under the same stamp (ADR-0026): the retained figure shows on both pages, with no hatching, while the archived-only day still hatches', async () => {
  // The fixture home has Claude usage of 1500 tokens two days ago. The seeded v2 archive holds 5,000,000
  // for that (day, side) under the app's own accounting stamp, so the scan's lower live figure is a
  // same-stamp decrease on a past day: retained, drawn like any other day (spec C10, G15). The 2020 row
  // has no live counterpart at all: archived-only, hatched and counted in the note (spec C6, C9).
  const home = mkUsageHome()
  const proj = join(home, 'demo-proj')
  const d = localDayOffset(2)
  const pad = (n: number): string => String(n).padStart(2, '0')
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  // The stamp the app composes: package.json version + the cache structure version. The cache version
  // is a literal here on purpose: a bump turns this case red (the seeded pair reads as another stamp and
  // the decrease is accepted) instead of silently passing — update it together with CACHE_VERSION.
  const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as { version: string }
  const stamp = `${pkg.version}+c22`
  const retainedRow = {
    day,
    side: 'claude',
    projectKey: proj.toLowerCase(),
    model: 'claude-fable-5',
    input: 4_000_000,
    output: 1_000_000,
    cacheRead: 0,
    cacheWrite: 0,
    total: 5_000_000
  }
  const legacyRow = { day: '2020-01-01', side: 'claude', projectKey: '/legacy', model: 'claude-legacy', input: 1, output: 1, cacheRead: 0, cacheWrite: 0, total: 12345 }
  const userData = makeUserData()
  writeFileSync(
    join(userData, 'usage-archive.json'),
    JSON.stringify({
      version: 2,
      rows: [legacyRow, retainedRow],
      stamps: { [`${day}\u0000claude`]: stamp, ['2020-01-01\u0000claude']: stamp },
      observed: {},
      superseded: []
    })
  )
  const { app, errors } = await startApp({ userData, home })
  const win = await app.firstWindow()
  await expect(win.locator('.pane-head h1')).toHaveText('Agents')
  // Cross-project page: the retained day carries the archived figure and no hatching
  const bar = win.locator(`.chart .col[data-day="${day}"]`)
  await expect(bar).toHaveAttribute('data-tip', /Anthropic\s+5\.0M/)
  await expect(bar.locator('.sp.anthropic:not(.arch)')).toHaveCount(1)
  await expect(bar.locator('.sp.arch')).toHaveCount(0)
  // The archived-only day still drives the note
  await expect(win.locator('.arch-note')).toBeVisible()
  // Project page: the same day derives from the same rows (spec G6)
  await win.locator('.rail .ri').nth(1).click()
  await win.locator('.side .row', { hasText: 'demo-proj' }).click()
  const projBar = win.locator(`.chart .col[data-day="${day}"]`)
  await expect(projBar).toHaveAttribute('data-tip', /Anthropic\s+5\.0M/)
  await expect(projBar.locator('.sp.anthropic:not(.arch)')).toHaveCount(1)
  await expect(projBar.locator('.sp.arch')).toHaveCount(0)
  expect(errors).toEqual([])
  await closeApp(app)
  rmSync(userData, { recursive: true, force: true })
  rmSync(home, { recursive: true, force: true })
})

test('token-stats::REQ-005: an archive holding rows of a side this build does not know → the page loads with them left out of the figures and the note, and the file keeps them', async () => {
  // A newer build that adds a side archives its rows into the user-data directory this build reads. The side's
  // name is generated outside the set, so a side added later can never take it. Counted, the rows would raise the
  // all-history figure and make 2019-12-31 a second archived-only day — and before they were held apart, the scan
  // threw on them and the first-scan skeleton never left.
  let outside = 'side-from-a-newer-build'
  while (AGENT_SIDES.has(outside)) outside += '+'
  const row = (day: string, side: string, total: number): Record<string, unknown> =>
    ({ day, side, projectKey: '/legacy', model: 'gemini-3.8-flash-n', input: total, output: 0, cacheRead: 0, cacheWrite: 0, total })
  const theirs = [row('2019-12-31', outside, 5_000), row('2020-01-02', outside, 900_000)]
  const userData = makeUserData()
  writeFileSync(join(userData, 'usage-archive.json'),
    JSON.stringify({ version: 2, rows: [row('2020-01-02', 'claude', 12_000), ...theirs], stamps: {}, observed: {}, superseded: [] }))
  const home = mkEmptyProjectHome()
  const { app, errors, stderr } = await startApp({ userData, home })
  const win = await app.firstWindow()
  await expect(win.locator('.arch-note')).toContainText('For 1 of those days (earliest 2020-01-02)')
  await expect(win.locator('.sk-page')).toHaveCount(0)
  await expect(win.locator('.pane-head .tot-row .tot-c').first().locator('.v')).toHaveText('12k')
  expect(errors).toEqual([])
  expect(stderr.filter((t) => t.includes('scan failed'))).toEqual([])
  await closeApp(app)
  const file = JSON.parse(readFileSync(join(userData, 'usage-archive.json'), 'utf8')) as { rows: Array<{ side: string }> }
  expect(file.rows.filter((r) => r.side === outside)).toEqual(theirs)
  rmSync(userData, { recursive: true, force: true })
  rmSync(home, { recursive: true, force: true })
})

test('the trend chart is stacked bars: segmented by provider within a bar, and switching to a single side leaves only that side\'s provider segments', async () => {
  const l = await launch(undefined, mkUsageHome())
  const win = await l.app.firstWindow()
  // Combined mode: the fixture seeds usage on both sides → both the Anthropic and OpenAI segments should be
  // present
  const cols = win.locator('.chart .col')
  await expect(cols).toHaveCount(30)
  // Group titles render in sentence case, as written in the dictionary: innerText sees the rendered
  // (transformed) text, so an uppercase transform on .grp-t would turn this red
  await expect(win.getByRole('group', { name: 'Trend days' }).getByRole('button', { name: '30', exact: true })).toHaveAttribute('aria-pressed', 'true')
  // The all-history card is the bare window label — no parenthetical note trails it
  await expect(win.locator('.tot-row .tot-c .k').first()).toHaveText('Total · all history')
  const anthropicSegs = win.locator('.chart .col .sp.anthropic')
  await expect(anthropicSegs.first()).toBeVisible()
  // The legend is by provider (with at least an Anthropic entry)
  await expect(win.locator('.legend .lg .sw.anthropic')).toBeVisible()
  // Pin down "the OpenAI segment really exists before switching" first — otherwise the zeroing assertion
  // below would be tautologically true
  // with no Codex data and would test nothing (a hazard that existed back when it read the real home)
  expect(await win.locator('.chart .col .sp.openai').count()).toBeGreaterThan(0)
  // Switch to the Claude side: no OpenAI segment should remain
  await win.locator('.grp-t .seg button', { hasText: 'Claude' }).click()
  await expect(win.locator('.chart .col .sp.openai')).toHaveCount(0)
  // Switch back to combined and the legend returns
  await win.locator('.grp-t .seg button', { hasText: 'Total' }).click()
  await expect(win.locator('.legend')).toBeVisible()
  expect(l.errors).toEqual([])
  await close(l)
})

test('the provider colours apply: the segments and the legend match, with their own values in light and dark', async () => {
  const l = await launch(undefined, mkUsageHome())
  const win = await l.app.firstWindow()
  const read = async (): Promise<Record<string, string>> =>
    win.evaluate(() => {
      const cs = getComputedStyle(document.documentElement)
      return {
        anthropic: cs.getPropertyValue('--p-anthropic').trim(),
        openai: cs.getPropertyValue('--p-openai').trim(),
        google: cs.getPropertyValue('--p-google').trim()
      }
    })
  // Wait for the stylesheet to actually apply before reading CSS variables: reading directly gives an empty
  // string (the styles have not finished loading).
  // This race was always there and only surfaced reliably once app:// changed the load timing — a rendered
  // element is used as the gate.
  await expect(win.locator('.chart .col').first()).toBeVisible()
  const light = await read()
  expect(light.anthropic.toLowerCase()).toBe('#d97757')
  expect(light.openai.toLowerCase()).toBe('#10a37f')
  expect(light.google.toLowerCase()).toBe('#4285f4')
  // The segment and the legend take the same variable
  const segBg = await win.locator('.chart .col .sp.anthropic').first().evaluate((el) => getComputedStyle(el).backgroundColor)
  const lgBg = await win.locator('.legend .lg .sw.anthropic').first().evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(segBg).toBe(lgBg)
  // Dark mode has its own set (lightened)
  await win.emulateMedia({ colorScheme: 'dark' })
  const dark = await read()
  expect(dark.anthropic.toLowerCase()).not.toBe(light.anthropic.toLowerCase())
  expect(dark.openai.toLowerCase()).not.toBe(light.openai.toLowerCase())
  expect(l.errors).toEqual([])
  await close(l)
})

/** The chart's side filter, beside which the heading holds the unit control of the same form */
const SIDE_SWITCH = '.seg:not(.trend-units) button'

/**
 * Every use site of the trend chart runs the same set of assertions.
 * A new use site only needs one more line in this list — avoiding "one place tested, another missed" (the
 * lesson of the 2026-07-30 missed edit).
 */
const TREND_MOUNTS = [
  {
    name: 'Agents page · Token tab',
    async goto(win: import('@playwright/test').Page) {
      await win.locator('.pane-head .tabs .tab', { hasText: 'Token' }).click()
    }
  },
  {
    name: 'project detail · Overview tab',
    async goto(win: import('@playwright/test').Page) {
      await win.locator('.rail .ri').nth(1).click()
      const rows = win.locator('.side .row')
      // The fixture home guarantees exactly one project, so the "skip if this machine has no project" branch is
    // no longer needed
      await rows.first().waitFor({ state: 'visible', timeout: 8000 })
      await rows.first().click()
      await win.locator('.pane-head .tabs .tab', { hasText: 'Overview' }).click()
    }
  }
]

/** Hover a bar of the trend chart and read where its tooltip is. `whole`: each corner is what is painted there, so
 * neither an ancestor's clipping nor anything over it hides a part. `room`: what the scrolling body has above the bar. */
async function hoverTip(bar: Locator): Promise<{ text: string | null; whole: boolean; inPane: boolean; height: number; room: number }> {
  await bar.hover({ force: true })
  const text = bar.page().getByTestId('bar-tip')
  await expect(text).toBeVisible()
  return bar.evaluate((col) => {
    const inner = document.querySelector('[data-testid="bar-tip"]')!
    const tip = inner.parentElement!
    const r = tip.getBoundingClientRect()
    // The pointer passes through it, and so would the hit test
    tip.style.pointerEvents = 'auto'
    const whole = [r.left + 4, r.right - 4].every((x) => [r.top + 4, r.bottom - 4].every((y) => tip.contains(document.elementFromPoint(x, y))))
    tip.style.pointerEvents = 'none'
    const pane = col.closest('.pane')!.getBoundingClientRect()
    let body = col.parentElement!
    while (getComputedStyle(body).overflowY !== 'auto') body = body.parentElement!
    return {
      text: inner.textContent, whole, inPane: r.left >= pane.left && r.right <= pane.right,
      height: r.height, room: col.getBoundingClientRect().top - body.getBoundingClientRect().top
    }
  })
}

for (const mount of TREND_MOUNTS) {
  test(`the trend chart [${mount.name}]: the date axis is in place and the hover tooltip is not clipped by an ancestor`, async () => {
    // Fixture data is mandatory: with no data, "label count === data bar count" is 0 === 0 and
    // the whole geometric assertion set passes vacuously — it runs and verifies nothing. The project detail
    // one is even more direct:
    // with no project it was skipped, which in CI meant zero coverage.
    const l = await launch(undefined, mkUsageHome())
    const win = await l.app.firstWindow()
    await mount.goto(win)
    await expect(win.locator('.chart .col').first()).toBeVisible()
    await expect(win.locator('.chart .col')).toHaveCount(30)
    // Pin down that there really are data bars first, or the geometric checks below would be tautologically
    // true over an empty set
    expect(await win.locator('.chart .col .sp').count()).toBeGreaterThan(0)

    // (1) The x axis geometric check: the label set = the current view's data days (the default window width
    //     fits every label),
    //     with no overlap, nothing outside the axis container, and each label pinned to its bar centre (the
    //     clamped first and last being the exception).
    //     Using "the span count / the non-empty count" as a stand-in for visible is forbidden — overlapping
    //     and out-of-bounds labels are non-empty too.
    //     A known gap: the window-resize ResizeObserver wiring and resize-plus-refresh concurrency are not
    //     automated
    //     (the condition for covering them: a stable driver for electron setBounds; the thinning logic itself
    //     is covered by axis.test.ts).
    const checkAxis = (): Promise<string[]> => win.evaluate(() => {
      const axisEl = document.querySelector<HTMLElement>('.xaxis')
      const chartEl = document.querySelector<HTMLElement>('.chart')
      if (!axisEl || !chartEl) return ['no-mount']
      const problems: string[] = []
      const aR = axisEl.getBoundingClientRect()
      const spans = Array.from(axisEl.children) as HTMLElement[]
      const cols = Array.from(chartEl.children) as HTMLElement[]
      const dataCols = cols.filter((c) => c.querySelector('.sp'))
      if (spans.length !== dataCols.length)
        problems.push(`label count ${spans.length} ≠ data bar count ${dataCols.length}`)
      let prevRight = -Infinity
      for (const s of spans) {
        const r = s.getBoundingClientRect()
        if (r.left < prevRight + 1) problems.push(`overlap: ${s.textContent}`)
        prevRight = r.right
        if (r.left < aR.left - 0.5 || r.right > aR.right + 0.5) problems.push(`out of bounds: ${s.textContent}`)
        const day = s.getAttribute('data-day')
        const col = cols.find((c) => c.getAttribute('data-day') === day)
        if (!col) {
          problems.push(`no matching bar: ${s.textContent}`)
          continue
        }
        const cR = col.getBoundingClientRect()
        const off = Math.abs((cR.left + cR.right) / 2 - (r.left + r.right) / 2)
        const atEdge = r.left <= aR.left + 1.5 || r.right >= aR.right - 1.5
        if (off > 1 && !atEdge) problems.push(`offset ${off.toFixed(1)}px: ${s.textContent}`)
      }
      return problems
    })
    expect(await checkAxis()).toEqual([])

    // After a view switch the axis follows the current view's data days (combined → Claude → combined, with
    // no residue either way)
    for (const m of ['Claude', 'Total']) {
      await win.locator('.grp-t .seg button', { hasText: m }).click()
      expect(await checkAxis(), `after switching to ${m}`).toEqual([])
    }

    // (2) The hover tooltip is seen whole and says what its bar holds. Using "the data-tip attribute exists" as a
    //     stand-in for visible is forbidden — a clipped tooltip has the attribute too.
    const bar = win.locator('.chart .col').nth(15)
    expect(await hoverTip(bar)).toMatchObject({ whole: true, inPane: true, text: await bar.getAttribute('data-tip') })
    expect(await bar.getAttribute('data-tip')).toContain('total')
    await win.locator('.xaxis').hover()
    await expect(win.getByTestId('bar-tip')).toHaveCount(0)

    expect(l.errors).toEqual([])
    await close(l)
  })
}

// Which amounts are labelled is value-axis.test.ts's; this is the wiring: the axis and the bars share one scale, and the
// axis follows the bars in view. One mount is enough, since both pages draw the one chart and pass it nothing for this.
test('the trend chart: the vertical axis measures the bars and follows the view (token-stats::REQ-007)', async () => {
  const home = mkEmptyProjectHome()
  const dir = join(home, '.claude', 'projects', '-vertical-axis')
  mkdirSync(dir, { recursive: true })
  const used = (ago: number, tokens: number): string =>
    JSON.stringify({
      type: 'assistant',
      timestamp: localDayOffset(ago).toISOString(),
      message: {
        model: 'claude-fable-5',
        usage: { input_tokens: tokens, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
      }
    })
  writeFileSync(join(dir, 'a.jsonl'), [used(75, 490_000_000), used(45, 49_000_000), used(2, 240_000), used(1, 100_000)].join('\n') + '\n')
  const l = await launch(undefined, home)
  try {
    const win = await l.app.firstWindow()
    const labels = win.locator('.chart .ytick span')
    const bars = win.locator('.chart .col')
    await expect(labels).toHaveText(['0', '50k', '100k', '150k', '200k'])

    // The 100k bar ends at the 100k line, and 0 is the bars' foot (under a pixel: bar heights are whole percentages)
    const top = await bars.nth(28).evaluate((el) => el.getBoundingClientRect())
    const lineAt = (text: string): Promise<number> =>
      win.locator('.chart .ytick', { has: win.getByText(text, { exact: true }) }).evaluate((el) => el.getBoundingClientRect().bottom)
    expect(top.height).toBeGreaterThan(20)
    expect(Math.abs((await lineAt('100k')) - top.top)).toBeLessThan(1)
    expect(Math.abs((await lineAt('0')) - top.bottom)).toBeLessThan(1)

    // The totals card dims bars and leaves the axis alone
    await win.locator('.tot-c', { hasText: 'Today' }).click()
    await expect(win.locator('.chart .col.out')).toHaveCount(29)
    await expect(labels).toHaveText(['0', '50k', '100k', '150k', '200k'])

    // A side with no usage has no labels, and the bars do not move sideways
    const firstLeft = (): Promise<number> => bars.first().evaluate((el) => el.getBoundingClientRect().left)
    const left = await firstLeft()
    await win.locator('.grp-t .seg button', { hasText: 'Codex' }).click()
    await expect(labels).toHaveCount(0)
    expect(await firstLeft()).toBe(left)
    await win.locator('.grp-t .seg button', { hasText: 'Total' }).click()

    // The wider span brings a larger day into view. At the minimum width, with the longest kind of label
    await l.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(800, 700))
    await expect.poll(() => win.evaluate(() => window.innerWidth)).toBe(800)
    await win.locator('.trend-span-choice', { hasText: '90' }).click()
    await expect(labels).toHaveText(['0', '100M', '200M', '300M', '400M'])
    const box = (): Promise<{ inside: boolean; clearOfBars: boolean; apart: boolean }> =>
      win.evaluate(() => {
        const rect = (el: Element): DOMRect => el.getBoundingClientRect()
        const chartEl = document.querySelector('.chart')!
        const chart = rect(chartEl)
        const innerLeft = chart.left + chartEl.clientLeft // past the border: a label on it is not inside
        const texts = [...document.querySelectorAll('.chart .ytick span')].map(rect)
        return {
          inside: texts.every((r) => r.left > innerLeft && r.top > chart.top && r.bottom < chart.bottom),
          clearOfBars: Math.max(...texts.map((r) => r.right)) < rect(document.querySelector('.chart .col')!).left,
          apart: texts.slice(1).every((r, i) => r.bottom < texts[i].top)
        }
      })
    expect(await box()).toEqual({ inside: true, clearOfBars: true, apart: true })

    // Chinese writes the amounts in its own units (i18n::REQ-004), and its longest kind of label fits too. The card's figure is
    // the same total, rounded
    await win.locator('.ri.set').click()
    await win.getByTestId('language-trigger').click()
    await win.getByTestId('language-pop').locator('[data-lang="zh"]').click()
    await win.locator('.rail .ri').first().click()
    await win.locator('.trend-span-choice', { hasText: '60' }).click()
    await expect(labels).toHaveText(['0', '1000万', '2000万', '3000万', '4000万'])
    await expect(win.locator('.tot-c .v').first()).toHaveText('5.4亿')
    expect(await box()).toEqual({ inside: true, clearOfBars: true, apart: true })
    expect(l.errors).toEqual([])
  } finally {
    await close(l)
  }
})

// Ticket grok-side/#124 (spec D1a): a side newly in use has volume only on recent days, and its
// share of a shared-scale bar is thin. Both single-side answers are asserted geometrically: the
// thin xAI segment measures a real height in combined mode rather than disappearing, and Grok mode
// labels only its own data days under D6.
test('a newly adopted side: the thin xAI segment survives, and Grok mode labels only its data days', async () => {
  const home = mkdtempSync(join(tmpdir(), 'agentshed-e2e-gktrend-'))
  const proj = join(home, 'demo-proj')
  mkdirSync(proj, { recursive: true })
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ projects: { [proj]: {} } }))
  // Claude: heavy volume on three days — the shared scale is what makes grok's segment thin
  const enc = proj.replace(/[^a-zA-Z0-9]/g, '-')
  const cdir = join(home, '.claude', 'projects', enc)
  mkdirSync(cdir, { recursive: true })
  const cUsage = (at: Date, inTok: number): string =>
    JSON.stringify({
      type: 'assistant',
      timestamp: at.toISOString(),
      message: {
        model: 'claude-fable-5',
        usage: { input_tokens: inTok, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
      }
    })
  writeFileSync(
    join(cdir, 'a.jsonl'),
    [
      JSON.stringify({ type: 'user', timestamp: localDayOffset(3).toISOString(), message: { role: 'user', content: 'Q' } }),
      cUsage(localDayOffset(3), 100_000),
      cUsage(localDayOffset(1), 100_000),
      cUsage(localDayOffset(0), 100_000)
    ].join('\n') + '\n'
  )
  // Grok: registered, with small turns on two of the days (the real update-stream shape)
  mkdirSync(join(home, '.grok'), { recursive: true })
  writeFileSync(join(home, '.grok', 'trusted_folders.toml'), `[folders."${proj}"]\ntrusted = true\n`)
  const gdir = join(home, '.grok', 'sessions', encodeURIComponent(proj), '019f-e2e-trend')
  mkdirSync(gdir, { recursive: true })
  writeFileSync(join(gdir, 'summary.json'), JSON.stringify({ info: { id: '019f-e2e-trend', cwd: proj } }))
  const gTurn = (at: Date, input: number, output: number): string =>
    JSON.stringify({
      timestamp: Math.floor(at.getTime() / 1000),
      method: '_x.ai/session/update',
      params: {
        sessionId: '019f-e2e-trend',
        update: {
          sessionUpdate: 'turn_completed',
          prompt_id: 'p',
          stop_reason: 'end_turn',
          usage: {
            inputTokens: input,
            outputTokens: output,
            totalTokens: input + output,
            cachedReadTokens: 0,
            cacheCreationTokens: 0,
            costUsdTicks: 1234567,
            modelUsage: {
              'grok-4.5-build': { inputTokens: input, outputTokens: output, cachedReadTokens: 0, cacheCreationTokens: 0, costUsdTicks: 1234567 }
            }
          }
        }
      }
    })
  writeFileSync(
    join(gdir, 'updates.jsonl'),
    [gTurn(localDayOffset(2), 2000, 500), gTurn(localDayOffset(0), 1500, 300)].join('\n') + '\n'
  )

  const l = await launch(undefined, home)
  const win = await l.app.firstWindow()
  await win.locator('.pane-head .tabs .tab', { hasText: 'Token' }).click()
  await expect(win.locator('.chart .col').first()).toBeVisible()

  // The cross-project totals include the newly adopted side. Its figure now lives in that side's own
  // card rather than in a subtitle listing all three, so the assertion reads the card — the claim is
  // unchanged, only where the answer is rendered.
  const gkCard = win.locator('.pane-head .stats .stat', { has: win.locator('.badge.gk') })
  await expect(gkCard.locator('.v')).not.toHaveText('0')

  // Combined mode: the xAI segments exist on grok's two days and measure a real height at this
  // scale. The thinness is asserted too — a case where the segment happened to be tall would prove
  // nothing about the disappearing-thin-segment failure D1a names.
  const xaiHeights = await win
    .locator('.chart .sp.xai')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))
  expect(xaiHeights.length).toBe(2)
  for (const h of xaiHeights) expect(h).toBeGreaterThan(0)
  expect(Math.max(...xaiHeights), 'the fixture must actually produce the thin case').toBeLessThan(10)

  // The legend lists xAI only because it appears in the window
  await expect(win.locator('.legend')).toContainText('xAI')

  // Grok mode: only that side's volume, so only its two data days carry segments and axis labels
  await win.locator('.grp-t .seg button', { hasText: 'Grok' }).click()
  await expect(win.locator('.chart .col .sp')).toHaveCount(2)
  expect(await win.locator('.chart .col .sp.xai').count()).toBe(2)
  await expect(win.locator('.xaxis span')).toHaveCount(2)

  expect(l.errors).toEqual([])
  await close(l)
})

// Ticket grok-side/#127 (closeout): the combinations no single ticket owns — one day where all
// three sides have volume, and one project whose session list mixes all three sides by time.
// (The third combination — a count-3 row's hover naming all three sides — is already pinned by the
// #123 badge e2e over the three-side fixture.)
test('three sides on one day segment together, and one project mixes all three sides\' sessions by time', async () => {
  const home = mkdtempSync(join(tmpdir(), 'agentshed-e2e-tri-combo-'))
  const proj = join(home, 'demo-proj')
  mkdirSync(proj, { recursive: true })
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ projects: { [proj]: {} } }))
  const enc = proj.replace(/[^a-zA-Z0-9]/g, '-')
  const cdir = join(home, '.claude', 'projects', enc)
  mkdirSync(cdir, { recursive: true })
  // Claude: one session, one question, volume today (newest)
  writeFileSync(
    join(cdir, 'a.jsonl'),
    [
      JSON.stringify({ type: 'user', timestamp: localDayOffset(0).toISOString(), message: { role: 'user', content: 'Claude question' } }),
      JSON.stringify({ type: 'assistant', timestamp: localDayOffset(0).toISOString(), message: { model: 'claude-fable-5', usage: { input_tokens: 50_000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } })
    ].join('\n') + '\n'
  )
  // Codex: one session, volume today (oldest of the three)
  const sdir = join(home, '.codex', 'sessions', '2026', '01', '01')
  mkdirSync(sdir, { recursive: true })
  const at = (h: number): string => { const d = localDayOffset(0); d.setHours(h); return d.toISOString() }
  writeFileSync(
    join(sdir, 'rollout-019fb0c0-2222-7af3-af7d-8505cedf1ec2.jsonl'),
    [
      JSON.stringify({ timestamp: at(1), type: 'session_meta', payload: { cwd: proj } }),
      JSON.stringify({ timestamp: at(1), type: 'turn_context', payload: { model: 'gpt-5.6-sol', cwd: proj } }),
      JSON.stringify({ timestamp: at(1), type: 'event_msg', payload: { type: 'user_message', message: 'Codex question' } }),
      JSON.stringify({ timestamp: at(1), type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: { input_tokens: 30_000, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 50, total_tokens: 30_050 } } } })
    ].join('\n') + '\n'
  )
  // Grok: one session, volume today (middle)
  mkdirSync(join(home, '.grok'), { recursive: true })
  writeFileSync(join(home, '.grok', 'trusted_folders.toml'), `[folders."${proj}"]\ntrusted = true\n`)
  const gdir = join(home, '.grok', 'sessions', encodeURIComponent(proj), '019f-combo')
  mkdirSync(gdir, { recursive: true })
  writeFileSync(join(gdir, 'summary.json'), JSON.stringify({ info: { id: '019f-combo', cwd: proj } }))
  const gts = (h: number): number => { const d = localDayOffset(0); d.setHours(h); return Math.floor(d.getTime() / 1000) }
  writeFileSync(
    join(gdir, 'updates.jsonl'),
    [
      JSON.stringify({ timestamp: gts(6), method: '_x.ai/session/update', params: { sessionId: 's', update: { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'Grok question' }, _meta: { promptIndex: 0 } } } }),
      JSON.stringify({ timestamp: gts(6), method: '_x.ai/session/update', params: { sessionId: 's', update: { sessionUpdate: 'turn_completed', usage: { inputTokens: 10_000, outputTokens: 20, totalTokens: 10_020, cachedReadTokens: 0, cacheCreationTokens: 0, costUsdTicks: 1, modelUsage: { 'grok-4.5-build': { inputTokens: 10_000, outputTokens: 20, cachedReadTokens: 0, cacheCreationTokens: 0 } } } } } })
    ].join('\n') + '\n'
  )

  const l = await launch(undefined, home)
  const win = await l.app.firstWindow()
  // (1) The trend: today's bar carries all three providers' segments, each with a real height
  await win.locator('.pane-head .tabs .tab', { hasText: 'Token' }).click()
  const today = win.locator('.chart .col').last()
  for (const cls of ['anthropic', 'openai', 'xai']) {
    const h = await today.locator(`.sp.${cls}`).evaluate((el) => el.getBoundingClientRect().height)
    expect(h, `today's ${cls} segment must measure a real height`).toBeGreaterThan(0)
  }
  await expect(win.locator('.legend')).toContainText('xAI')

  // (2) The session list mixes all three sides, newest first: Claude (today late) → Grok (06:00) → Codex (01:00)
  await win.locator('.rail .ri').nth(1).click()
  await win.locator('.side .row').first().click()
  await win.locator('.pane-head .tabs .tab', { hasText: 'Sessions' }).click()
  const rows = win.locator('.pane-body .card .se')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0).locator('.t')).toHaveText('Claude question')
  await expect(rows.nth(1).locator('.t')).toHaveText('Grok question')
  await expect(rows.nth(2).locator('.t')).toHaveText('Codex question')
  await expect(rows.nth(0).locator('.badge.cl')).toHaveText('CC')
  await expect(rows.nth(1).locator('.badge.gk')).toHaveText('GK')
  await expect(rows.nth(2).locator('.badge.cx')).toHaveText('CX')

  expect(l.errors).toEqual([])
  await close(l)
})

test('the time window drives every region at once: side figures, composition, model rows, project rows and the dimmed span', async () => {
  // The failure this guards against is **partial** propagation — some figures following the selection
  // and others staying on the previous window. Reading the regions one at a time would pass on a
  // page that is internally inconsistent, so each snapshot takes them all in a single pass (spec G3,
  // token-stats::REQ-009/AC-05).
  const home = mkUsageHome()
  // A brisk rescan interval for the G13 check at the end: the automatic scan is the only refresh path
  // since the manual control was removed (2026-08-23)
  const l = await launch(undefined, home, { AGENTSHED_RESCAN_MS: '250' })
  const win = await l.app.firstWindow()
  await win.locator('.pane-head .tabs .tab', { hasText: 'Token' }).click()
  await expect(win.locator('.chart .col').first()).toBeVisible()

  const readAll = (): Promise<{
    sides: string[]
    comp: string[]
    models: string[]
    dimmed: number
    bars: number
    selected: string
    modelTitle: string
    projects: string[]
    projectTitle: string
  }> =>
    win.evaluate(() => {
      const txt = (sel: string): string[] =>
        Array.from(document.querySelectorAll(sel)).map((e) => (e.textContent ?? '').trim())
      return {
        sides: txt('.pane-head .stats .stat .v'),
        comp: txt('.comp-lg b'),
        models: txt('.models .m .num'),
        dimmed: document.querySelectorAll('.chart .col.out').length,
        bars: document.querySelectorAll('.chart .col').length,
        selected: (document.querySelector('.tot-c.on .k')?.textContent ?? '').trim(),
        // The heading that belongs to each list, taken structurally: the first .grp-t in the
        // pane is the trend chart's title, so an ordinal selector reads the wrong element
        modelTitle: (document.querySelector('.models')?.previousElementSibling?.textContent ?? '').trim(),
        projects: txt('.project-rows .m .num'),
        projectTitle: (document.querySelector('.project-rows')?.previousElementSibling?.textContent ?? '').trim()
      }
    })

  const all = await readAll()
  expect(all.bars, 'the chart keeps its own 30-day span whatever is selected (D10)').toBe(30)
  // A bucket at exactly zero must draw nothing: the minimum width that keeps a tiny non-zero segment
  // visible would otherwise render a sliver of usage that does not exist
  const zeroSegments = await win.evaluate(() => {
    const legend = Array.from(document.querySelectorAll('.comp-lg > span'))
    const zeroClasses = legend
      .filter((s) => /(^|\s)0(\.0+)?%/.test(s.textContent ?? ''))
      .map((s) => s.querySelector('i')?.className ?? '')
    return zeroClasses.filter((c) => c && document.querySelector(`.comp > i.${c}`))
  })
  expect(zeroSegments, 'a 0% bucket has a legend entry but no segment on the bar').toEqual([])
  expect(all.dimmed, 'nothing is dimmed under "all history"').toBe(0)
  expect(all.sides.length).toBe(4)
  expect(all.comp.length, 'three buckets in the legend').toBe(3)
  expect(all.models.length, 'the fixture must have model rows, or the comparison below is vacuous')
    .toBeGreaterThan(0)

  // "Today" rather than a wider window, and by position rather than by label: this fixture's usage
  // sits within the last three days, so `all` and a 7-day window hold the *same* rows — comparing them
  // would assert inequality between two identical values and could never fail. Position also keeps the
  // selector independent of the interface language.
  const daysWithBars = await win.locator('.chart .col .sp').evaluateAll(
    (els) => new Set(els.map((e) => e.parentElement?.getAttribute('data-day'))).size
  )
  expect(daysWithBars, 'the fixture must span more than one day, or "today ⊂ all" is vacuous')
    .toBeGreaterThan(1)

  await win.locator('.tot-c').nth(1).click()
  await expect(win.locator('.chart .col.out').first()).toBeVisible()
  const d7 = await readAll()
  expect(d7.selected, 'the clicked card is the selected one').not.toBe(all.selected)
  expect(d7.dimmed, 'today dims the other 29 of the 30 bars').toBe(29)
  expect(d7.sides, 'each side figure follows the window').not.toEqual(all.sides)
  expect(d7.comp, 'the composition follows the window').not.toEqual(all.comp)
  expect(d7.models, 'the model rows follow the window').not.toEqual(all.models)
  expect(d7.modelTitle, 'the by-model heading names the selected window').toContain(d7.selected)
  expect(d7.projects.length, 'the fixture must have a project row today').toBeGreaterThan(0)
  expect(d7.projects, 'the project rows follow the window').not.toEqual(all.projects)
  expect(d7.projectTitle, 'the by-project heading names the selected window').toContain(d7.selected)

  // And the selection survives leaving and returning to the tab (G11) — the side figures are rendered
  // outside the tab, so they must still be on the selected window when it is not visible
  await win.locator('.pane-head .tabs .tab', { hasText: 'Skills' }).click()
  const onOtherTab = await win.locator('.pane-head .stats .stat .v').allTextContents()
  expect(onOtherTab.map((s) => s.trim()), 'the side cards stay on the selected window').toEqual(d7.sides)
  await win.locator('.pane-head .tabs .tab', { hasText: 'Token' }).click()
  const back = await readAll()
  expect(back.selected).toBe(d7.selected)
  expect(back.dimmed).toBe(29)

  // The window and the chart's side filter are independent controls that compose (G12): narrowing to
  // one side changes what the bars count, while the window keeps deciding which of them are in scope.
  // Neither may reset the other — the failure worth guarding is one control quietly clearing the other.
  await win.locator(SIDE_SWITCH).nth(1).click()
  await expect(win.locator(`${SIDE_SWITCH}.on`)).toHaveCount(1)
  const composed = await readAll()
  expect(composed.dimmed, 'the window still scopes the chart under a single-side filter').toBe(29)
  expect(composed.selected, 'and the window itself is untouched by the side filter').toBe(d7.selected)
  expect(composed.sides, 'the figures above the chart stay across all sides — the filter is the chart’s')
    .toEqual(d7.sides)
  expect(composed.projects, 'and so do the project rows').toEqual(d7.projects)
  await win.locator(SIDE_SWITCH).nth(0).click()

  // A refresh must not drop the selection (G13). The automatic backstop fires on a timer the user did
  // not ask for, so losing the window on every scan is exactly the visible defect — and since the
  // manual control was removed it is also the only refresh path there is. A newly registered project
  // proves a scan actually landed; without that, "the selection survived" would pass on a page that
  // never refreshed at all.
  const late = join(home, 'late-proj')
  mkdirSync(late, { recursive: true })
  writeFileSync(
    join(home, '.claude.json'),
    JSON.stringify({ projects: { [join(home, 'demo-proj')]: {}, [late]: {} } })
  )
  await expect(win.locator('.pane-head .stats .stat').first()).toContainText('2 projects')
  await expect(win.locator('.tot-c.on .k')).toHaveText(d7.selected)
  const afterRefresh = await readAll()
  expect(afterRefresh.dimmed, 'and the chart is still scoped to it').toBe(29)

  await win.screenshot({ path: 'e2e-out/token-window-today.png' })
})

/**
 * The two usage lists side by side (token-stats::REQ-009). The usage comes from an archive file, so that twelve models
 * and twelve directories cost no session files; the case above reads the project rows off a real scan.
 */
test('usage by model and by project: ten rows each, and an opened list scrolls in the height it had (token-stats::REQ-009)', async () => {
  const home = mkdtempSync(join(tmpdir(), 'agentshed-e2e-by-project-'))
  const registered = ['Alpha', 'work/Service'].map((p) => join(home, p))
  for (const p of registered) mkdirSync(p, { recursive: true })
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ projects: Object.fromEntries(registered.map((p) => [p, {}])) }))
  // Today's only reply has no usage of its own (A9): its model gets no row, in a window without usage or in any other
  const at = (daysAgo: number): string => localDayOffset(daysAgo).toISOString()
  writeWithDirs(join(home, '.claude', 'projects', registered[0].replace(/[^a-zA-Z0-9]/g, '-'), 'a.jsonl'), [
    { type: 'user', timestamp: at(0), message: { role: 'user', content: 'A question' } },
    { type: 'assistant', timestamp: at(0), message: { model: 'claude-fable-5', usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }
  ].map((l) => JSON.stringify(l)).join('\n') + '\n')
  // From most to least: 12k, 11k, … 1k. The third has no known directory, the fourth shares the second's name
  const dirs = [...registered.map((p) => p.toLowerCase()), '', '/tmp/mirror/service', ...Array.from({ length: 8 }, (_, i) => `/tmp/probe-${i + 5}`)]
  const userData = makeUserData()
  writeFileSync(join(userData, 'usage-archive.json'), JSON.stringify({
    version: 1,
    rows: [
      ...dirs.map((d, i) => archiveRow(3, d, `gpt-${i + 1}`, (12 - i) * 1000)),
      // All history also holds a thirteenth directory, so the two windows differ while both fold
      archiveRow(60, '/tmp/long-ago', 'gpt-1', 500)
    ]
  }))
  const l = await launchWindow(home, { AGENTSHED_RESCAN_MS: '250' }, userData)
  const { app, win } = l
  const models = win.locator('.models')
  const projects = win.locator('.project-rows')
  const fold = win.locator('.usage-fold')
  const texts = (names: Locator): Promise<string[]> => names.evaluateAll((els) => els.map((e) => e.textContent ?? ''))
  /** Where the lists, their first rows' bars and figures, and their fold controls are */
  const places = (): Promise<number[][]> =>
    win.locator('.usage-lists').evaluate((g) => {
      const round = (e: Element): number[] => {
        const r = e.getBoundingClientRect()
        return [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 10) / 10)
      }
      return ['.models', '.project-rows'].flatMap((list) => [
        round(g.querySelector(list)!).slice(1, 2).concat(round(g.querySelector(list)!)[3]),
        round(g.querySelector(`${list} .tr`)!),
        round(g.querySelector(`${list} .num`)!),
        round(g.querySelector(`${list} + .usage-fold button`)!).slice(0, 2)
      ])
    })
  try {
    await expect(projects.locator('.m')).toHaveCount(10)
    await expect(models.locator('.m')).toHaveCount(10)
    // AC-01, AC-03, AC-04
    expect(await texts(projects.locator('.num'))).toEqual(['12k', '11k', '10k', '9k', '8k', '7k', '6k', '5k', '4k', '3k'])
    const homeName = home.split('/').at(-1)
    expect((await texts(projects.locator('.nm2'))).slice(0, 5))
      .toEqual(['Alpha', `Service · ${homeName}/work`, 'Unregistered directories', 'service · tmp/mirror', 'probe-5'])
    await expect(projects.locator('.nm2').nth(1)).toHaveAttribute('title', registered[1])
    await expect(projects.locator('.nm2').nth(2)).toHaveAttribute('title', /^Agentshed found no project for .* counted together$/)
    await expect(projects.locator('.nm2').nth(3)).toHaveAttribute('title', '/tmp/mirror/service\nNot in the project list')
    await expect(models.locator('.nm2').first()).toHaveAttribute('title', 'gpt-1')
    await expect(fold).toHaveText(['2 more', '3 more'])
    // A bar is measured against its own list: the second rows hold 11k each, of 12.5k for the models and 12k for the projects
    const share = (list: Locator): Promise<number> =>
      list.locator('.tr').nth(1).evaluate((e) => Math.round(e.firstElementChild!.getBoundingClientRect().width / e.getBoundingClientRect().width * 100))
    expect(await share(models)).toBe(88)
    expect(await share(projects)).toBe(92)
    await expect(projects.locator('.above').first(), 'the path above a shared name is in the secondary text colour').toHaveCSS('color', 'rgb(120, 119, 116)')

    for (const width of [1240, 800]) {
      await app.evaluate(({ BrowserWindow }, w) => { BrowserWindow.getAllWindows()[0].setContentSize(w, 800) }, width)
      await expect.poll(() => win.evaluate(() => window.innerWidth)).toBe(width)
      // In view first: a click scrolls the page to a control that is not, which would read as the lists moving
      await fold.nth(1).locator('button').scrollIntoViewIfNeeded()
      const closed = await places()
      const [modelList, , , , projectList] = closed
      expect(projectList, `the two lists stand side by side, level and of one height, at ${width}`).toEqual(modelList)

      // AC-06: the opened list holds every row in the height of ten, and moves nothing
      await fold.nth(1).locator('button').click()
      await expect(projects.locator('.m')).toHaveCount(13)
      await expect(fold).toHaveText(['2 more', 'Show less'])
      await expect(models.locator('.m'), 'the other list stays as it was').toHaveCount(10)
      expect(await places(), `nothing moved at ${width}`).toEqual(closed)
      const button = fold.nth(1).locator('button')
      await expect(button).toHaveAttribute('aria-expanded', 'true')

      // AC-08: the keyboard reaches the list from its control, and the rows below from the list
      await button.focus()
      await win.keyboard.press('Shift+Tab')
      await expect(projects).toBeFocused()
      await expect(projects).toHaveCSS('outline', 'rgb(138, 103, 171) solid 2px')
      await win.keyboard.press('End')
      await expect(projects.locator('.m').last()).toBeInViewport({ ratio: 1 })
      await expect(projects.locator('.m').last()).toContainText('long-ago')

      await button.click()
      await expect(projects.locator('.m')).toHaveCount(10)
      await expect(projects.locator('.m').first()).toBeInViewport({ ratio: 1 })
      expect(await places(), `and closing it moves nothing at ${width}`).toEqual(closed)
      await expect(button).toHaveAttribute('aria-expanded', 'false')
    }

    // AC-07: a trend choice and a new snapshot leave the open list where it was scrolled, also when the snapshot puts a
    // row in view above the others; another window takes it to the top, still open
    await fold.nth(1).locator('button').click()
    const scrolled = (): Promise<number> => projects.evaluate((e) => e.scrollTop)
    await projects.evaluate((e) => { e.scrollTop = 30 })
    await win.getByRole('group', { name: 'Trend days', exact: true }).getByRole('button', { name: '90', exact: true }).click()
    await expect(win.locator('.chart .col')).toHaveCount(90)
    expect(await scrolled()).toBe(30)
    const line = (type: string, payload: object): string => JSON.stringify({ timestamp: at(20), type, payload })
    writeWithDirs(join(home, '.codex', 'sessions', '2026', '01', '01', 'rollout-019fb0c0-2222-7af3-af7d-8505cedf1ec2.jsonl'), [
      line('session_meta', { cwd: '/tmp/probe-5' }),
      line('turn_context', { model: 'gpt-1', cwd: '/tmp/probe-5' }),
      line('event_msg', { type: 'user_message', message: 'A question' }),
      line('event_msg', { type: 'token_count', info: { last_token_usage: { input_tokens: 30_000, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 0, total_tokens: 30_000 } } })
    ].join('\n') + '\n')
    await expect(projects.locator('.nm2').first()).toHaveText('probe-5')
    expect(await scrolled()).toBe(30)
    await win.locator('.tot-c').nth(2).click()
    await expect(projects.locator('.m')).toHaveCount(12)
    expect(await scrolled()).toBe(0)
    await expect(fold).toHaveText(['2 more', 'Show less'])

    // The fourth card's window is the trend's, so a trend choice changes the list's rows and heading, not its scroll
    await win.locator('.tot-c').nth(3).click()
    await expect(projects.locator('.m')).toHaveCount(13)
    await projects.evaluate((e) => { e.scrollTop = 30 })
    await win.getByRole('group', { name: 'Trend days', exact: true }).getByRole('button', { name: '60', exact: true }).click()
    await expect(projects.locator('.m')).toHaveCount(12)
    expect(await scrolled()).toBe(30)

    // A window without usage says so in each list, with nothing to open; the list is open again in a window with more
    await win.locator('.tot-c').nth(1).click()
    await expect(models).toHaveText('No usage in the selected window')
    await expect(projects).toHaveText('No usage in the selected window')
    await expect(fold).toHaveText(['', ''])
    await win.locator('.tot-c').nth(0).click()
    await expect(projects.locator('.m')).toHaveCount(13)

    await win.locator('.pane-head .tabs .tab', { hasText: 'Skills' }).click()
    await win.locator('.pane-head .tabs .tab', { hasText: 'Token' }).click()
    await expect(fold).toHaveText(['2 more', '3 more'])
    expect(l.errors).toEqual([])
  } finally {
    await closeWindow(l, home)
  }
})

test('usage by model and by project: a window of ten rows has no control, usage without a model is told from no usage, names are plain text, and the project bars take the theme (token-stats::REQ-009)', async () => {
  const home = mkEmptyProjectHome()
  const markup = '<img src=x onerror=document.title=1>'
  const userData = makeUserData()
  writeFileSync(join(userData, 'usage-archive.json'), JSON.stringify({
    version: 1,
    rows: [
      // Today's usage names no model, and the one model of today has none
      archiveRow(0, `/tmp/${markup}`, '', 90_000),
      archiveRow(0, `/tmp/${markup}`, 'gpt-idle', 0),
      // The week holds ten directories and ten models
      archiveRow(3, `/tmp/${markup}`, markup, 90_000),
      ...Array.from({ length: 9 }, (_, i) => archiveRow(3, `/tmp/week-${i}`, `gpt-${i}`, 9_000 - i)),
      // And all history an eleventh of each
      archiveRow(60, '/tmp/long-ago', 'gpt-long-ago', 500)
    ]
  }))
  const l = await launchWindow(home, {}, userData)
  const { win } = l
  const models = win.locator('.models')
  const projects = win.locator('.project-rows')
  const fold = win.locator('.usage-fold')
  try {
    await expect(fold).toHaveText(['1 more', '1 more'])
    for (const name of [models, projects].map((list) => list.locator('.nm2').first())) {
      await expect(name).toHaveText(markup)
      await expect(name).toHaveAttribute('title', new RegExp(`^(/tmp/)?${markup}`))
    }
    await expect(win.locator('.usage-lists img')).toHaveCount(0)

    // AC-06: ten rows fill the list, so an opened one has nothing to close; it is open again in a window with more
    await fold.nth(1).locator('button').click()
    await expect(projects.locator('.m')).toHaveCount(11)
    await win.locator('.tot-c').nth(2).click()
    await expect(fold).toHaveText(['', ''])
    await expect(projects.locator('.m')).toHaveCount(10)
    await expect(models.locator('.m')).toHaveCount(10)
    await win.locator('.tot-c').nth(0).click()
    await expect(projects.locator('.m')).toHaveCount(11)
    await expect(fold).toHaveText(['1 more', 'Show less'])

    // AC-05: today has usage, which the by-model list must not deny
    await win.locator('.tot-c').nth(1).click()
    await expect(projects.locator('.num')).toHaveText(['90k'])
    await expect(models).toHaveText('No model data yet')

    // AC-09: 60% of the accent and 40% of the separator line, worked out by hand from the two colours of each theme
    const tints: Array<[theme: string, light: Rgb, dark: Rgb]> = [
      ['blue', [137, 158, 188], [90, 113, 138]],
      ['amber', [157, 139, 104], [138, 117, 80]],
      ['purple', [176, 155, 197], [113, 97, 139]]
    ]
    for (const [theme, ...wanted] of tints) {
      await win.locator('.ri.set').click()
      await win.locator(`[data-theme-option="${theme}"]`).click()
      await expect(win.locator('html')).toHaveAttribute('data-theme', theme)
      await win.locator('.rail .ri').nth(0).click()
      for (const [i, colorScheme] of (['light', 'dark'] as const).entries()) {
        await win.emulateMedia({ colorScheme })
        // A mixed colour is computed as color(srgb r g b), each part from 0 to 1
        const got = await projects.locator('.tr i').first().evaluate((e) =>
          (getComputedStyle(e).backgroundColor.match(/[\d.]+/g) ?? []).map((v) => Math.round(Number(v) * 255)) as [number, number, number])
        expect(got).toHaveLength(3)
        expect(near(got, wanted[i]), `${theme}, ${colorScheme}: ${rgb(got)}`).toBe(true)
      }
    }
    expect(l.errors).toEqual([])
  } finally {
    await closeWindow(l, home)
  }
})

test('leaving Projects resets Overview\'s window: a search hit arrives on the default, by the rail and by the menu, and so does the way back from the menu\'s Settings (token-stats G11)', async () => {
  const { home } = mkHome()
  const l = await launchWindow(home)
  const { app, win } = l
  const header = win.locator('.pane-head h1')
  const selectedTab = win.locator('.pane-head .tabs .tab.on')
  const selectedWindow = win.locator('.tot-c.on .k')
  const QUESTION = 'How do I notarize the app?'
  const chooseToday = async (): Promise<void> => {
    await win.locator('.rail .ri').nth(1).click()
    await win.locator('.side .row', { hasText: 'target-proj' }).click()
    await expect(header).toHaveText('target-proj')
    await expect(selectedTab).toHaveText('Overview')
    await win.locator('.tot-c', { hasText: 'Today' }).click()
    await expect(selectedWindow).toHaveText('Today')
  }
  const onIntoTheProject = async (): Promise<void> => {
    await exits(win).nth(1).click()
    await expect(header).toHaveText('target-proj')
    await expect(selectedTab).toHaveText('Sessions')
    await win.locator('.pane-head .tabs .tab', { hasText: 'Overview' }).click()
    await expect(selectedTab).toHaveText('Overview')
  }
  try {
    // The rail's Search item leaves Projects
    await chooseToday()
    await openHit(win, 'notarize', QUESTION)
    await onIntoTheProject()
    await expect(selectedWindow).toHaveText('Total · all history')

    // The menu's "Search Sessions…" leaves Projects without the rail
    await chooseToday()
    await clickSearchSessions(app)
    await box(win).fill('notarize')
    await body(win).locator('.hit', { hasText: QUESTION }).first().click()
    await expect(win.locator('.qlist .q.located .txt')).toHaveText(QUESTION, { timeout: 15000 })
    await onIntoTheProject()
    await expect(selectedWindow).toHaveText('Total · all history')

    // So does the menu's Settings
    await chooseToday()
    await app.evaluate(({ Menu }) => {
      const walk = (items: Electron.MenuItem[]): Electron.MenuItem | null => {
        for (const i of items) {
          if (i.accelerator === 'CmdOrCtrl+,') return i
          const found = i.submenu ? walk(i.submenu.items) : null
          if (found) return found
        }
        return null
      }
      const item = walk(Menu.getApplicationMenu()?.items ?? [])
      if (!item) throw new Error('no Settings item in the application menu')
      ;(item.click as () => void)()
    })
    await expect(win.locator('.settings-sec-t').first()).toBeVisible()
    await win.locator('.rail .ri').nth(1).click()
    await expect(header).toHaveText('target-proj')
    await expect(selectedTab).toHaveText('Overview')
    await expect(selectedWindow).toHaveText('Total · all history')
    expect(l.errors).toEqual([])
  } finally {
    await closeWindow(l, home)
  }
})

// Selectable-span coverage uses the existing fixture-home seam and both public page entries.
// The fixture assistant/usage shape is shared with mkUsageHome's source-derived records.
for (const mount of TREND_MOUNTS) {
  test(`selectable trend span [${mount.name}]: history, independent filters, tabs and refresh`, async () => {
    const home = mkUsageHome()
    const proj = join(home, 'demo-proj')
    const cdir = join(home, '.claude', 'projects', proj.replace(/[^a-zA-Z0-9]/g, '-'))
    const history = join(cdir, 'long-history.jsonl')
    const emptyProject = join(home, 'empty-project')
    mkdirSync(emptyProject, { recursive: true })
    writeFileSync(join(home, '.claude.json'), JSON.stringify({ projects: { [proj]: {}, [emptyProject]: {} } }))
    const record = (ago: number, input: number) => JSON.stringify({
      type: 'assistant', timestamp: localDayOffset(ago).toISOString(),
      message: { model: 'claude-fable-5', usage: {
        input_tokens: input, output_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0
      } }
    })
    writeFileSync(history, Array.from({ length: 91 }, (_, ago) => record(ago, 100 + ago)).join('\n') + '\n')
    const l = await launch(undefined, home, { AGENTSHED_RESCAN_MS: '1200' })
    try {
      const win = await l.app.firstWindow()
      await mount.goto(win)
      const selector = win.getByRole('group', { name: 'Trend days', exact: true })
      await expect(selector.locator('[aria-pressed="true"]')).toHaveText('30')
      const dayKey = (ago: number) => {
        const d = localDayOffset(ago)
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      }
      const oldBar = win.locator(`.chart .col[data-day="${dayKey(75)}"]`)
      await expect(oldBar).toHaveCount(0)
      const cards = await win.locator('.tot-c').allTextContents()
      for (const span of ['60', '90', '30', '90']) {
        await selector.getByRole('button', { name: span, exact: true }).click()
        await expect(win.locator('.chart .col')).toHaveCount(Number(span))
        await expect(win.locator('.chart .col').last()).toHaveAttribute('data-day', dayKey(0))
        expect((await win.locator('.tot-c').allTextContents()).slice(0, 3)).toEqual(cards.slice(0, 3))
        await expect(win.locator('.tot-c').nth(3).locator('.k')).toHaveText(`Last ${span} days`)
      }
      await expect(oldBar).toHaveAttribute('data-tip', /185/)
      await expect(win.locator('.chart .col').first()).toHaveAttribute('data-day', dayKey(89))
      await win.locator('.seg button', { hasText: 'Codex' }).click()
      await expect(selector.locator('[aria-pressed="true"]')).toHaveText('90')
      await expect(oldBar.locator('.sp')).toHaveCount(0)
      await win.locator('.tot-c').nth(2).click()
      await expect(win.locator('.chart .col.out')).toHaveCount(83)
      await selector.getByRole('button', { name: '60', exact: true }).click()
      await expect(win.locator('.chart .col.out')).toHaveCount(53)
      await expect(win.locator(`${SIDE_SWITCH}.on`)).toHaveText('Codex')
      await win.locator('.pane-head .tabs .tab', { hasText: 'Skills' }).click()
      await win.locator('.pane-head .tabs .tab', { hasText: mount.name.startsWith('Agents') ? 'Token' : 'Overview' }).click()
      await expect(selector.locator('[aria-pressed="true"]')).toHaveText('60')
      await selector.getByRole('button', { name: '90', exact: true }).click()
      await win.locator('.seg button', { hasText: 'Total' }).click()
      await win.locator('.tot-c').first().click()
      await expect(win.locator('.chart .col.out')).toHaveCount(0)
      appendFileSync(history, record(75, 100) + '\n')
      await expect(oldBar).toHaveAttribute('data-tip', /total 295\n/, { timeout: 15000 })
      await expect(selector.locator('[aria-pressed="true"]')).toHaveText('90')
      if (mount.name.startsWith('project')) {
        await win.locator('.side .row', { hasText: 'empty-project' }).click()
        await expect(selector.locator('[aria-pressed="true"]')).toHaveText('90')
        await expect(win.locator('.chart .col')).toHaveCount(90)
        await expect(win.locator('.chart .sp')).toHaveCount(0)
        await win.locator('.side .row', { hasText: 'demo-proj' }).click()
        await expect(selector.locator('[aria-pressed="true"]')).toHaveText('90')
        await expect(oldBar).toHaveAttribute('data-tip', /total 295\n/)
      }
      // Real geometry, nonempty dense data, at the application's minimum width.
      await l.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(800, 700))
      await expect.poll(() => win.evaluate(() => window.innerWidth)).toBe(800)
      const readGeometry = () => win.evaluate(() => {
        const axis = document.querySelector('.xaxis')!.getBoundingClientRect()
        const labels = [...document.querySelectorAll('.xaxis span')].map(e => e.getBoundingClientRect())
        const bars = [...document.querySelectorAll('.chart .col')].map(e => e.getBoundingClientRect())
        const control = document.querySelector('.trend-span-options')!.getBoundingClientRect()
        return { labels: labels.length, overlap: labels.slice(1).some((r,i) => r.left < labels[i].right),
          outside: labels.some(r => r.left < axis.left || r.right > axis.right),
          overflow: labels.map(r => ({ left: axis.left - r.left, right: r.right - axis.right })),
          minBar: Math.min(...bars.map(r=>r.width)), controlVisible: control.left >= 0 && control.right <= window.innerWidth }
      })
      // ResizeObserver runs after the viewport resize; poll the labels themselves, not innerWidth.
      await expect.poll(readGeometry).toMatchObject({ outside: false, overlap: false, controlVisible: true })
      const geometry = await readGeometry()
      expect(geometry.labels).toBeGreaterThan(1)
      expect(geometry.overlap).toBe(false)
      expect(geometry.outside, JSON.stringify(geometry)).toBe(false)
      expect(geometry.minBar).toBeGreaterThan(0)
      expect(geometry.controlVisible).toBe(true)
      expect(l.errors).toEqual([])
    } finally {
      await close(l)
    }
  })
}

test('selectable trend span: localized controls fit both pages in light and dark at minimum width', async ({}, testInfo) => {
  test.setTimeout(180_000)
  const l = await launchAppearance(mkUsageHome())
  try {
    const win = await l.app.firstWindow()
    await win.waitForSelector('.rail')
    await l.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(800, 700))
    await expect.poll(() => win.evaluate(() => window.innerWidth)).toBe(800)
    const names = [['zh', '趋势天数'], ['en', 'Trend days']]
    for (const [lang, name] of names) {
      for (const mode of ['light', 'dark']) {
        for (const theme of ['purple', 'blue', 'amber']) {
        await win.locator('.ri.set').click()
        await win.locator(`[data-theme-option="${theme}"]`).click()
        await win.getByTestId('language-trigger').click()
        await win.getByTestId('language-pop').locator(`[data-lang="${lang}"]`).click()
        await win.locator(`[data-mode-option="${mode}"]`).click()
        await expect.poll(() => effectiveDark(win)).toBe(mode === 'dark')
        for (const page of [0, 1]) {
          await win.locator('.rail .ri').nth(page).click()
          if (page === 1) await win.locator('.side .row', { hasText: 'demo-proj' }).click()
          await win.locator('.pane-head .tabs .tab').first().click()
          const selector = win.getByRole('group', { name, exact: true })
          const readHeading = () => win.locator('.trend-heading').evaluate((heading) => {
            const box = heading.getBoundingClientRect()
            const children = [...heading.children].map(e => e.getBoundingClientRect())
            const control = heading.querySelector('.trend-span-choice[aria-pressed="true"]')!
            const style = getComputedStyle(control)
            // A line begins where a control starts below everything before it
            let lines = 0, bottom = -Infinity
            for (const r of [...children].sort((a, b) => a.top - b.top)) {
              if (r.top >= bottom) lines++
              bottom = Math.max(bottom, r.bottom)
            }
            return {
              lines,
              clipped: children.some(r => r.left < box.left || r.right > box.right || r.bottom > box.bottom),
              overlap: children.some((a, i) => children.slice(i + 1).some(b =>
                a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)),
              background: style.backgroundColor, color: style.color
            }
          })
          // Months, weeks, then days, which the rest of the case reads
          for (const unit of [2, 1, 0]) {
            await win.locator('.trend-units button').nth(unit).click()
            const geometry = await readHeading()
            expect(geometry.clipped, `${lang}/${mode}/${page}/${unit}`).toBe(false)
            expect(geometry.overlap, `${lang}/${mode}/${page}/${unit}`).toBe(false)
            expect(geometry.lines, `${lang}/${mode}/${page}/${unit}`).toBeLessThanOrEqual(2)
            expect(geometry.color).not.toBe(geometry.background)
          }
          await selector.getByRole('button', { name: '90', exact: true }).click()
          await expect(win.locator('.chart .col')).toHaveCount(90)
          const selected = selector.getByRole('button', { name: '90', exact: true })
          const style = await selected.evaluate(el => {
            const reference = document.createElement('span')
            reference.style.color = 'var(--accent)'
            document.body.append(reference)
            const accent = getComputedStyle(reference).color
            reference.remove()
            return ({
            weight: getComputedStyle(el).fontWeight,
            color: getComputedStyle(el).color,
            accent,
            rects: [...el.parentElement!.querySelectorAll('button')].map(b => ({ left: b.getBoundingClientRect().left, right: b.getBoundingClientRect().right }))
          })})
          expect(style.weight).toBe('700')
          expect(style.rects[0].right).toBeLessThan(style.rects[1].left)
          expect(style.rects[1].right).toBeLessThan(style.rects[2].left)
          await expect(selected).toHaveCSS('color', style.accent)
          await expect(win.locator('.tot-c').nth(3).locator('.k')).not.toContainText('30')
          if (theme === 'purple') {
            await expect(win.locator('.toast')).toHaveCount(0)
            await win.screenshot({ path: testInfo.outputPath(`trend-${lang}-${mode}-${page}.png`) })
          }
        }
      }
    }
    }
    expect(l.errors).toEqual([])
  } finally {
    await close(l)
  }
})

// The selectable trend span.
// Real isolated profiles, real IPC and filesystem failures; no owned-module mocks.
// Real assistant/message/usage keys were inspected in a local Claude JSONL sample; values and dates
// below are synthetic. Delayed initial preference reads are tested at the public backfill seam.
// This suite does not force IPC acknowledgement reordering: replies are ignored by the span owner.
// If that changes, add an external transport-delay seam and exercise reversed replies here.

function day(ago: number): string {
  const date = new Date()
  date.setDate(date.getDate() - ago)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function spanFixture(): { home: string; userData: string; project: string } {
  const home = mkdtempSync(join(tmpdir(), 'agentshed-span-home-'))
  const userData = mkdtempSync(join(tmpdir(), 'agentshed-span-data-'))
  const project = join(home, 'alpha'), other = join(home, 'beta')
  mkdirSync(project); mkdirSync(other)
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ projects: { [project]: {}, [other]: {} } }))
  const add = (proj: string, records: [number, number, string][]) => {
    const dir = join(home, '.claude', 'projects', proj.replace(/[^a-zA-Z0-9]/g, '-'))
    mkdirSync(dir, { recursive: true })
    const source = join(dir, 'usage.jsonl')
    writeFileSync(source, records.map(([ago, input, model]) => JSON.stringify({
      type: 'assistant', timestamp: `${day(ago)}T12:00:00`,
      message: { model, usage: { input_tokens: input, output_tokens: 1, cache_read_input_tokens: 2, cache_creation_input_tokens: 3 } }
    })).join('\n') + '\n')
  }
  // Literal sums: alpha 16/42/78; beta 46/102/168; global 62/144/246.
  add(project, [[0, 10, 'claude-recent'], [45, 20, 'claude-middle'], [75, 30, 'claude-oldest']])
  add(other, [[2, 40, 'claude-recent'], [35, 50, 'claude-middle'], [65, 60, 'claude-oldest']])
  return { home, userData, project }
}

function readPrefs(userData: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(userData, 'prefs.json'), 'utf8')) as Record<string, unknown>
}
async function launchSpan(f: ReturnType<typeof spanFixture>, env: Record<string, string> = {}): Promise<ElectronApplication> {
  return (await startApp({ userData: f.userData, home: f.home, errors: mainErrors.errors, env })).app
}
const choice = (win: Page, span: number | 'all') => win.locator('.trend-span-options').getByRole('button', { name: String(span), exact: true })
async function checkSpan(win: Page, span: number, total: string): Promise<void> {
  await expect(choice(win, span)).toHaveAttribute('aria-pressed', 'true')
  await expect(win.locator('.chart .col')).toHaveCount(span)
  await expect(win.locator('.tot-c').nth(3).locator('.k')).toHaveText(`Last ${span} days`)
  await expect(win.locator('.tot-c').nth(3).locator('.v')).toHaveText(total)
}
function cleanup(f: ReturnType<typeof spanFixture>): void {
  rmSync(f.home, { recursive: true, force: true })
  rmSync(f.userData, { recursive: true, force: true })
}

/** Every toast from now on, whatever its lifetime, as "kind: text"; each call states the ones that appear next, and no more */
async function recordToasts(win: Page): Promise<(next: string[]) => Promise<void>> {
  await win.waitForSelector('.toasts', { state: 'attached' })
  await win.evaluate(() => {
    const seen: string[] = []
    ;(window as unknown as { __toasts: string[] }).__toasts = seen
    new MutationObserver((records) => {
      for (const r of records) {
        for (const n of r.addedNodes) {
          if (n instanceof HTMLElement && n.classList.contains('toast')) seen.push(`${n.classList.contains('err') ? 'err' : 'ok'}: ${n.textContent ?? ''}`)
        }
      }
    }).observe(document.querySelector('.toasts') as Element, { childList: true })
  })
  let read = 0
  return async (next) => {
    await expect.poll(() => win.evaluate(() => [...(window as unknown as { __toasts: string[] }).__toasts]).then((all) => all.slice(read))).toEqual(next)
    read += next.length
  }
}
/** The application menu as built: each top-level menu's label and its first item's (what macOS draws is accepted by hand, i18n spec) */
function menuHeads(app: ElectronApplication): Promise<string[][]> {
  return app.evaluate(({ Menu }) => (Menu.getApplicationMenu()?.items ?? []).map((i) => [i.label, i.submenu?.items[0]?.label ?? '']))
}
const MENU_EN = [['Agentshed', 'About Agentshed'], ['Edit', 'Undo'], ['View', 'Reload'], ['Window', 'Minimize']]
const MENU_ZH = [['Agentshed', '关于 Agentshed'], ['编辑', '撤销'], ['显示', '重新载入'], ['窗口', '最小化']]
/** Reaching a control lower on the settings page scrolled it, and a scroll closes the language list (the i18n table): the list is opened again until the click lands */
async function chooseLanguage(win: Page, id: string): Promise<void> {
  await expect(async () => {
    if (!(await win.getByTestId('language-pop').isVisible())) await win.getByTestId('language-trigger').click()
    await win.locator(`.lang-opt[data-lang="${id}"]`).click({ timeout: 1000 })
  }).toPass()
}
const failedEn = (name: string): string => `err: Couldn’t save ${name}. It stays in effect until the app restarts, then goes back.`
const failedZh = (name: string): string => `err: 保存${name}失败。当前选择在重启前有效，重启后恢复。`

// The backfill rule itself is unit-tested; this pins the wiring around it — the app must hand the
// backfill the choices made since mount, not the values it mounted with (#61).
test('a theme chosen while the initial preference read is in flight survives that read landing', async () => {
  const f = spanFixture()
  writeFileSync(join(f.userData, 'prefs.json'), JSON.stringify({ theme: 'blue', language: 'en', mode: 'dark', trendSpan: 30 }))
  const app = await launchSpan(f, { AGENTSHED_PREFS_DELAY_MS: '5000' })
  try {
    const win = await app.firstWindow()
    await win.getByTitle('Settings').click()
    // Before the read lands the language preference is still the default, follow-system
    await expect(win.getByTestId('language-trigger')).toContainText('Follow')
    await win.locator('[data-theme-option="amber"]').click()
    await expect.poll(() => win.locator('html').getAttribute('data-theme')).toBe('amber')
    // The read lands: the untouched language takes its value, the touched theme keeps the user's choice
    await expect(win.getByTestId('language-trigger')).not.toContainText('Follow', { timeout: 10000 })
    await expect(win.locator('html')).toHaveAttribute('data-theme', 'amber')
    await expect(win.locator('[data-theme-option="amber"]')).toHaveAttribute('aria-checked', 'true')
  } finally { await closeApp(app); cleanup(f) }
})

test('global span defaults an older or invalid preference without resetting valid appearance and language', async () => {
  for (const trendSpan of [undefined, 45, '60']) {
    const f = spanFixture()
    writeFileSync(join(f.userData, 'prefs.json'), JSON.stringify({ theme: 'blue', language: 'en', mode: 'dark', trendSpan }))
    const app = await launchSpan(f, { AGENTSHED_SYSTEM_LANGUAGES: 'fr-FR' })
    try {
      const win = await app.firstWindow()
      // Let Electron's saved appearance drive media queries instead of Playwright's light default.
      await win.emulateMedia({ colorScheme: null })
      await checkSpan(win, 30, '62')
      await expect(win.locator('html')).toHaveAttribute('data-theme', 'blue')
      await expect.poll(() => win.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(true)
      await win.locator('.rail .ri').nth(1).click()
      await win.locator('.side .row', { hasText: 'alpha' }).click()
      await checkSpan(win, 30, '16')
      await choice(win, 60).click()
      // The file never held the update switch or the read of Codex usage from OpenAI: each is written back on, the
      // specified fallback, beside the rest
      await expect.poll(() => readPrefs(f.userData)).toEqual({
        theme: 'blue', language: 'en', mode: 'dark', trendUnit: 'day', trendSpan: 60, trendWeeks: 13, trendMonths: 12,
        autoCheckUpdates: true, codexUsageOnline: true, claudeUsageRefresh: true
      })
    } finally { await closeApp(app); cleanup(f) }
  }
})

test('global span links exact totals and active breakdowns on both entries, and survives full restarts', async () => {
  const f = spanFixture()
  let app: ElectronApplication | undefined
  try {
    app = await launchSpan(f)
    let win = await app.firstWindow()
    await checkSpan(win, 30, '62')
    const unchanged = await win.locator('.tot-c .v').allTextContents()
    for (const [span, total, uncached, output, cached] of [[60, '144', '132', '4', '8'], [90, '246', '228', '6', '12'], [30, '62', '56', '2', '4']] as const) {
      await choice(win, span).click()
      await checkSpan(win, span, total)
      expect((await win.locator('.tot-c .v').allTextContents()).slice(0, 3)).toEqual(unchanged.slice(0, 3))
      await expect(win.locator('.tot-c').first()).toHaveAttribute('aria-pressed', 'true')
      await win.locator('.tot-c').nth(3).click()
      await expect(win.locator('.stats .stat').first().locator('.v')).toHaveText(total)
      await expect(win.locator('.comp-lg span').nth(0)).toHaveAttribute('title', `${cached} · input served from cache, never recomputed`)
      await expect(win.locator('.comp-lg span').nth(1)).toHaveAttribute('title', `${uncached} · cache writes included: everything the model read afresh this turn`)
      await expect(win.locator('.comp-lg span').nth(2)).toHaveAttribute('title', `${output} · tokens the model generated`)
      await expect(win.locator('.pane-body .grp-t').last()).toContainText(`Last ${span} days`)
      await expect(win.locator('.models .m')).toHaveCount(span / 30)
      await expect(win.locator('.chart .col.out')).toHaveCount(0)
      await win.locator('.tot-c').first().click()
    }
    // Keep the fourth card active across span changes; activation is identity, not a fixed 30-day range.
    await win.locator('.tot-c').nth(3).click()
    await choice(win, 60).click()
    await expect(win.locator('.tot-c').nth(3)).toHaveAttribute('aria-pressed', 'true')
    await expect(win.locator('.stats .stat').first().locator('.v')).toHaveText('144')
    await win.locator('.rail .ri').nth(1).click()
    await win.locator('.side .row', { hasText: 'alpha' }).click()
    await checkSpan(win, 60, '42')
    await win.locator('.tot-c').nth(3).click()
    await choice(win, 90).click()
    await checkSpan(win, 90, '78')
    await expect(win.locator('.tot-sides b').first()).toHaveText('78')
    await expect(win.locator('.models .num')).toHaveText(['36', '26', '16'])
    await win.locator('.side .row', { hasText: 'beta' }).click()
    await checkSpan(win, 90, '168')
    await win.locator('.rail .ri').first().click()
    await checkSpan(win, 90, '246')
    // Consecutive user events, followed by a real quit; the acknowledged final value is the persisted one.
    for (const span of [30, 90, 30, 60]) await choice(win, span).click()
    await expect.poll(() => readPrefs(f.userData).trendSpan).toBe(60)
    await closeApp(app)
    app = await launchSpan(f, { AGENTSHED_SCAN_DELAY_MS: '3000' })
    win = await app.firstWindow()
    await checkSpan(win, 60, '144')
    await expect(win.locator('.pane-head h1')).toHaveText('Agents')
    await expect(win.locator('.tot-c').first()).toHaveAttribute('aria-pressed', 'true')
    await expect(win.locator('.startup-display-hint')).toHaveAttribute('data-state', 'scanning')
    const before = await win.locator('.chart').boundingBox()
    await expect(win.locator('.startup-display-hint')).toHaveAttribute('data-state', 'ready', { timeout: 8000 })
    expect((await win.locator('.chart').boundingBox())?.y).toBe(before?.y)
    await choice(win, 90).click()
    await expect.poll(() => readPrefs(f.userData).trendSpan).toBe(90)
    await closeApp(app)
    app = await launchSpan(f, { AGENTSHED_SCAN_DELAY_MS: '3000' })
    win = await app.firstWindow()
    await checkSpan(win, 90, '246')
    await win.locator('.rail .ri').nth(1).click()
    await win.locator('.side .row', { hasText: 'alpha' }).click()
    await checkSpan(win, 90, '78')
  } finally {
    if (app) await closeApp(app).catch(() => {})
    cleanup(f)
  }
})

for (const [span, cache] of [[30, undefined], [60, 'broken'], [90, '{"version":-1,"data":{}}']] as const) {
  test(`global span ${span}: saved preference survives an unusable display cache and skeleton fill`, async () => {
    const f = spanFixture()
    writeFileSync(join(f.userData, 'prefs.json'), JSON.stringify({ theme: 'blue', language: 'en', mode: 'dark', trendSpan: span }))
    if (cache) writeFileSync(join(f.userData, 'display-cache.json'), cache)
    const app = await launchSpan(f, { AGENTSHED_SCAN_DELAY_MS: '3000' })
    try {
      const win = await app.firstWindow()
      const buttons = win.locator('.trend-span-choice')
      await expect(buttons).toHaveCount(4)
      for (const button of await buttons.all()) await expect(button).toBeDisabled()
      await expect(win.locator('.trend-span-choice[aria-pressed="true"]')).toHaveText(String(span))
      await expect(win.locator('.tot-c').nth(3).locator('.k')).toHaveText(`Last ${span} days`)
      const before = await win.locator('.trend-span-options').boundingBox()
      await expect(win.locator('.sk-page')).toHaveCount(0, { timeout: 8000 })
      await checkSpan(win, span, span === 30 ? '62' : span === 60 ? '144' : '246')
      expect((await win.locator('.trend-span-options').boundingBox())?.y).toBe(before?.y)
      await expect(win.locator('html')).toHaveAttribute('data-theme', 'blue')
    } finally { await closeApp(app); cleanup(f) }
  })
}

// Weeks and months. Which days a bar holds and what its texts say are the unit tests of src/shared/trend.ts and
// trend-labels.ts; these are the wiring of the choice and what only a drawn chart shows. Known gap: a week or a
// month turning while the app is open. e2e/lifecycle.spec.ts turns the display day with days shown, and the bars of
// every unit are built from that same day.

const unit = (win: Page, name: 'Day' | 'Week' | 'Month') =>
  win.getByRole('group', { name: 'Trend grouping', exact: true }).getByRole('button', { name, exact: true })
/** Local noon, `weeks` back from this week's Monday and then `days` on */
const inWeek = (weeks: number, days = 0): Date => {
  const sinceMonday = (localDayOffset(0).getDay() + 6) % 7
  return localDayOffset(sinceMonday + weeks * 7 - days)
}
/** Local noon of a date of the month `months` back; date 0 is the last day of the month before it */
const inMonth = (months: number, date: number): Date => {
  const now = localDayOffset(0)
  return new Date(now.getFullYear(), now.getMonth() - months, date, 12)
}
const mondayOf = (d: Date): string => dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7), 12))

/** Two projects whose amounts are powers of two, so that a total names the records it holds */
function periodFixture(): { f: ReturnType<typeof spanFixture>; first: { alpha: Date; beta: Date } } {
  const home = mkdtempSync(join(tmpdir(), 'agentshed-period-home-'))
  const userData = mkdtempSync(join(tmpdir(), 'agentshed-period-data-'))
  const project = join(home, 'alpha'), other = join(home, 'beta')
  mkdirSync(project); mkdirSync(other)
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ projects: { [project]: {}, [other]: {} } }))
  const add = (proj: string, records: [Date, number][]) => {
    const dir = join(home, '.claude', 'projects', proj.replace(/[^a-zA-Z0-9]/g, '-'))
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'usage.jsonl'), records.map(([at, input]) => JSON.stringify({
      type: 'assistant', timestamp: at.toISOString(),
      message: { model: 'claude-fable-5', usage: { input_tokens: input, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }
    })).join('\n') + '\n')
  }
  const alpha = inMonth(11, 0), beta = inMonth(36, 15)
  add(project, [
    [localDayOffset(0), 1],
    // The first day of 13 weeks and the day before it
    [inWeek(12), 2], [inWeek(13, 6), 4],
    // The first day of 12 months and the day before it
    [inMonth(11, 1), 8], [alpha, 16]
  ])
  add(other, [[beta, 32]])
  return { f: { home, userData, project }, first: { alpha, beta } }
}

/** What the heading says in a unit: its counts, under their own name, and the words around them */
async function checkHeading(win: Page, counts: string, offered: string, words: string): Promise<void> {
  await expect(win.getByRole('group', { name: counts, exact: true })).toHaveText(offered)
  await expect(win.locator('.trend-heading')).toContainText(words)
}

async function checkPeriod(win: Page, label: string, total: string, firstBar: string): Promise<void> {
  const card = win.locator('.tot-c').nth(3)
  await expect(card.locator('.k')).toHaveText(label)
  await expect(card.locator('.v')).toHaveText(total)
  await expect(win.locator('.chart .col').first()).toHaveAttribute('data-day', firstBar)
}

test('token-stats::REQ-008: weeks and months link the chart, the fourth card and its breakdown on both entries, and each unit keeps its count across a restart', async () => {
  const { f, first } = periodFixture()
  let app: ElectronApplication | undefined
  try {
    app = await launchSpan(f)
    let win = await app.firstWindow()
    const bars = win.locator('.chart .col')
    const pressed = win.locator('.trend-span-choice[aria-pressed="true"]')
    await expect(win.locator('.tot-c .v')).toHaveText(['63', '1', '1', '1'])
    await checkHeading(win, 'Trend days', '30/60/90/180', 'days’ trend(local time zone)')
    await expect(win.locator('.lg-note')).toHaveText('Bar height = daily total; segments = share per provider')

    await unit(win, 'Week').click()
    await expect(unit(win, 'Week')).toBeFocused()
    await expect(unit(win, 'Week')).toHaveAttribute('aria-pressed', 'true')
    await checkPeriod(win, 'Last 13 weeks', '3', dateKey(inWeek(12)))
    await checkHeading(win, 'Trend weeks', '13/26/52/all', 'weeks’ trend(Monday to Sunday)')
    await expect(bars).toHaveCount(13)
    await choice(win, 26).click()
    await checkPeriod(win, 'Last 26 weeks', '7', dateKey(inWeek(25)))
    // The fourth card stays the selected one while what it spans changes
    await win.locator('.tot-c').nth(3).click()
    await choice(win, 'all').click()
    await checkPeriod(win, 'All weeks', '63', mondayOf(first.beta))
    await expect(win.locator('.tot-c').nth(3)).toHaveAttribute('aria-pressed', 'true')
    await expect(win.locator('.stats .stat').first().locator('.v')).toHaveText('63')
    await expect(win.locator('.models .num')).toHaveText(['63'])
    await expect(win.locator('.pane-body .grp-t').last()).toContainText('All weeks')
    await expect(win.locator('.chart .col.out')).toHaveCount(0)

    // The last 7 days reach into last week except on a Sunday: a bar with a day in the window is not dimmed
    await win.locator('.tot-c').nth(2).click()
    await expect(win.locator('.chart .col:not(.out)')).toHaveCount(localDayOffset(0).getDay() === 0 ? 1 : 2)
    await expect(win.locator('.lg-note')).toHaveText(
      'Bar height = weekly total; segments = share per provider; dimmed = weeks wholly outside the selected window')

    await unit(win, 'Month').click()
    await checkPeriod(win, 'Last 12 months', '15', dateKey(inMonth(11, 1)))
    await checkHeading(win, 'Trend months', '12/24/48/all', 'months’ trend(calendar months)')
    await expect(win.locator('.lg-note')).toHaveText(
      'Bar height = monthly total; segments = share per provider; dimmed = months wholly outside the selected window')
    await expect(bars).toHaveCount(12)
    await choice(win, 24).click()
    await checkPeriod(win, 'Last 24 months', '31', dateKey(inMonth(23, 1)))
    await expect(win.locator('.tot-c .v')).toHaveText(['63', '1', '1', '31'])

    // The project's page draws the same choice over its own rows, and `all` starts where its own use does
    await win.locator('.rail .ri').nth(1).click()
    await win.locator('.side .row', { hasText: 'alpha' }).click()
    await checkPeriod(win, 'Last 24 months', '31', dateKey(inMonth(23, 1)))
    await unit(win, 'Week').click()
    await expect(pressed).toHaveText('all')
    await checkPeriod(win, 'All weeks', '31', mondayOf(first.alpha))
    const count = await bars.count()
    await win.locator(SIDE_SWITCH, { hasText: 'Codex' }).click()
    await expect(win.locator('.chart .sp')).toHaveCount(0)
    await expect(bars).toHaveCount(count)
    await unit(win, 'Month').click()

    await expect.poll(() => readPrefs(f.userData)).toMatchObject({ trendUnit: 'month', trendSpan: 30, trendWeeks: 'all', trendMonths: 24 })
    await closeApp(app)
    app = await launchSpan(f, { AGENTSHED_SCAN_DELAY_MS: '3000' })
    win = await app.firstWindow()
    await expect(win.locator('.startup-display-hint')).toHaveAttribute('data-state', 'scanning')
    await checkPeriod(win, 'Last 24 months', '31', dateKey(inMonth(23, 1)))
    await expect(win.locator('.trend-span-choice[aria-pressed="true"]')).toHaveText('24')
    await unit(win, 'Week').click()
    await expect(win.locator('.trend-span-choice[aria-pressed="true"]')).toHaveText('all')
    await checkPeriod(win, 'All weeks', '63', mondayOf(first.beta))
  } finally {
    if (app) await closeApp(app).catch(() => {})
    cleanup(f)
  }
})

test('token-stats::REQ-002/AC-13: before the first snapshot the saved unit shows with every control disabled, and `all` draws its smallest count', async () => {
  const { f, first } = periodFixture()
  writeFileSync(join(f.userData, 'prefs.json'), JSON.stringify({ theme: 'blue', language: 'en', mode: 'dark', trendUnit: 'week', trendWeeks: 'all' }))
  const app = await launchSpan(f, { AGENTSHED_SCAN_DELAY_MS: '3000' })
  try {
    const win = await app.firstWindow()
    await expect(win.locator('.sk-page .chart .sk-ph-bar')).toHaveCount(13)
    await expect(win.locator('.trend-units button:disabled')).toHaveCount(3)
    await expect(win.locator('.trend-span-choice:disabled')).toHaveCount(4)
    await expect(unit(win, 'Week')).toHaveAttribute('aria-pressed', 'true')
    await expect(win.locator('.tot-c').nth(3).locator('.k')).toHaveText('All weeks')
    const before = await win.locator('.chart').boundingBox()
    await expect(win.locator('.sk-page')).toHaveCount(0, { timeout: 8000 })
    await checkPeriod(win, 'All weeks', '63', mondayOf(first.beta))
    expect((await win.locator('.chart').boundingBox())?.y).toBe(before?.y)
  } finally { await closeApp(app); cleanup(f) }
})

test('token-stats::REQ-008/AC-03: a week holding an archived-only day and a live one hatches the archived part alone, below the rest', async () => {
  const home = mkEmptyProjectHome()
  const dir = join(home, '.claude', 'projects', '-half-archived')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'a.jsonl'), JSON.stringify({
    type: 'assistant', timestamp: inWeek(1, 1).toISOString(),
    message: { model: 'claude-fable-5', usage: { input_tokens: 1000, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }
  }) + '\n')
  const userData = makeUserData()
  writeFileSync(join(userData, 'usage-archive.json'), JSON.stringify({
    version: 2, stamps: {}, observed: {}, superseded: [],
    rows: [{ day: dateKey(inWeek(1)), side: 'claude', projectKey: '/gone', model: 'claude-fable-5', input: 3000, output: 0, cacheRead: 0, cacheWrite: 0, total: 3000 }]
  }))
  const { app, errors } = await startApp({ userData, home })
  try {
    const win = await app.firstWindow()
    // By day, the whole of the one bar and nothing of the other
    await expect(win.locator(`.chart .col[data-day="${dateKey(inWeek(1))}"] .sp`)).toHaveClass(/\barch\b/)
    await expect(win.locator(`.chart .col[data-day="${dateKey(inWeek(1, 1))}"] .sp`)).not.toHaveClass(/\barch\b/)
    await unit(win, 'Week').click()
    const bar = win.locator(`.chart .col[data-day="${dateKey(inWeek(1))}"]`)
    await expect(bar).toHaveAttribute('data-tip', / · total 4k\nAnthropic {2}4k {2}100%\n1 day archived \(source files cleaned up\)$/)
    const drawn = await bar.evaluate((col) => {
      const whole = col.getBoundingClientRect()
      return [...col.querySelectorAll('.sp')].map((el) => {
        const r = el.getBoundingClientRect(), style = getComputedStyle(el)
        return {
          from: Math.round(((whole.bottom - r.bottom) / whole.height) * 100),
          to: Math.round(((whole.bottom - r.top) / whole.height) * 100),
          hatched: style.backgroundImage !== 'none',
          colour: style.backgroundColor
        }
      })
    })
    expect(drawn).toEqual([
      { from: 0, to: 75, hatched: true, colour: drawn[0].colour },
      { from: 75, to: 100, hatched: false, colour: drawn[0].colour }
    ])
    expect(errors).toEqual([])
  } finally {
    await closeApp(app)
    rmSync(userData, { recursive: true, force: true })
    rmSync(home, { recursive: true, force: true })
  }
})

test('token-stats::REQ-008/AC-04: at the minimum width every span keeps its bars, its labels apart and the tooltips of its end bars whole', async () => {
  const home = mkEmptyProjectHome()
  const dir = join(home, '.claude', 'projects', '-every-day')
  mkdirSync(dir, { recursive: true })
  // Six years of use on two sides' models, so that `all` draws hundreds of weeks. Ten models, so that the list under
  // the chart leaves the page room to scroll any bar's top to the pane's header: the bar of a week or a month that
  // has only begun is low, and at the end of a shorter page it stays below the header.
  writeFileSync(join(dir, 'a.jsonl'), Array.from({ length: 2200 }, (_, ago) => JSON.stringify({
    type: 'assistant', timestamp: localDayOffset(ago).toISOString(),
    message: { model: `${ago % 2 ? 'claude' : 'gemini'}-${Math.floor(ago / 2) % 5}`, usage: { input_tokens: 123_456_789, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }
  })).join('\n') + '\n')
  const l = await launch(undefined, home)
  try {
    const win = await l.app.firstWindow()
    await l.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(800, 520))
    await expect.poll(() => win.evaluate(() => window.innerWidth)).toBe(800)
    const bars = win.locator('.chart .col')
    // With the bar's top scrolled up to the pane's header, the scrolling body has less room above it than its tooltip
    // needs. The scroll's event comes with a later frame, and would take away a tooltip shown before it.
    const toHeader = (bar: Locator): Promise<void> => bar.evaluate(async (e) => {
      e.scrollIntoView({ block: 'start' })
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
    })
    for (const [name, count] of [['Day', 180], ['Week', 13], ['Week', 52], ['Week', 'all'], ['Month', 12], ['Month', 'all']] as const) {
      await unit(win, name).click()
      await choice(win, count).click()
      const where = `${name} ${count}`
      if (count === 'all') expect(await bars.count(), where).toBeGreaterThan(name === 'Week' ? 300 : 70)
      else await expect(bars).toHaveCount(count)
      await expect.poll(() => win.evaluate(() => {
        const axis = document.querySelector('.xaxis')!.getBoundingClientRect()
        const labels = [...document.querySelectorAll('.xaxis span')].map((e) => e.getBoundingClientRect())
        const chart = document.querySelector('.chart')!.getBoundingClientRect()
        const cols = [...document.querySelectorAll('.chart .col')].map((e) => e.getBoundingClientRect())
        return {
          labelled: labels.length > 1,
          apart: labels.slice(1).every((r, i) => r.left >= labels[i].right),
          inside: labels.every((r) => r.left >= axis.left && r.right <= axis.right),
          // Wide enough to be seen, and none pushed past the card
          bars: Math.min(...cols.map((r) => r.width)) > 0.5 && cols[cols.length - 1].right <= chart.right
        }
      }), where).toEqual({ labelled: true, apart: true, inside: true, bars: true })
      for (const end of [bars.first(), bars.last()]) {
        await toHeader(end)
        const tip = await hoverTip(end)
        expect(tip, where).toMatchObject({ whole: true, inPane: true, text: await end.getAttribute('data-tip') })
        expect(tip.room, where).toBeLessThan(tip.height)
      }
    }
    // The page scrolls under a resting pointer that stays on the bar: the tooltip no longer points at it, and goes,
    // until the pointer moves again. On the last whole month's bar: in a month's first days its own bar is lower than
    // the scroll, and the pointer would leave it.
    const month = bars.nth((await bars.count()) - 2)
    await toHeader(month)
    await hoverTip(month)
    const box = (await month.boundingBox())!
    await win.mouse.wheel(0, -10)
    await expect(win.getByTestId('bar-tip')).toHaveCount(0)
    await win.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 1)
    await expect(win.getByTestId('bar-tip')).toBeVisible()
    expect(l.errors).toEqual([])
  } finally {
    await close(l)
  }
})

test('global span save failure keeps live views consistent and reopens the last successful value', async () => {
  mainErrors.allow(/prefs-write-failed/)
  const f = spanFixture()
  // The automatic check's switch is available only with an update source; this is the scripted one
  const script = join(f.home, 'update.json')
  writeFileSync(script, JSON.stringify({ check: 'upToDate' }))
  let app: ElectronApplication | undefined
  try {
    app = await launchSpan(f, { AGENTSHED_UPDATE_SCRIPT: script })
    let win = await app.firstWindow()
    const toasts = await recordToasts(win)
    await choice(win, 60).click()
    await expect.poll(() => readPrefs(f.userData).trendSpan).toBe(60)
    const prefsBefore = readFileSync(join(f.userData, 'prefs.json'), 'utf8')
    const archiveBefore = readFileSync(join(f.userData, 'usage-archive.json'), 'utf8')
    const configBefore = readFileSync(join(f.home, '.claude.json'), 'utf8')
    const pid = app.process().pid
    const blocked = join(f.userData, `.prefs.json.tmp-${pid}`)
    mkdirSync(blocked)
    await choice(win, 90).click()
    await toasts([failedEn('the trend span')])
    await checkSpan(win, 90, '246')
    await win.locator('.rail .ri').nth(1).click()
    await win.locator('.side .row', { hasText: 'alpha' }).click()
    await checkSpan(win, 90, '78')
    expect(readFileSync(join(f.userData, 'usage-archive.json'), 'utf8')).toBe(archiveBefore)
    expect(readFileSync(join(f.home, '.claude.json'), 'utf8')).toBe(configBefore)
    expect(readPrefs(f.userData).trendSpan).toBe(60)

    // The other four, in English: one toast each, and the choice in effect
    const theme = (id: string) => win.locator(`[data-theme-option="${id}"]`)
    const mode = (id: string) => win.locator(`[data-mode-option="${id}"]`)
    const auto = (id: string) => win.getByTestId('auto-check-seg').locator(`[data-auto-option="${id}"]`)
    await win.locator('.ri.set').click()
    await theme('blue').click()
    await toasts([failedEn('the theme')])
    await expect(win.locator('html')).toHaveAttribute('data-theme', 'blue')
    await mode('dark').click()
    await toasts([failedEn('the appearance mode')])
    await expect(mode('dark')).toHaveAttribute('aria-checked', 'true')
    await auto('off').click()
    await toasts([failedEn('the automatic update check setting')])
    await expect(auto('off')).toHaveAttribute('aria-checked', 'true')

    // The language: the window, its notices and the application menu all move together
    expect(await menuHeads(app)).toEqual(MENU_EN)
    await chooseLanguage(win, 'zh')
    await expect(win.locator('html')).toHaveAttribute('lang', 'zh-CN')
    await toasts(['ok: 界面语言已切换为 简体中文', failedZh('语言')])
    expect(await menuHeads(app)).toEqual(MENU_ZH)

    // The same four in Chinese
    await theme('amber').click()
    await toasts([failedZh('主题')])
    await mode('light').click()
    await toasts([failedZh('外观模式')])
    await auto('on').click()
    await toasts([failedZh('自动检查更新设置')])
    await win.locator('.rail .ri').nth(0).click()
    await choice(win, 30).click()
    await toasts([failedZh('趋势跨度')])
    await expect(choice(win, 30)).toHaveAttribute('aria-pressed', 'true')

    // Writes in flight when the language changes: their notices use the new language (the i18n table). An IPC reply
    // needs a macrotask, so with only microtasks between the clicks no rejection can arrive before the switch
    await win.locator('.ri.set').click()
    await win.evaluate(async () => {
      for (const selector of ['[data-theme-option="blue"]', '[data-auto-option="off"]', '[data-testid="language-trigger"]', '.lang-opt[data-lang="en"]']) {
        const el = document.querySelector(selector)
        if (!(el instanceof HTMLElement)) throw new Error(`nothing to click at ${selector}`)
        el.click()
        await Promise.resolve()
      }
    })
    await expect(win.locator('html')).toHaveAttribute('lang', 'en')
    await toasts(['ok: Interface language switched to English', failedEn('the theme'), failedEn('the automatic update check setting'), failedEn('the language')])
    expect(await menuHeads(app)).toEqual(MENU_EN)

    // Left in Chinese, so the next launch's English is the disk's and not what the session ended on
    await chooseLanguage(win, 'zh')
    await toasts(['ok: 界面语言已切换为 简体中文', failedZh('语言')])
    expect(await menuHeads(app)).toEqual(MENU_ZH)

    // Nothing reached the disk, and the main process logged each failure by its code
    expect(readFileSync(join(f.userData, 'prefs.json'), 'utf8')).toBe(prefsBefore)
    expect(mainErrors.errors.length).toBeGreaterThan(0)
    for (const e of mainErrors.errors) expect(e.includes(ERR.prefsWriteFailed), `a handler error without the code:\n${e}`).toBe(true)

    rmSync(blocked, { recursive: true })
    await closeApp(app)
    app = await launchSpan(f, { AGENTSHED_UPDATE_SCRIPT: script })
    win = await app.firstWindow()
    await checkSpan(win, 60, '144')
    await expect(win.locator('html')).toHaveAttribute('lang', 'en')
    expect(await menuHeads(app)).toEqual(MENU_EN)
    await win.locator('.ri.set').click()
    await expect(win.locator('html')).toHaveAttribute('data-theme', 'purple')
    await expect(mode('system')).toHaveAttribute('aria-checked', 'true')
    await expect(auto('on')).toHaveAttribute('aria-checked', 'true')
    await expect(win.getByTestId('language-trigger')).toContainText('Follow system')
  } finally { if (app) await closeApp(app).catch(() => {}); cleanup(f) }
})

test('global span includes archived and retained older rows in both charts and fourth cards', async () => {
  const f = spanFixture()
  const beta = join(f.home, 'beta')
  const stamp = `${(JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version}+c22`
  writeFileSync(join(f.userData, 'usage-archive.json'), JSON.stringify({
    version: 2, rows: [
      { day: day(75), side: 'claude', projectKey: f.project.toLowerCase(), model: 'claude-oldest', input: 90, output: 5, cacheRead: 2, cacheWrite: 3, total: 100 },
      { day: day(85), side: 'claude', projectKey: beta.toLowerCase(), model: 'claude-archived', input: 90, output: 10, cacheRead: 0, cacheWrite: 0, total: 100 }
    ], stamps: { [`${day(75)}\u0000claude`]: stamp, [`${day(85)}\u0000claude`]: stamp }, observed: {}, superseded: []
  }))
  const app = await launchSpan(f)
  try {
    const win = await app.firstWindow()
    await checkSpan(win, 30, '62')
    await choice(win, 90).click()
    await checkSpan(win, 90, '410')
    await expect(win.locator(`.col[data-day="${day(75)}"] .sp`)).not.toHaveClass(/\barch\b/)
    await expect(win.locator(`.col[data-day="${day(75)}"]`)).toHaveAttribute('data-tip', /total 100\n/)
    await expect(win.locator(`.col[data-day="${day(85)}"] .sp`)).toHaveClass(/\barch\b/)
    await win.locator('.rail .ri').nth(1).click()
    await win.locator('.side .row', { hasText: 'alpha' }).click()
    await checkSpan(win, 90, '142')
    await win.locator('.side .row', { hasText: 'beta' }).click()
    await checkSpan(win, 90, '268')
    await expect(win.locator(`.col[data-day="${day(85)}"] .sp`)).toHaveCSS('background-image', /repeating-linear-gradient/)
  } finally { await closeApp(app); cleanup(f) }
})

test('global span numeric choices support keyboard activation and retain every card and side identity', async () => {
  const f = spanFixture()
  const app = await launchSpan(f)
  try {
    const win = await app.firstWindow()
    // CDP enables real focus in the hidden Electron window; no synthetic click/key events.
    const cdp = await win.context().newCDPSession(win)
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
    for (const entry of [0, 1]) {
      await win.locator('.rail .ri').nth(entry).click()
      if (entry) await win.locator('.side .row', { hasText: 'alpha' }).click()
      await choice(win, 30).focus()
      await win.keyboard.press('Tab')
      await expect(choice(win, 60)).toBeFocused()
      await expect(choice(win, 60)).toHaveCSS('outline-style', 'solid')
      await expect(choice(win, 60)).toHaveCSS('outline-offset', '-2px')
      await win.keyboard.press('Space')
      await checkSpan(win, 60, entry ? '42' : '144')
      await win.keyboard.press('Tab')
      await win.keyboard.press('Enter')
      await checkSpan(win, 90, entry ? '78' : '246')
      for (let card = 0; card < 4; card++) {
        await win.locator('.tot-c').nth(card).click()
        const unchangedModels = await win.locator('.models').textContent()
        for (const side of ['Total', 'Claude', 'Codex', 'Grok']) {
          await win.locator('.seg button', { hasText: side }).click()
          for (const span of [30, 60, 90]) {
            await choice(win, span).click()
            await expect(win.locator('.tot-c').nth(card)).toHaveAttribute('aria-pressed', 'true')
            await expect(win.locator(`${SIDE_SWITCH}.on`)).toHaveText(side)
            await expect(win.locator('.chart .col.out')).toHaveCount(card === 1 ? span - 1 : card === 2 ? span - 7 : 0)
            if (card < 3) expect(await win.locator('.models').textContent()).toBe(unchangedModels)
          }
        }
      }
    }
    await cdp.detach()
  } finally { await closeApp(app); cleanup(f) }
})

// A usage archive that cannot be written or read, in the running app (token-stats C4, C8, agents-overview A4d). The real
// failures: the settings directory made read-only while the app runs, a directory where the archive goes from before
// launch, and the archive's own mode from before launch.
//
// Gap: a real change of window focus is not driven, because Playwright emulates focus. The cases shadow
// document.hasFocus and dispatch the event, which are the two facts a real window was measured to give.

const EN = 'Usage history can’t be saved right now because its file in the settings directory can’t be read or written.'
const ZH = '用量历史暂时无法保存，因为设置目录中的历史文件无法读取或写入。'
/** A mode on a directory does not hold back root */
const ROOT = process.getuid?.() === 0
/** Holds the first scan until the record is running, on a machine under load too */
const HOLD_MS = '3000'
/** A past day, so the archive's own rule treats the row as history */
const AT = new Date(Date.now() - 90_000_000).toISOString()

interface Fixture { home: string; proj: string; sessions: string; userData: string }

function session(f: Fixture, name: string): void {
  writeFileSync(join(f.sessions, `${name}.jsonl`), [
    JSON.stringify({ parentUuid: null, isSidechain: false, type: 'user', message: { role: 'user', content: `Question ${name}` }, uuid: `${name}-q`, timestamp: AT, cwd: f.proj, sessionId: name }),
    JSON.stringify({ parentUuid: `${name}-q`, isSidechain: false, type: 'assistant', message: { role: 'assistant', model: 'claude-fable-5', content: [{ type: 'text', text: 'ok' }], usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }, uuid: `${name}-a`, timestamp: AT, cwd: f.proj, sessionId: name })
  ].join('\n') + '\n')
}

function archiveFixture(): Fixture {
  const home = mkdtempSync(join(tmpdir(), 'agentshed-archive-home-'))
  const userData = mkdtempSync(join(tmpdir(), 'agentshed-archive-data-'))
  const proj = join(home, 'demo-proj')
  mkdirSync(proj)
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ projects: { [proj]: {} } }))
  const sessions = join(home, '.claude', 'projects', proj.replace(/[^a-zA-Z0-9]/g, '-'))
  mkdirSync(sessions, { recursive: true })
  const f = { home, proj, sessions, userData }
  session(f, 'first')
  return f
}

async function start(f: Fixture, env: Record<string, string> = {}): Promise<{ app: ElectronApplication; win: Page; stderr: string[] }> {
  const { app, stderr } = await startApp({ userData: f.userData, home: f.home, errors: mainErrors.errors, env: { AGENTSHED_RESCAN_MS: '300', ...env } })
  const win = await app.firstWindow()
  await win.waitForSelector('.toasts', { state: 'attached' })
  return { app, win, stderr }
}

function cleanUp(f: Fixture): void {
  chmodSync(f.userData, 0o755)
  rmSync(f.home, { recursive: true, force: true })
  rmSync(f.userData, { recursive: true, force: true })
}

/** Records every toast as it is added and counts the snapshots from now on: a toast is gone in seconds, and "one toast
 * however many scans" reads nothing until scans have happened */
async function watch(win: Page): Promise<void> {
  await win.evaluate(() => {
    const w = window as unknown as { toastsSeen: string[]; snapshotsSeen: number; agentshed: { onSnapshot: (f: () => void) => void } }
    w.toastsSeen = []
    w.snapshotsSeen = 0
    w.agentshed.onSnapshot(() => { w.snapshotsSeen++ })
    new MutationObserver((records) => {
      for (const r of records) for (const n of r.addedNodes) if (n instanceof HTMLElement && n.classList.contains('toast')) w.toastsSeen.push(n.textContent ?? '')
    }).observe(document.querySelector('.toasts') as Element, { childList: true })
  })
}
const toastsSeen = (win: Page): Promise<string[]> => win.evaluate(() => (window as unknown as { toastsSeen: string[] }).toastsSeen)
const snapshotsSeen = (win: Page): Promise<number> => win.evaluate(() => (window as unknown as { snapshotsSeen: number }).snapshotsSeen)
/** Waits for this many more scans to have gone out */
async function scansPass(win: Page, n = 5): Promise<void> {
  const from = await snapshotsSeen(win)
  await expect.poll(() => snapshotsSeen(win), { timeout: 15_000 }).toBeGreaterThanOrEqual(from + n)
}
/** What a failed write of the archive could leave in the directory */
const temporaries = (f: Fixture): string[] => readdirSync(f.userData).filter((n) => /^\.usage-archive\.w-/.test(n))
/** The all-history figure, the first totals card's */
const allHistory = (win: Page): ReturnType<Page['locator']> => win.locator('.pane-head .tot-row .tot-c').first().locator('.v')
const sessionRows = (win: Page): ReturnType<Page['locator']> => win.locator('.pane-body .card .se')
const openSessions = async (win: Page): Promise<void> => {
  await win.locator('.rail .ri').nth(1).click()
  await win.locator('.side .row').first().click()
  await win.locator('.pane-head .tabs .tab', { hasText: 'Sessions' }).click()
  await expect(sessionRows(win)).toHaveCount(1, { timeout: 15_000 })
}

test('token-stats C4: the settings directory read-only after launch — a new session arrives, one toast in the run, and the file catches up', async () => {
  test.skip(ROOT, 'root ignores the directory mode')
  const f = archiveFixture()
  const { app, win, stderr } = await start(f)
  try {
    await openSessions(win)
    await watch(win)
    chmodSync(f.userData, 0o555)
    session(f, 'second')
    await expect(sessionRows(win)).toHaveCount(2, { timeout: 15_000 })
    await expect(win.locator('.toast.err')).toHaveText(EN)
    await scansPass(win)
    expect(await toastsSeen(win)).toEqual([EN])
    expect(temporaries(f)).toEqual([])
    expect(stderr.join('')).toContain('[usage-archive] save failed:')
    // The application menu's reload is a new document in the same run: it is not told again
    await win.reload()
    await win.waitForSelector('.toasts', { state: 'attached' })
    await watch(win)
    // A toast from the mount may have landed before the record began, and would still be on screen
    expect(await win.locator('.toast').count()).toBe(0)
    await scansPass(win)
    expect(await toastsSeen(win)).toEqual([])
    // Writable again, with no restart: the next scan writes both sessions
    chmodSync(f.userData, 0o755)
    await expect.poll(() => {
      const file = JSON.parse(readFileSync(join(f.userData, 'usage-archive.json'), 'utf8')) as { rows: Array<{ total: number }> }
      return file.rows.reduce((sum, r) => sum + r.total, 0)
    }, { timeout: 15_000 }).toBe(4)
    await scansPass(win)
    expect(await toastsSeen(win)).toEqual([])
    // A second failure in the same run: once told is once
    chmodSync(f.userData, 0o555)
    await scansPass(win)
    expect(await toastsSeen(win)).toEqual([])
  } finally {
    chmodSync(f.userData, 0o755)
    await closeApp(app)
    cleanUp(f)
  }
})

for (const [language, sentence] of [['en-US', EN], ['zh-CN', ZH]] as const) {
  test(`agents-overview A4d, token-stats C4: the archive's rename blocked from launch — the first scan leaves the placeholder, and the toast is told in ${language}`, async () => {
    const f = archiveFixture()
    // A non-empty directory where the archive goes: the temporary file writes and the rename fails
    mkdirSync(join(f.userData, 'usage-archive.json', 'x'), { recursive: true })
    // The first scan held, so the record starts before the toast
    const { app, win, stderr } = await start(f, { AGENTSHED_SYSTEM_LANGUAGES: language, AGENTSHED_SCAN_DELAY_MS: HOLD_MS })
    try {
      await watch(win)
      await expect(win.locator('.sk-page')).toHaveCount(0, { timeout: 15_000 })
      await expect(allHistory(win)).toHaveText('2')
      await expect(win.locator('.toast.err')).toHaveText(sentence)
      await scansPass(win)
      expect(await toastsSeen(win)).toEqual([sentence])
      expect(temporaries(f)).toEqual([])
      expect(stderr.join('')).toContain('[usage-archive] save failed:')
      expect(stderr.join('')).not.toContain('[startup] scan failed')
    } finally {
      await closeApp(app)
      cleanUp(f)
    }
  })
}

test('token-stats C8: the archive unreadable from launch — the figures are the live rows, nothing is written, and its history returns once it can be read', async () => {
  test.skip(ROOT, 'root ignores the file mode')
  const f = archiveFixture()
  const file = join(f.userData, 'usage-archive.json')
  const seeded = { day: '2020-01-02', side: 'claude', projectKey: '/legacy', model: 'claude-fable-5', input: 12_000, output: 0, cacheRead: 0, cacheWrite: 0, total: 12_000 }
  writeFileSync(file, JSON.stringify({ version: 2, rows: [seeded], stamps: {}, observed: {}, superseded: [] }))
  const before = statSync(file)
  chmodSync(file, 0o000)
  const { app, win, stderr } = await start(f, { AGENTSHED_SCAN_DELAY_MS: HOLD_MS })
  try {
    await watch(win)
    await expect(win.locator('.sk-page')).toHaveCount(0, { timeout: 15_000 })
    await expect(allHistory(win)).toHaveText('2')
    await expect(win.locator('.toast.err')).toHaveText(EN)
    await scansPass(win)
    expect(await toastsSeen(win)).toEqual([EN])
    expect([statSync(file).mtimeMs, statSync(file).size]).toEqual([before.mtimeMs, before.size])
    expect(temporaries(f)).toEqual([])
    expect(stderr.join('')).toContain('[usage-archive] read failed:')
    // Readable again, with no restart and no change to the file's signature
    chmodSync(file, 0o644)
    await expect(allHistory(win)).toHaveText('12k', { timeout: 15_000 })
    await expect.poll(() => (JSON.parse(readFileSync(file, 'utf8')) as { rows: Array<{ day: string }> }).rows.some((r) => r.day === seeded.day && r.day !== ''), { timeout: 15_000 }).toBe(true)
    await scansPass(win)
    expect(await toastsSeen(win)).toEqual([EN])
  } finally {
    chmodSync(file, 0o644)
    await closeApp(app)
    cleanUp(f)
  }
})

test('agents-overview REQ-002, token-stats C4: a relaunch over a saved display with the rename blocked — the saved figure shows, the scan replaces it, and the toast is told', async () => {
  const f = archiveFixture()
  const first = await start(f)
  await expect(allHistory(first.win)).toHaveText('2', { timeout: 15_000 })
  await closeApp(first.app)
  session(f, 'second')
  const file = join(f.userData, 'usage-archive.json')
  rmSync(file)
  mkdirSync(join(file, 'x'), { recursive: true })
  const { app, win } = await start(f, { AGENTSHED_SCAN_DELAY_MS: HOLD_MS })
  try {
    await watch(win)
    await expect(allHistory(win)).toHaveText('2')
    await expect(win.locator('.scan-hint')).toBeVisible()
    await expect(allHistory(win)).toHaveText('4', { timeout: 15_000 })
    await expect(win.locator('.scan-hint')).not.toBeVisible()
    await expect(win.locator('.toast.err')).toHaveText(EN)
    await scansPass(win)
    expect(await toastsSeen(win)).toEqual([EN])
  } finally {
    await closeApp(app)
    cleanUp(f)
  }
})

const loseFocus = (win: Page): Promise<void> => win.evaluate(() => { document.hasFocus = () => false })
const regainFocus = (win: Page): Promise<void> => win.evaluate(() => {
  delete (document as unknown as { hasFocus?: unknown }).hasFocus
  window.dispatchEvent(new Event('focus'))
})

/**
 * The launch where one ask alone can take the notice: the archive's rename blocked, the first scan held until the window has
 * no focus, and no other scan for ten minutes. So the one snapshot's ask is withheld, and what tells the user next is whichever
 * ask the case then makes possible, with no timed scan to do it instead.
 */
async function oneWithheldScan(f: Fixture): Promise<{ app: ElectronApplication; win: Page }> {
  mkdirSync(join(f.userData, 'usage-archive.json', 'x'), { recursive: true })
  const { app, win } = await start(f, { AGENTSHED_SCAN_DELAY_MS: HOLD_MS, AGENTSHED_RESCAN_MS: '600000' })
  await watch(win)
  await loseFocus(win)
  await expect.poll(() => snapshotsSeen(win), { timeout: 15_000 }).toBe(1)
  expect(await toastsSeen(win)).toEqual([])
  return { app, win }
}

test('token-stats C4: the window getting focus tells a waiting notice, with no scan to do it', async () => {
  const f = archiveFixture()
  const { app, win } = await oneWithheldScan(f)
  try {
    await regainFocus(win)
    await expect(win.locator('.toast.err')).toHaveText(EN)
    expect(await snapshotsSeen(win)).toBe(1)
    expect(await toastsSeen(win)).toEqual([EN])
  } finally {
    await closeApp(app)
    cleanUp(f)
  }
})

test('token-stats C4: a failure while the window has no focus waits for it, and is told in the language on screen then', async () => {
  test.skip(ROOT, 'root ignores the directory mode')
  const f = archiveFixture()
  const { app, win } = await start(f)
  try {
    // Switched after the window's language was read at launch; the switch's own toast waited out, so the next is fresh
    await win.locator('.rail .ri.set').click()
    await win.getByTestId('language-trigger').click()
    await win.getByTestId('language-pop').locator('[data-lang="zh"]').click()
    await expect(win.locator('html')).toHaveAttribute('lang', 'zh-CN')
    await expect(win.locator('.toast.ok')).toBeVisible()
    await expect(win.locator('.toast.ok')).toHaveCount(0)
    await watch(win)
    await loseFocus(win)
    chmodSync(f.userData, 0o555)
    await scansPass(win)
    expect(await toastsSeen(win)).toEqual([])
    await regainFocus(win)
    await expect(win.locator('.toast.err')).toHaveText(ZH)
    await scansPass(win)
    expect(await toastsSeen(win)).toEqual([ZH])
  } finally {
    chmodSync(f.userData, 0o755)
    await closeApp(app)
    cleanUp(f)
  }
})

test('token-stats C4: a failure that clears before the window has focus tells nothing, and a later one still tells', async () => {
  test.skip(ROOT, 'root ignores the directory mode')
  const f = archiveFixture()
  const { app, win } = await start(f)
  try {
    await expect(win.locator('.sk-page')).toHaveCount(0, { timeout: 15_000 })
    await watch(win)
    await loseFocus(win)
    chmodSync(f.userData, 0o555)
    await scansPass(win)
    chmodSync(f.userData, 0o755)
    // Past any scan already under way, so the last one here wrote
    await scansPass(win)
    await regainFocus(win)
    await scansPass(win)
    expect(await toastsSeen(win)).toEqual([])
    chmodSync(f.userData, 0o555)
    await expect(win.locator('.toast.err')).toHaveText(EN)
    await scansPass(win)
    expect(await toastsSeen(win)).toEqual([EN])
  } finally {
    chmodSync(f.userData, 0o755)
    await closeApp(app)
    cleanUp(f)
  }
})

test('token-stats C4: a window that subscribed after the failure is told when it mounts, with no scan to do it', async () => {
  const f = archiveFixture()
  const { app, win } = await oneWithheldScan(f)
  try {
    // A new document: its focus is the emulated one again, and it missed the snapshot that came with the failure
    await win.reload()
    await expect(win.locator('.toast.err')).toHaveText(EN)
  } finally {
    await closeApp(app)
    cleanUp(f)
  }
})
