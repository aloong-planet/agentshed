// Plan usage on the agents page's side cards (plan-usage): what the Claude Code card draws from the config file Claude
// Code wrote and the Codex card from the rate limits Codex wrote into its rollouts, how they move, and how they survive a
// relaunch. The rules behind each figure, name and label are unit-tested (plan-usage-view.test.ts,
// claude-plan-usage.test.ts, codex-plan-usage.test.ts, and token-stats.test.ts for which Codex record is read); these
// cases prove the wiring, the geometry and the motion.
//
// The fixture rollout's usage events carry `rate_limits` with the key set Codex writes (the same research file).
//
// The fixture config follows the shape Claude Code 2.1.327 writes (~/research/agent-plan-usage/local-sources.md): the
// account's e-mail and organisation beside the plan name, and a cache whose `limits` entries carry `group`, `severity`,
// `is_active`, a `scope` and reset times with microseconds and `+00:00`.
//
// Reset times sit half an hour past a whole hour from the fixture's writing, so a label reads the same however long the
// launch takes.
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { settingsJson } from '../src/main/testing/agy-fixture'
import { makeUserData, startApp } from './support/launch'
import { claude as claudeSession } from './support/search-home'
import { closeApp } from './close-app'

const ACCOUNT = '5f0c2a8e-1b7d-4c39-9e61-0a4d3b2c1f88'
const EMAIL = 'someone@example.com'
const ORG = 'Someone Example Org'
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

interface Limit { kind: string; percent: number; resets: number | null; model?: string }
/** `age`: how long before the writing the reading was taken, none unless given */
interface Reading { plan?: string; limits?: Limit[]; age?: number }

/** A reset time as Claude Code writes it: microseconds and `+00:00` */
const iso = (ms: number): string => new Date(ms).toISOString().replace('Z', '123+00:00')

/** Claude Code registers two projects, Codex one, Grok and Antigravity one each, so every side is detected and holds
 * data; only Claude Code's config carries plan usage */
function mkPlanHome(reading: Reading): { home: string; write: (r: Reading) => void } {
  const home = mkdtempSync(join(tmpdir(), 'agentshed-e2e-plan-'))
  const a = join(home, 'proj-a')
  const b = join(home, 'proj-b')
  mkdirSync(a)
  mkdirSync(b)
  const write = (r: Reading): void => {
    const config = {
      numStartups: 12,
      projects: { [a]: {}, [b]: {} },
      oauthAccount: {
        accountUuid: ACCOUNT, emailAddress: EMAIL, organizationUuid: 'b7e1d2c3-0f4a-4e5b-8c6d-7a8b9c0d1e2f', organizationName: ORG,
        organizationRole: 'admin', organizationType: 'claude_max', ...(r.plan === undefined ? {} : { planDisplayName: r.plan })
      },
      ...(r.limits === undefined ? {} : {
        cachedUsageUtilization: {
          fetchedAtMs: Date.now() - (r.age ?? 0), accountUuid: ACCOUNT,
          utilization: {
            five_hour: null, seven_day: null, seven_day_opus: null,
            extra_usage: { is_enabled: false, monthly_limit: null, used_credits: null, utilization: null },
            limits: r.limits.map((l) => ({
              kind: l.kind, group: 'weekly', percent: l.percent, resets_at: l.resets === null ? null : iso(l.resets), severity: 'normal',
              is_active: true, scope: l.model === undefined ? null : { model: { display_name: l.model } }
            }))
          }
        }
      })
    }
    writeFileSync(join(home, '.claude.json'), JSON.stringify(config))
  }
  write(reading)
  mkdirSync(join(home, '.codex'))
  writeFileSync(join(home, '.codex', 'config.toml'), `[projects."${a}"]\ntrust_level = "trusted"\n`)
  mkdirSync(join(home, '.grok'))
  writeFileSync(join(home, '.grok', 'trusted_folders.toml'), `[folders."${b}"]\ntrusted = true\ndecided_at = 1786088401\n`)
  const agy = join(home, '.gemini', 'antigravity-cli')
  mkdirSync(agy, { recursive: true })
  writeFileSync(join(agy, 'settings.json'), settingsJson([a]))
  return { home, write }
}

/** One Codex usage event's rate limits, as a rollout line writes them: the share used and reset of a 5-hour primary and
 * a weekly secondary window, under a plan code */
interface CodexLimits { plan: string; primary: [number, number]; secondary: [number, number] }
function codexEvent(at: number, l: CodexLimits): string {
  const win = ([used, resets]: [number, number], minutes: number): Record<string, number> =>
    ({ used_percent: used, window_minutes: minutes, resets_at: Math.floor(resets / 1000) })
  return JSON.stringify({
    timestamp: new Date(at).toISOString(), type: 'event_msg',
    payload: {
      type: 'token_count', info: null,
      rate_limits: {
        limit_id: 'codex', limit_name: null, primary: win(l.primary, 300), secondary: win(l.secondary, 10080),
        credits: { has_credits: false, unlimited: false, balance: null }, plan_type: l.plan, rate_limit_reached_type: null
      }
    }
  })
}

/** A Codex rollout in the home's first project with one usage event per reading, in order; its path */
function mkCodexRollout(home: string, readings: Array<[number, CodexLimits]>): string {
  const dir = join(home, '.codex', 'sessions', '2026', '12', '07')
  mkdirSync(dir, { recursive: true })
  const cwd = join(home, 'proj-a')
  const start = new Date(readings[0][0]).toISOString()
  const lines = [
    JSON.stringify({ timestamp: start, type: 'session_meta', payload: { id: '019f0000-0000-7000-8000-0000000c0dex', cwd } }),
    JSON.stringify({ timestamp: start, type: 'turn_context', payload: { model: 'gpt-5.6-sol', cwd } }),
    JSON.stringify({ timestamp: start, type: 'event_msg', payload: { type: 'user_message', message: 'how much is left' } }),
    ...readings.map(([at, l]) => codexEvent(at, l))
  ]
  const file = join(dir, 'rollout-2026-12-07T09-00-00-019f0000-0000-7000-8000-0000000c0dex.jsonl')
  writeFileSync(file, `${lines.join('\n')}\n`)
  return file
}

const card = (win: Page, side: 'claude' | 'codex' | 'grok' | 'antigravity'): Locator => win.locator(`.pane-head .stats .stat.side-${side}`)
const claude = (win: Page): Locator => card(win, 'claude')

/** Where a line's text sits: the bottom of an empty inline box on its baseline, added and taken away in one read */
const baseline = (line: Locator): Promise<number> =>
  line.evaluate((el) => {
    const probe = document.createElement('span')
    probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline'
    el.appendChild(probe)
    const y = probe.getBoundingClientRect().bottom
    probe.remove()
    return y
  })

/** Each side card's own height: `.stats` stretches its cards to one height, so the stretch is off for the read */
const naturalHeights = (win: Page): Promise<number[]> =>
  win.evaluate(() => {
    const stats = document.querySelector<HTMLElement>('.pane-head .stats')
    if (!stats) throw new Error('no side cards')
    stats.style.alignItems = 'flex-start'
    const heights = [...stats.querySelectorAll<HTMLElement>(':scope > .stat')].map((c) => c.getBoundingClientRect().height)
    stats.style.alignItems = ''
    return heights
  })

/** The CSS animations on an element, by name and state */
const cssAnimations = (el: Locator, subtree = false): Promise<Array<[string, string]>> =>
  el.evaluate((node, sub) => node.getAnimations({ subtree: sub }).flatMap((a) =>
    a instanceof CSSAnimation ? [[a.animationName, a.playState] as [string, string]] : []), subtree)

async function start(home: string, env: Record<string, string> = {}, options: { colorScheme?: null; userData?: string } = {}):
Promise<{ app: ElectronApplication; win: Page; errors: string[]; stderr: string[]; userData: string }> {
  const userData = options.userData ?? makeUserData()
  const { app, errors, stderr } = await startApp({ userData, home, env, ...(options.colorScheme === null ? { colorScheme: null } : {}) })
  return { app, win: await app.firstWindow(), errors, stderr, userData }
}

// plan-usage::REQ-001/AC-01, AC-03, REQ-002/AC-01, REQ-003/AC-01, AC-02 (an arc present), AC-04, REQ-004/AC-01 (wiring),
// REQ-006/AC-02 (per-ring labels), AC-03, AC-04, REQ-007/AC-01 (wiring), REQ-008/AC-01, AC-02 (the page opening).
test('the Claude Code card reads its plan and one ring per limit, in order, level in a row beside its three lines, and a card without plan usage keeps no room for it', async () => {
  const now = Date.now()
  const plan = 'Max <b>(20x)</b> & Team Enterprise Plus'
  const { home } = mkPlanHome({ plan, limits: [
    { kind: 'weekly_all', percent: 40, resets: now + 6 * DAY + 3 * HOUR + 30 * MIN },
    { kind: 'weekly_scoped', percent: 73, resets: now + DAY + 5 * HOUR + 30 * MIN, model: 'Fable' },
    { kind: 'session', percent: 100, resets: null }
  ] })
  const l = await start(home)
  const { win } = l
  try {
    const cl = claude(win)
    await expect(cl.locator('.quota-pct')).toHaveText(['60%', '27%', '0%'])

    // The card keeps its three lines with the plan name on the first, after the chip (REQ-002/AC-01, REQ-003/AC-01)
    expect(await cl.locator('.stat-head').evaluate((head) => [...head.children].map((n) => n.className))).toEqual(['k', 'v', 's'])
    await expect(cl.locator('.k')).toHaveText(`CLAUDE CODE${plan}`)

    // The plan name: after the chip, as its text, cut with an ellipsis at 96 px, whole in its tooltip, in the row's
    // secondary colour (REQ-002/AC-01; plan-usage, Failure modes: markup drawn as text)
    const name = cl.locator('.k .stat-plan')
    await expect(name).toHaveText(plan)
    await expect(name).toHaveAttribute('title', plan)
    expect(await name.locator('b').count()).toBe(0)
    expect(await name.evaluate((el) => ({
      width: el.getBoundingClientRect().width, cut: el.scrollWidth > el.clientWidth, overflow: getComputedStyle(el).textOverflow,
      color: getComputedStyle(el).color, row: getComputedStyle(el.parentElement as Element).color
    }))).toEqual({ width: 96, cut: true, overflow: 'ellipsis', color: 'rgb(120, 119, 116)', row: 'rgb(120, 119, 116)' })

    // One ring per limit, 28 px across, in the order recorded, right of the three lines and level in a row — the window
    // with no reset time too, though only the others carry a label — each named under it (REQ-003/AC-01, AC-04,
    // REQ-004/AC-01, REQ-006/AC-04)
    await expect(cl.locator('.quota-name')).toHaveText(['Weekly', 'Fable', '5-hour'])
    const geometry = await cl.evaluate((el) => {
      const head = el.querySelector('.stat-head')?.getBoundingClientRect()
      return { headRight: head?.right ?? NaN, rings: [...el.querySelectorAll('.quota-ring')].map((o) => {
        const r = o.getBoundingClientRect()
        return [r.width, r.height, r.left, r.top]
      }) }
    })
    expect(geometry.rings.map(([w, h]) => [w, h])).toEqual([[28, 28], [28, 28], [28, 28]])
    expect(geometry.rings.map(([, , , y]) => y)).toEqual(Array(3).fill(geometry.rings[0][3]))
    const lefts = geometry.rings.map(([, , x]) => x)
    expect(lefts[0]).toBeGreaterThanOrEqual(geometry.headRight)
    expect([...lefts].sort((p, q) => p - q)).toEqual(lefts)

    // A track and an arc in each ring (REQ-003/AC-02); their colours, and the figure's, are read in both appearances below
    await expect(cl.locator('.quota-track')).toHaveCount(3)
    await expect(cl.locator('.quota-arc')).toHaveCount(3)

    // Each ring's own label on the project count's baseline, and none for the window with no reset time, so no shared
    // line (REQ-006/AC-02, AC-03, AC-04)
    await expect(cl.locator('.quota-w')).toHaveCount(3)
    await expect(cl.locator('.quota-w .quota-reset')).toHaveText(['6d 3h', '1d 5h'])
    await expect(cl.locator('.quota-w').nth(2).locator('.quota-reset')).toHaveCount(0)
    await expect(cl.locator('.quota > .quota-reset')).toHaveCount(0)
    const projectLine = await baseline(cl.locator('.s'))
    for (const label of await cl.locator('.quota-w .quota-reset').all()) expect(Math.abs((await baseline(label)) - projectLine)).toBeLessThan(0.5)

    // The tooltip, its first and last lines (REQ-007/AC-01; the lines' wording is unit-tested)
    const tip = (await cl.locator('.quota-w').first().getAttribute('title'))?.split('\n')
    expect([tip?.[0], tip?.at(-1)]).toEqual(['Weekly limit (all models): 60% left (40% used)', 'Claude Code recorded this just now'])

    // The card keeps the height it has without them: as tall as each card without plan usage (REQ-003/AC-01)
    const heights = await naturalHeights(win)
    expect(heights).toEqual(Array(4).fill(heights[2]))

    // Motion: each ring's arc sweeps from full on the page opening, and nothing else moves (REQ-008/AC-01, AC-02)
    expect((await cssAnimations(cl.locator('.quota'), true)).map(([n]) => n)).toEqual(Array(3).fill('quota-sweep'))

    // Codex, Grok and Antigravity record none in this home: no plan name, no ring, nothing in their place, and no room
    // kept for it — each card is as wide as its three lines with its padding and border (REQ-001/AC-03)
    for (const side of ['codex', 'grok', 'antigravity'] as const) {
      const c = card(win, side)
      expect(await c.locator('.stat-plan, .quota, .quota-ring, .sk-ph').count(), side).toBe(0)
      const widths = await c.evaluate((el) => {
        const cs = getComputedStyle(el)
        const frame = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'] as const
        return [el.getBoundingClientRect().width,
          (el.querySelector('.stat-head')?.getBoundingClientRect().width ?? NaN) + frame.reduce((t, k) => t + parseFloat(cs[k]), 0)]
      })
      expect(Math.abs(widths[0] - widths[1]), side).toBeLessThan(0.5)
    }
    expect(l.errors).toEqual([])
  } finally {
    await closeApp(l.app)
    rmSync(home, { recursive: true, force: true })
    rmSync(l.userData, { recursive: true, force: true })
  }
})

// plan-usage::REQ-001/AC-02 (wiring), REQ-002/AC-01, REQ-003/AC-01, REQ-004/AC-02, REQ-006/AC-03 and REQ-009/AC-01 on the
// Codex card.
test('the Codex card reads its plan and its primary then secondary window from its rollouts, level beside its three lines, and a later record replaces them', async () => {
  // Codex writes reset times in whole seconds: the 5-hour one sits 45 s past a whole minute, so its minutes read the same
  // however long the launch takes up to that
  const now = Date.now()
  const limits = (primary: number): CodexLimits =>
    ({ plan: 'prolite', primary: [primary, now + 2 * HOUR + 30 * MIN + 45_000], secondary: [73, now + 6 * DAY + 3 * HOUR + 30 * MIN] })
  const { home } = mkPlanHome({})
  const rollout = mkCodexRollout(home, [[now - 2 * MIN, limits(40)]])
  const l = await start(home, { AGENTSHED_RESCAN_MS: '500' })
  const { win } = l
  try {
    const cx = card(win, 'codex')
    await expect(cx.locator('.quota-pct')).toHaveText(['60%', '27%'])
    await expect(cx.locator('.k .stat-plan')).toHaveText('Pro 100')
    await expect(cx.locator('.quota-name')).toHaveText(['5-hour', 'Weekly'])

    // Two rings, primary first, right of the three lines and level in a row; each label on the project count's baseline
    const geometry = await cx.evaluate((el) => {
      const head = el.querySelector('.stat-head')?.getBoundingClientRect()
      return { headRight: head?.right ?? NaN, rings: [...el.querySelectorAll('.quota-ring')].map((o) => {
        const r = o.getBoundingClientRect()
        return [r.left, r.top]
      }) }
    })
    expect(geometry.rings).toHaveLength(2)
    expect(geometry.rings[0][0]).toBeGreaterThanOrEqual(geometry.headRight)
    expect(geometry.rings[1][0]).toBeGreaterThan(geometry.rings[0][0])
    expect(geometry.rings[1][1]).toBe(geometry.rings[0][1])
    await expect(cx.locator('.quota-w .quota-reset')).toHaveText(['2h 30m', '6d 3h'])
    const projectLine = await baseline(cx.locator('.s'))
    for (const label of await cx.locator('.quota-w .quota-reset').all()) expect(Math.abs((await baseline(label)) - projectLine)).toBeLessThan(0.5)

    // The card keeps the height it has without them: as tall as each card without plan usage (REQ-003/AC-01)
    const heights = await naturalHeights(win)
    expect(heights).toEqual(Array(4).fill(heights[2]))

    // Codex records again: a rescan reads the later record and its figure replaces the one shown (REQ-009/AC-01)
    writeFileSync(rollout, `${readFileSync(rollout, 'utf8')}${codexEvent(now - MIN, limits(80))}\n`)
    await expect(cx.locator('.quota-pct')).toHaveText(['20%', '27%'])
    expect(l.errors).toEqual([])
  } finally {
    await closeApp(l.app)
    rmSync(home, { recursive: true, force: true })
    rmSync(l.userData, { recursive: true, force: true })
  }
})

// plan-usage::REQ-002/AC-02 (the name alone), REQ-008/AC-02 (a first reading sweeps; a later one or the page's
// return moves the arc with no sweep; a window not started is drawn full), REQ-009/AC-01, REQ-005/AC-01, REQ-006/AC-02
// and AC-03 (the shared line).
test('a rescan\'s reading replaces the one shown: arcs sweep on the first, a later one or the page\'s return moves the arc, and windows reset are full and still', async () => {
  const { home, write } = mkPlanHome({ plan: 'Ultra' })
  const l = await start(home, { AGENTSHED_RESCAN_MS: '500' })
  const { win } = l
  try {
    const cl = claude(win)
    // The plan name alone: no windows recorded yet
    await expect(cl.locator('.stat-plan')).toHaveText('Ultra')
    await expect(win.locator('.startup-display-hint')).toHaveAttribute('data-state', 'ready')
    await expect(cl.locator('.quota')).toHaveCount(0)

    // The first reading: two weekly windows resetting microseconds apart share one line on the project count's
    // baseline, and each arc sweeps from full
    const reset = Date.now() + 6 * DAY + 3 * HOUR + 30 * MIN
    write({ plan: 'Ultra', limits: [{ kind: 'weekly_all', percent: 40, resets: reset }, { kind: 'weekly_scoped', percent: 73, resets: reset + 0.5, model: 'Fable' }] })
    await expect(cl.locator('.quota-pct')).toHaveText(['60%', '27%'])
    await expect(cl.locator('.quota > .quota-reset')).toHaveText('Resets in 6d 3h')
    await expect(cl.locator('.quota-w .quota-reset')).toHaveCount(0)
    expect(Math.abs((await baseline(cl.locator('.quota > .quota-reset'))) - (await baseline(cl.locator('.s'))))).toBeLessThan(0.5)
    const arc = cl.locator('.quota-arc').first()
    const dash = (): Promise<string> => arc.evaluate((el) => getComputedStyle(el).strokeDashoffset)
    expect((await cssAnimations(arc)).map(([n]) => n)).toEqual(['quota-sweep'])
    await expect.poll(() => cssAnimations(arc)).toEqual([['quota-sweep', 'finished']])
    await arc.evaluate((el) => el.setAttribute('data-probe', 'kept'))

    // A later reading: the same ring, its sweep not run again, its arc moving to the new share
    write({ plan: 'Ultra', limits: [{ kind: 'weekly_all', percent: 55, resets: reset }, { kind: 'weekly_scoped', percent: 73, resets: reset + 0.5, model: 'Fable' }] })
    await expect(cl.locator('.quota-pct').first()).toHaveText('45%')
    await expect(cl.locator('.quota-arc[data-probe="kept"]')).toHaveCount(1)
    expect(await cssAnimations(arc)).toEqual([['quota-sweep', 'finished']])
    // The part of the circumference not drawn: 2 * pi * 12 * (1 - 45 / 100)
    await expect.poll(dash).toBe('41.47px')

    // Back on the page from another, each ring is drawn again at the share it last showed, with no sweep
    const away = async (): Promise<void> => {
      await win.locator('.rail .ri').nth(1).click()
      await expect(win.locator('.stat.side-claude')).toHaveCount(0)
    }
    // Every arc transition as it starts, recorded from before the page returns: one still running when the test gets to
    // look depends on the machine's speed
    await win.evaluate(() => {
      const moves: string[] = []
      document.addEventListener('transitionrun', (e) => {
        if (e.target instanceof Element && e.target.matches('.stat.side-claude .quota-arc')) moves.push(e.propertyName)
      })
      Object.assign(window, { arcMoves: moves })
    })
    const arcMoves = (): Promise<string[]> => win.evaluate(() => (window as unknown as { arcMoves: string[] }).arcMoves)
    await away()
    await win.locator('.rail .ri').nth(0).click()
    await expect(cl.locator('.quota-pct')).toHaveText(['45%', '27%'])
    expect(await cssAnimations(arc)).toEqual([])
    expect(await dash()).toBe('41.47px')
    expect(await arcMoves()).toEqual([])

    // A reading that came while the page was away: the arc moves from the share last shown to the new one, no sweep
    await away()
    write({ plan: 'Ultra', limits: [{ kind: 'weekly_all', percent: 80, resets: reset }, { kind: 'weekly_scoped', percent: 73, resets: reset + 0.5, model: 'Fable' }] })
    await win.waitForTimeout(1_500)
    await win.locator('.rail .ri').nth(0).click()
    await expect(cl.locator('.quota-pct').first()).toHaveText('20%')
    expect(await cssAnimations(arc)).toEqual([])
    // 2 * pi * 12 * (1 - 20 / 100)
    await expect.poll(dash).toBe('60.32px')
    // The first arc's move alone: the second window's share did not change
    expect(await arcMoves()).toEqual(['stroke-dashoffset'])

    // Both windows' resets pass: not started, full, and one line saying the next period starts with the next use
    const passed = Date.now() - MIN
    write({ plan: 'Ultra', limits: [{ kind: 'weekly_all', percent: 55, resets: passed }, { kind: 'weekly_scoped', percent: 73, resets: passed, model: 'Fable' }] })
    await expect(cl.locator('.quota-pct')).toHaveText(['100%', '100%'])
    await expect(cl.locator('.quota > .quota-reset')).toHaveText('Starts with your next use')

    // Back on the page, a window not started is full with no sweep
    await away()
    await win.locator('.rail .ri').nth(0).click()
    await expect(cl.locator('.quota-pct')).toHaveText(['100%', '100%'])
    for (const el of await cl.locator('.quota-arc').all()) {
      await expect(el).toHaveClass(/quota-arc-still/)
      expect(await cssAnimations(el)).toEqual([])
      expect(await el.evaluate((n) => getComputedStyle(n).strokeDashoffset)).toBe('0px')
    }
    expect(l.errors).toEqual([])
  } finally {
    await closeApp(l.app)
    rmSync(home, { recursive: true, force: true })
    rmSync(l.userData, { recursive: true, force: true })
  }
})

// plan-usage::REQ-002/AC-02 (the windows alone), REQ-003/AC-02 (the arc the side colour over the track the line colour;
// a used-up window's track alone), AC-03 (the text colour), in light and in dark.
test('the arc is the Claude Code colour over a track in the line colour and the share left the text colour, a used-up ring\'s too, in light and in dark', async () => {
  const reset = Date.now() + 6 * DAY + 3 * HOUR + 30 * MIN
  const { home } = mkPlanHome({ limits: [
    { kind: 'weekly_all', percent: 40, resets: reset }, { kind: 'weekly_scoped', percent: 88, resets: reset, model: 'Fable' },
    { kind: 'session', percent: 100, resets: reset }
  ] })
  const l = await start(home, {}, { colorScheme: null })
  const { win } = l
  try {
    const cl = claude(win)
    await expect(cl.locator('.quota-pct')).toHaveText(['60%', '12%', '0%'])
    await expect(cl.locator('.stat-plan')).toHaveCount(0)
    await expect(cl.locator('.k')).toHaveText('CLAUDE CODE')
    const want = {
      light: { arc: 'rgb(217, 119, 87)', text: 'rgb(55, 53, 47)' },
      dark: { arc: 'rgb(232, 145, 111)', text: 'rgb(230, 230, 229)' }
    }
    for (const mode of ['light', 'dark'] as const) {
      await win.evaluate((m) => window.agentshed.setMode(m), mode)
      await expect.poll(() => win.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(mode === 'dark')
      const read = await cl.evaluate((el) => ({
        arc: [...el.querySelectorAll('.quota-arc')].map((n) => getComputedStyle(n).stroke),
        text: [...el.querySelectorAll('.quota-pct')].map((n) => getComputedStyle(n).fill),
        track: [...el.querySelectorAll('.quota-track')].map((n) => getComputedStyle(n).stroke),
        line: getComputedStyle(el).borderTopColor,
        page: getComputedStyle(document.body).color
      }))
      expect(read, mode).toEqual({
        arc: Array(3).fill(want[mode].arc), text: Array(3).fill(want[mode].text), track: Array(3).fill(read.line), line: read.line,
        page: want[mode].text
      })
      // The used-up ring's arc, once its sweep ends, is offset by the whole circumference (2 * pi * 12), so the track shows alone
      await expect.poll(() => cl.locator('.quota-arc').nth(2).evaluate((n) => getComputedStyle(n).strokeDashoffset), mode).toBe('75.4px')
      expect(Math.abs((await baseline(cl.locator('.quota > .quota-reset'))) - (await baseline(cl.locator('.s')))), mode).toBeLessThan(0.5)
    }
    expect(l.errors).toEqual([])
  } finally {
    await closeApp(l.app)
    rmSync(home, { recursive: true, force: true })
    rmSync(l.userData, { recursive: true, force: true })
  }
})

// plan-usage::REQ-010/AC-01 across a real relaunch, the failure mode of a reading older than its window's reset, and the
// failure mode on the account's e-mail and organisation for the saved copy.
test('a relaunch shows the saved plan usage before its first scan, measured against the present clock, and the copy holds none of the account', async () => {
  const t0 = Date.now()
  const { home, write } = mkPlanHome({ plan: 'Ultra', limits: [
    { kind: 'weekly_all', percent: 40, resets: t0 + 20_000 },
    { kind: 'weekly_scoped', percent: 73, resets: t0 + 6 * DAY + 3 * HOUR + 30 * MIN, model: 'Fable' }
  ] })
  const userData = makeUserData()
  let app: ElectronApplication | undefined
  try {
    let l = await start(home, {}, { userData })
    app = l.app
    await expect(claude(l.win).locator('.quota-pct').nth(1)).toHaveText('27%')
    await closeApp(app)
    app = undefined
    const saved = readFileSync(join(userData, 'display-cache.json'), 'utf8')
    expect(saved).toContain('Ultra')
    for (const leak of [EMAIL, ORG, ACCOUNT]) expect(saved).not.toContain(leak)

    // The first window's reset passes while the app is closed, and Claude Code's file comes to hold no plan usage, so that
    // the read ahead of the scan has none for it and what shows is the saved copy (REQ-009/AC-03 keeps a side it read
    // none for as shown)
    await expect.poll(() => Date.now() > t0 + 20_000, { timeout: 30_000 }).toBe(true)
    write({})
    l = await start(home, { AGENTSHED_SCAN_DELAY_MS: '20000' }, { userData })
    app = l.app
    const cl = claude(l.win)
    await expect(cl.locator('.quota-pct')).toHaveText(['100%', '27%'])
    await expect(cl.locator('.quota-w .quota-reset')).toHaveText(['Not started', '6d 3h'])
    await expect(cl.locator('.stat-plan')).toHaveText('Ultra')
    expect(await l.win.locator('.startup-display-hint').getAttribute('data-state'), 'the first scan is still held').not.toBe('ready')
    expect(l.errors).toEqual([])
  } finally {
    if (app) await closeApp(app).catch(() => {})
    rmSync(home, { recursive: true, force: true })
    rmSync(userData, { recursive: true, force: true })
  }
})

// plan-usage::REQ-009/AC-03: plan usage is read on its own ahead of the scan, so a relaunch shows what the agents record
// now while the first scan is still held, on both sides that read it.
test('a relaunch shows the plan usage the agents record now while its first scan is still held', async () => {
  const now = Date.now()
  const codexLimits = (primary: number): CodexLimits =>
    ({ plan: 'prolite', primary: [primary, now + 2 * HOUR + 30 * MIN + 45_000], secondary: [73, now + 6 * DAY + 3 * HOUR + 30 * MIN] })
  const claudeReading = (percent: number): Reading =>
    ({ plan: 'Max', limits: [{ kind: 'weekly_all', percent, resets: now + 6 * DAY + 3 * HOUR + 30 * MIN }] })
  const { home, write } = mkPlanHome(claudeReading(40))
  mkCodexRollout(home, [[now - 3 * MIN, codexLimits(40)]])
  const userData = makeUserData()
  let app: ElectronApplication | undefined
  try {
    let l = await start(home, {}, { userData })
    app = l.app
    await expect(claude(l.win).locator('.quota-pct')).toHaveText(['60%'])
    await expect(card(l.win, 'codex').locator('.quota-pct')).toHaveText(['60%', '27%'])
    await closeApp(app)
    app = undefined

    // Both agents record again while the app is closed
    write(claudeReading(85))
    mkCodexRollout(home, [[now - 3 * MIN, codexLimits(40)], [now - MIN, codexLimits(90)]])
    l = await start(home, { AGENTSHED_SCAN_DELAY_MS: '20000' }, { userData })
    app = l.app
    await expect(claude(l.win).locator('.quota-pct')).toHaveText(['15%'])
    await expect(card(l.win, 'codex').locator('.quota-pct')).toHaveText(['10%', '27%'])
    expect(await l.win.locator('.startup-display-hint').getAttribute('data-state'), 'the first scan is still held').not.toBe('ready')
    expect(l.errors).toEqual([])
  } finally {
    if (app) await closeApp(app).catch(() => {})
    rmSync(home, { recursive: true, force: true })
    rmSync(userData, { recursive: true, force: true })
  }
})

// plan-usage::REQ-010/AC-02 and REQ-008/AC-03, in one launch: the skeleton under a held first scan, then the rings it
// fills in drawn under the system's reduce-motion setting.
test('the skeleton holds two ring placeholders on Claude Code and one on Codex with the cards\' height, and under reduced motion the rings keep still', async () => {
  const reset = Date.now() + 6 * DAY + 3 * HOUR + 30 * MIN
  const { home } = mkPlanHome({ plan: 'Ultra', limits: [{ kind: 'weekly_all', percent: 40, resets: reset }, { kind: 'weekly_scoped', percent: 73, resets: reset, model: 'Fable' }] })
  const l = await start(home, { AGENTSHED_SCAN_DELAY_MS: '3000' })
  const { win } = l
  try {
    await win.emulateMedia({ reducedMotion: 'reduce' })
    await expect(win.locator('.pane-head .stats .stat')).toHaveCount(4)
    // Read at one moment, so every count is the skeleton's
    const skeleton = await win.evaluate(() => {
      const cards = [...document.querySelectorAll('.pane-head .stats .stat')]
      return {
        sk: document.querySelectorAll('.sk-page').length,
        rings: cards.map((c) => c.querySelectorAll('.quota-ring .sk-ph').length),
        round: [...document.querySelectorAll('.quota-ring .sk-ph')].map((p) => getComputedStyle(p).borderRadius),
        lines: cards.map((c) => c.querySelectorAll('.quota > .quota-reset .sk-ph').length)
      }
    })
    expect(skeleton).toEqual({ sk: 1, rings: [2, 1, 0, 0], round: Array(3).fill('50%'), lines: [1, 1, 0, 0] })
    const before = await naturalHeights(win)

    await expect(claude(win).locator('.quota-pct')).toHaveText(['60%', '27%'])
    expect(await naturalHeights(win)).toEqual(before)

    // Under reduce motion: no sweep from full, and no transition to move an arc
    expect(await cssAnimations(claude(win).locator('.quota'), true)).toEqual([])
    expect(await claude(win).locator('.quota-arc').evaluateAll((arcs) => arcs.map((a) => getComputedStyle(a).transitionProperty)))
      .toEqual(['none', 'none'])
    expect(l.errors).toEqual([])
  } finally {
    await closeApp(l.app)
    rmSync(home, { recursive: true, force: true })
    rmSync(l.userData, { recursive: true, force: true })
  }
})

// ── Codex's usage from OpenAI (plan-usage::REQ-011, REQ-012, REQ-013) ──
// OpenAI is a local stand-in the seams AGENTSHED_CODEX_USAGE_URL and AGENTSHED_CODEX_TOKEN_URL point the app at. Its
// reply has the key set of a live reply to Agentshed's own request (2026-12-10; reply.test.ts names them); auth.json has
// Codex's own shape (`openai/codex` at `e03a0405`, AuthDotJson and TokenData), token values made up. The rules of the
// read, the refresh and the write-back are unit-tested (codex-usage/*.test.ts); these cases prove the wiring through
// Electron's network stack, the main process's pick and the window. Not covered: the system's proxy settings.

interface Seen { method: string; path: string; headers: Record<string, string | string[] | undefined>; body: string }
type Answer = { status: number; body: unknown }

/** A stand-in for OpenAI's usage and token endpoints: what it was sent, in order, and what it answers each */
async function standIn(answers: { usage: () => Answer; token?: () => Answer | Promise<Answer> }): Promise<{ env: Record<string, string>; seen: Seen[]; close: () => Promise<void> }> {
  const seen: Seen[] = []
  const server = createServer((req, res) => {
    let body = ''
    req.setEncoding('utf8')
    req.on('data', (c: string) => { body += c })
    req.on('end', () => {
      seen.push({ method: req.method ?? '', path: req.url ?? '', headers: req.headers, body })
      void Promise.resolve(req.url === '/oauth/token' ? (answers.token ?? (() => ({ status: 500, body: '' })))() : answers.usage()).then((a) => {
        res.writeHead(a.status, { 'Content-Type': 'application/json' })
        res.end(typeof a.body === 'string' ? a.body : JSON.stringify(a.body))
      })
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    env: { AGENTSHED_CODEX_USAGE_URL: `http://127.0.0.1:${port}/backend-api/wham/usage`, AGENTSHED_CODEX_TOKEN_URL: `http://127.0.0.1:${port}/oauth/token` },
    seen,
    close: () => new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

const jwt = (exp: number): string => `eyJhbGciOiJSUzI1NiJ9.${Buffer.from(JSON.stringify({ exp, sub: 'e2e' })).toString('base64url')}.c2ln`
/** A token good for ten more days, and one expiring in a minute (plan-usage::REQ-012/AC-01) */
const FRESH = jwt(Math.floor(Date.now() / 1000) + 240 * 3600)
const RENEWED = jwt(Math.floor(Date.now() / 1000) + 240 * 3600 + 1)
const EXPIRING = jwt(Math.floor(Date.now() / 1000) + 60)

function writeAuth(home: string, access: string): string {
  const text = JSON.stringify({
    auth_mode: 'chatgpt', OPENAI_API_KEY: null,
    tokens: { id_token: 'id-e2e', access_token: access, refresh_token: 'refresh-e2e', account_id: 'acct-e2e' },
    last_refresh: '2026-12-01T08:00:00.123456Z'
  }, null, 2)
  writeFileSync(join(home, '.codex', 'auth.json'), text, { mode: 0o600 })
  return text
}

/** OpenAI's reply: a 5-hour window a quarter used, under the Plus plan, with the account's e-mail beside it */
const usageReply = (): Answer => ({
  status: 200,
  body: {
    user_id: 'user-e2e', account_id: 'acct-e2e', email: EMAIL, plan_type: 'plus',
    rate_limit: { allowed: true, limit_reached: false, primary_window: { used_percent: 25, limit_window_seconds: 18000, reset_at: Math.floor((Date.now() + 2 * HOUR + 30 * MIN) / 1000), reset_after_seconds: 9000 }, secondary_window: null },
    code_review_rate_limit: null, additional_rate_limits: [], model_usage: {}, credits: { has_credits: false, balance: '0' },
    spend_control: null, rate_limit_reached_type: null, promo: null, rate_limit_reset_credits: null
  }
})

/** Codex's own record, older than OpenAI's reading: 60% and 27% left under Pro 100 */
function codexRecord(home: string): void {
  const now = Date.now()
  mkCodexRollout(home, [[now - 10 * MIN, { plan: 'prolite', primary: [40, now + 2 * HOUR], secondary: [73, now + 6 * DAY] }]])
}

const lastTipLine = async (win: Page): Promise<string | undefined> =>
  (await card(win, 'codex').locator('.quota-w').first().getAttribute('title'))?.split('\n').at(-1)

// plan-usage::REQ-011/AC-01 (wiring), AC-02, AC-03, AC-05, REQ-001/AC-04 and AC-05 (wiring), REQ-007/AC-01 (the source)
test('the Codex card shows OpenAI\'s reading over its older record, read with Codex\'s sign-in and Agentshed\'s own headers', async () => {
  const { home } = mkPlanHome({})
  codexRecord(home)
  writeAuth(home, FRESH)
  const openai = await standIn({ usage: usageReply })
  const l = await start(home, openai.env)
  const { win } = l
  try {
    const cx = card(win, 'codex')
    await expect(cx.locator('.quota-pct')).toHaveText(['75%'])
    await expect(cx.locator('.k .stat-plan')).toHaveText('Plus')
    expect(await lastTipLine(win)).toMatch(/^Read from OpenAI (just now|1 min ago)$/)
    expect(openai.seen).toHaveLength(1)
    const [read] = openai.seen
    expect([read.method, read.path]).toEqual(['GET', '/backend-api/wham/usage'])
    expect(read.headers['authorization']).toBe(`Bearer ${FRESH}`)
    expect(read.headers['chatgpt-account-id']).toBe('acct-e2e')
    expect(read.headers['accept']).toBe('application/json')
    expect(read.headers['user-agent']).toMatch(/^Agentshed\/\d+\.\d+\.\d+$/)
    // Nothing of the account reaches the window or the log, and no token the log (plan-usage::REQ-011/AC-05)
    expect(await win.locator('body').innerText()).not.toContain(EMAIL)
    expect(l.stderr.join('')).not.toMatch(new RegExp(`${EMAIL}|user-e2e|refresh-e2e|${FRESH.split('.')[1]}`))
    expect(l.errors).toEqual([])
  } finally {
    await closeApp(l.app)
    await openai.close()
    rmSync(home, { recursive: true, force: true })
    rmSync(l.userData, { recursive: true, force: true })
  }
})

// plan-usage::REQ-013/AC-01, AC-03 (wiring)
test('with the setting off no request is made while scans run; turned on in Settings, the next scan reads', async () => {
  const { home } = mkPlanHome({})
  codexRecord(home)
  writeAuth(home, FRESH)
  const openai = await standIn({ usage: usageReply })
  const userData = makeUserData()
  writeFileSync(join(userData, 'prefs.json'), JSON.stringify({ theme: 'purple', language: 'en', mode: 'light', trendSpan: 30, autoCheckUpdates: false, codexUsageOnline: false }))
  const l = await start(home, { ...openai.env, AGENTSHED_RESCAN_MS: '300' }, { userData })
  const { win } = l
  try {
    const cx = card(win, 'codex')
    await expect(cx.locator('.quota-pct')).toHaveText(['60%', '27%'])
    // Several rescans go by
    await win.waitForTimeout(1500)
    expect(openai.seen).toEqual([])

    await win.locator('.ri.set').click()
    const field = win.getByTestId('plan-usage-field')
    await expect(field.locator('.flabel')).toHaveText(['Refresh Claude Code usage in the background', 'Read Codex usage from OpenAI'])
    await expect(win.getByTestId('plan-usage-foot')).toHaveText('Claude Code: runs its own usage command after you have used it; this uses none of your plan.\nCodex: uses its sign-in on this computer, and renews it as Codex does when it expires.', { useInnerText: true })
    // The section stands after the appearance section and before the updates section
    // As written in the dictionary: the headings are uppercase by style alone
    const order = await win.locator('.settings-sec-t').allTextContents()
    expect(order.slice(order.indexOf('Appearance'), order.indexOf('Appearance') + 3)).toEqual(['Appearance', 'Plan usage', 'Updates'])
    const seg = win.getByTestId('codex-usage-seg')
    await expect(seg.getByRole('radio')).toHaveText(['On', 'Off'])
    await expect(seg.locator('[data-usage-option="off"]')).toHaveAttribute('aria-checked', 'true')
    await seg.locator('[data-usage-option="on"]').click()
    await expect(seg.locator('[data-usage-option="on"]')).toHaveAttribute('aria-checked', 'true')
    await expect.poll(() => openai.seen.length).toBe(1)
    expect((JSON.parse(readFileSync(join(userData, 'prefs.json'), 'utf8')) as { codexUsageOnline: unknown }).codexUsageOnline).toBe(true)

    await win.locator('.rail .ri').first().click()
    await expect(card(win, 'codex').locator('.quota-pct')).toHaveText(['75%'])
    expect(l.errors).toEqual([])
  } finally {
    await closeApp(l.app)
    await openai.close()
    rmSync(home, { recursive: true, force: true })
    rmSync(userData, { recursive: true, force: true })
  }
})

// plan-usage::REQ-012/AC-01, AC-02, AC-04 (wiring through the engine module and Electron's network stack)
test('an expiring sign-in is renewed first, written back to auth.json as Codex writes it, and the read made with the new token', async () => {
  const { home } = mkPlanHome({})
  codexRecord(home)
  writeAuth(home, EXPIRING)
  const openai = await standIn({ usage: usageReply, token: () => ({ status: 200, body: { id_token: 'id-renewed', access_token: RENEWED, refresh_token: 'refresh-renewed' } }) })
  const l = await start(home, openai.env)
  const { win } = l
  try {
    await expect(card(win, 'codex').locator('.quota-pct')).toHaveText(['75%'])
    expect(openai.seen.map((s) => [s.method, s.path])).toEqual([['POST', '/oauth/token'], ['GET', '/backend-api/wham/usage']])
    expect(JSON.parse(openai.seen[0].body)).toEqual({ grant_type: 'refresh_token', client_id: 'app_EMoamEEZ73f0CkXaXp7hrann', refresh_token: 'refresh-e2e', refresh_reason: 'proactive_expiry' })
    expect(openai.seen[1].headers['authorization']).toBe(`Bearer ${RENEWED}`)
    const file = join(home, '.codex', 'auth.json')
    const doc = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    expect(doc['tokens']).toEqual({ id_token: 'id-renewed', access_token: RENEWED, refresh_token: 'refresh-renewed', account_id: 'acct-e2e' })
    expect([doc['auth_mode'], doc['OPENAI_API_KEY']]).toEqual(['chatgpt', null])
    expect(Date.now() - Date.parse(String(doc['last_refresh']))).toBeLessThan(5 * MIN)
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(readdirSync(join(home, '.codex')).filter((n) => n.startsWith('auth')).sort()).toEqual(['auth.json', 'auth.lock'])
    expect(l.stderr.join('')).not.toMatch(/refresh-e2e|refresh-renewed|id-renewed/)
    expect(l.errors).toEqual([])
  } finally {
    await closeApp(l.app)
    await openai.close()
    rmSync(home, { recursive: true, force: true })
    rmSync(l.userData, { recursive: true, force: true })
  }
})

// plan-usage::REQ-012/AC-03, REQ-007/AC-04 (wiring to the window)
test('a sign-in OpenAI refuses for good is not read with, auth.json is left alone, and each Codex ring asks to sign in again, until Agentshed is launched again', async () => {
  const { home } = mkPlanHome({})
  codexRecord(home)
  const before = writeAuth(home, EXPIRING)
  const openai = await standIn({ usage: usageReply, token: () => ({ status: 400, body: { error: 'invalid_grant', error_description: 'refresh token reused' } }) })
  const l = await start(home, openai.env)
  const { win } = l
  try {
    const cx = card(win, 'codex')
    await expect(cx.locator('.quota-pct')).toHaveText(['60%', '27%'])
    await expect.poll(() => lastTipLine(win)).toBe('Sign in to Codex again to read its usage from OpenAI')
    expect(await cx.locator('.quota-w').nth(1).getAttribute('title')).toMatch(/\nSign in to Codex again to read its usage from OpenAI$/)
    expect(openai.seen.map((s) => s.method)).toEqual(['POST'])
    expect(readFileSync(join(home, '.codex', 'auth.json'), 'utf8')).toBe(before)
    expect(l.errors).toEqual([])
    // The hold lasts while Agentshed runs: launched again with the same auth.json, it tries the refresh once more
    await closeApp(l.app)
    const again = await start(home, openai.env, { userData: l.userData })
    l.app = again.app
    await expect.poll(() => openai.seen.map((s) => s.method)).toEqual(['POST', 'POST'])
    await expect.poll(() => lastTipLine(again.win)).toBe('Sign in to Codex again to read its usage from OpenAI')
  } finally {
    await closeApp(l.app)
    await openai.close()
    rmSync(home, { recursive: true, force: true })
    rmSync(l.userData, { recursive: true, force: true })
  }
})

// plan-usage::REQ-001/AC-05 (wiring): the scan's read ahead (REQ-009/AC-03) and the launch's restored copy (REQ-010/AC-01)
// both go through the pick, so neither lays Codex's older record over OpenAI's reading
test('OpenAI\'s reading stays over the older record through every rescan, and a relaunch that reads nothing keeps it', async () => {
  const { home } = mkPlanHome({})
  codexRecord(home)
  writeAuth(home, FRESH)
  const openai = await standIn({ usage: usageReply })
  const userData = makeUserData()
  let app: ElectronApplication | undefined
  try {
    let l = await start(home, { ...openai.env, AGENTSHED_RESCAN_MS: '300' }, { userData })
    app = l.app
    await expect(card(l.win, 'codex').locator('.quota-pct')).toHaveText(['75%'])
    // From here on, any frame showing the record's rings is caught, however briefly it shows
    await l.win.evaluate(() => {
      const w = window as unknown as { recordShown: boolean }
      w.recordShown = false
      new MutationObserver(() => {
        const pcts = [...document.querySelectorAll('.pane-head .stats .stat.side-codex .quota-pct')].map((e) => e.textContent)
        if (pcts.includes('60%')) w.recordShown = true
      }).observe(document.body, { subtree: true, childList: true, characterData: true })
    })
    // Rescans every 300 ms within the minute of the throttle: each reads the record ahead of its scan, and none reads OpenAI
    await l.win.waitForTimeout(2000)
    expect(openai.seen).toHaveLength(1)
    expect(await l.win.evaluate(() => (window as unknown as { recordShown: boolean }).recordShown)).toBe(false)
    await expect(card(l.win, 'codex').locator('.quota-pct')).toHaveText(['75%'])
    await closeApp(app)
    app = undefined

    // Relaunched with the read off: only the restored copy can hold OpenAI's reading, and the scan's record is older
    writeFileSync(join(userData, 'prefs.json'), JSON.stringify({ theme: 'purple', language: 'en', mode: 'light', trendSpan: 30, autoCheckUpdates: false, codexUsageOnline: false }))
    l = await start(home, openai.env, { userData })
    app = l.app
    await expect(l.win.locator('.startup-display-hint')).toHaveAttribute('data-state', 'ready')
    await expect(card(l.win, 'codex').locator('.quota-pct')).toHaveText(['75%'])
    await expect(card(l.win, 'codex').locator('.k .stat-plan')).toHaveText('Plus')
    expect(openai.seen).toHaveLength(1)
    expect(l.errors).toEqual([])
  } finally {
    if (app) await closeApp(app).catch(() => {})
    await openai.close()
    rmSync(home, { recursive: true, force: true })
    rmSync(userData, { recursive: true, force: true })
  }
})

// plan-usage::REQ-012/AC-05 (wiring): the quit waits for the refresh under way and its write-back
test('quitting while a refresh is under way waits for its tokens to be written back to auth.json', async () => {
  const { home } = mkPlanHome({})
  codexRecord(home)
  writeAuth(home, EXPIRING)
  let answer: (a: Answer) => void = () => undefined
  const openai = await standIn({ usage: usageReply, token: () => new Promise<Answer>((resolve) => { answer = resolve }) })
  const l = await start(home, openai.env)
  try {
    await expect.poll(() => openai.seen.map((s) => s.method)).toEqual(['POST'])
    // The token endpoint answers a second after the quit begins
    setTimeout(() => { answer({ status: 200, body: { access_token: RENEWED, refresh_token: 'refresh-renewed' } }) }, 1000)
    await closeApp(l.app)
    const doc = JSON.parse(readFileSync(join(home, '.codex', 'auth.json'), 'utf8')) as { tokens: Record<string, unknown> }
    expect(doc.tokens).toMatchObject({ access_token: RENEWED, refresh_token: 'refresh-renewed' })
  } finally {
    await openai.close()
    rmSync(home, { recursive: true, force: true })
    rmSync(l.userData, { recursive: true, force: true })
  }
})

// plan-usage::REQ-013/AC-02 with i18n's failure mode "The other preferences fail the same way": a preference file that
// cannot be read reads the setting off and cannot be saved
test('the setting that cannot be saved says so with its own toast, and is in effect for the run', async () => {
  test.skip(process.getuid?.() === 0, 'a mode does not hold back root')
  const { home } = mkPlanHome({})
  codexRecord(home)
  writeAuth(home, FRESH)
  const openai = await standIn({ usage: usageReply })
  const userData = makeUserData()
  const file = join(userData, 'prefs.json')
  writeFileSync(file, JSON.stringify({ theme: 'purple', language: 'en', mode: 'light', trendSpan: 30, autoCheckUpdates: false, codexUsageOnline: true }))
  chmodSync(file, 0o000)
  const l = await start(home, { ...openai.env, AGENTSHED_RESCAN_MS: '300' }, { userData })
  const { win } = l
  try {
    await win.locator('.ri.set').click()
    const seg = win.getByTestId('codex-usage-seg')
    await expect(seg.locator('[data-usage-option="off"]')).toHaveAttribute('aria-checked', 'true')
    // Rescans run every 300 ms, and none reads while the setting is off
    await win.waitForTimeout(1000)
    expect(openai.seen).toEqual([])
    await seg.locator('[data-usage-option="on"]').click()
    await expect(win.locator('.toast.err')).toHaveText('Couldn’t save the setting for reading Codex usage from OpenAI. It stays in effect until the app restarts, then goes back.')
    await expect(seg.locator('[data-usage-option="on"]')).toHaveAttribute('aria-checked', 'true')
    await expect.poll(() => openai.seen.length).toBe(1)

    const other = win.getByTestId('claude-usage-seg')
    await expect(other.locator('[data-usage-option="off"]')).toHaveAttribute('aria-checked', 'true')
    await other.locator('[data-usage-option="on"]').click()
    await expect(win.locator('.toast.err', { hasText: 'Claude Code' })).toHaveText('Couldn’t save the setting for refreshing Claude Code usage in the background. It stays in effect until the app restarts, then goes back.')
    await expect(other.locator('[data-usage-option="on"]')).toHaveAttribute('aria-checked', 'true')
  } finally {
    await closeApp(l.app)
    chmodSync(file, 0o644)
    await openai.close()
    rmSync(home, { recursive: true, force: true })
    rmSync(userData, { recursive: true, force: true })
  }
})

/**
 * A stand-in for Claude Code's command over a home whose Claude Code reading is ten minutes old with use a minute ago:
 * it notes its arguments and directory, waits `seconds`, then records 88% left as of the fixture's writing.
 */
function refreshHome(seconds = 0): { home: string; env: Record<string, string>; runs: () => string[]; recorded: () => boolean } {
  const reset = Date.now() + 6 * DAY + 3 * HOUR + 30 * MIN
  const reading = (percent: number, age: number): Reading => ({ plan: 'Max (20x)', age, limits: [{ kind: 'weekly_all', percent, resets: reset }] })
  const { home, write } = mkPlanHome(reading(12, 0))
  const config = join(home, '.claude.json')
  const next = readFileSync(config, 'utf8')
  writeFileSync(join(home, 'next.json'), next)
  write(reading(5, 10 * MIN))
  claudeSession(home, join(home, 'proj-a'), 'refresh', ['how much is left'], 0, () => new Date(Date.now() - MIN))
  const command = join(home, 'claude-stand-in')
  writeFileSync(command, `#!/bin/sh\necho "$*" >> '${home}/runs'\npwd >> '${home}/runs'\nsleep ${seconds}\ncp '${home}/next.json' '${config}'\n`, { mode: 0o755 })
  return {
    home, env: { AGENTSHED_CLAUDE_COMMAND: command, AGENTSHED_FOCUS_RESCAN_MS: '3600000' },
    runs: () => existsSync(join(home, 'runs')) ? readFileSync(join(home, 'runs'), 'utf8').trimEnd().split('\n') : [],
    recorded: () => readFileSync(config, 'utf8') === next
  }
}

// plan-usage::REQ-014/AC-01 (wiring of the scan's activity and reading), AC-03 (wiring), AC-06. The launch's scan is the
// only one: the timed rescan is five minutes away and the focus one an hour
test('after use, Claude Code\'s usage command runs in the settings directory and the card shows what it recorded without another scan', async () => {
  const f = refreshHome(1)
  const l = await start(f.home, f.env)
  try {
    const pct = claude(l.win).locator('.quota-pct')
    await expect(pct).toHaveText(['95%'])
    await expect(pct).toHaveText(['88%'])
    expect(f.runs()).toEqual(['-p /usage --output-format json --safe-mode --no-session-persistence --setting-sources user', realpathSync(l.userData)])
    expect(l.errors).toEqual([])
  } finally {
    await closeApp(l.app)
    rmSync(f.home, { recursive: true, force: true })
    rmSync(l.userData, { recursive: true, force: true })
  }
})

// plan-usage::REQ-014/AC-06 (the scan under way). Every scan stays open for 3 s after reading the record, and the next
// begins at once: the one after the launch's reads the old record, then the command ends within it
test('a scan that read the record before the usage command wrote it does not put the old reading back', async () => {
  const f = refreshHome(1.5)
  const l = await start(f.home, { ...f.env, AGENTSHED_SCAN_END_DELAY_MS: '3000', AGENTSHED_RESCAN_MS: '100' })
  const { win } = l
  try {
    const pct = claude(win).locator('.quota-pct')
    await expect(pct).toHaveText(['95%'])
    await win.evaluate(() => {
      const seen: string[] = []
      Object.assign(window, { seen })
      const note = (): void => {
        const text = document.querySelector('.pane-head .stats .stat.side-claude .quota-pct')?.textContent ?? 'none'
        if (seen.at(-1) !== text) seen.push(text)
      }
      note()
      new MutationObserver(note).observe(document.body, { subtree: true, childList: true, characterData: true })
    })
    await expect(pct).toHaveText(['88%'], { timeout: 10_000 })
    // Past the end of the scan under way and of the one after it
    await win.waitForTimeout(6500)
    expect(await win.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual(['95%', '88%'])
    expect(l.errors).toEqual([])
  } finally {
    await closeApp(l.app)
    rmSync(f.home, { recursive: true, force: true })
    rmSync(l.userData, { recursive: true, force: true })
  }
})

// plan-usage::REQ-013/AC-04 (wiring)
test('with its setting off Claude Code\'s command is not run while scans go on; turned on in Settings, the next scan runs it', async () => {
  const f = refreshHome()
  const userData = makeUserData()
  writeFileSync(join(userData, 'prefs.json'), JSON.stringify({ language: 'en', mode: 'light', claudeUsageRefresh: false }))
  const l = await start(f.home, { ...f.env, AGENTSHED_RESCAN_MS: '300' }, { userData })
  const { win } = l
  try {
    await expect(claude(win).locator('.quota-pct')).toHaveText(['95%'])
    await win.waitForTimeout(1500)
    expect(f.runs()).toEqual([])
    await win.locator('.ri.set').click()
    const seg = win.getByTestId('claude-usage-seg')
    await expect(seg.locator('[data-usage-option="off"]')).toHaveAttribute('aria-checked', 'true')
    await seg.locator('[data-usage-option="on"]').click()
    await expect.poll(() => f.runs().length).toBe(2)
    await win.locator('.rail .ri').first().click()
    await expect(claude(win).locator('.quota-pct')).toHaveText(['88%'])
    expect((JSON.parse(readFileSync(join(userData, 'prefs.json'), 'utf8')) as { claudeUsageRefresh: unknown }).claudeUsageRefresh).toBe(true)
    expect(l.errors).toEqual([])
  } finally {
    await closeApp(l.app)
    rmSync(f.home, { recursive: true, force: true })
    rmSync(userData, { recursive: true, force: true })
  }
})

// plan-usage::REQ-014/AC-03 (the quit)
test('quitting neither waits for a usage command under way nor stops it', async () => {
  const f = refreshHome(4)
  const l = await start(f.home, f.env)
  try {
    await expect.poll(() => f.runs().length).toBe(2)
    // The process's own exit: Playwright's close also waits for the app's output pipes, which on Linux close only with the
    // command's end
    const exited = new Promise((resolve) => { l.app.process().once('exit', resolve) })
    const closing = closeApp(l.app)
    await exited
    expect(f.recorded()).toBe(false)
    await closing
    await expect.poll(() => f.recorded(), { timeout: 10_000 }).toBe(true)
  } finally {
    await closeApp(l.app).catch(() => {})
    rmSync(f.home, { recursive: true, force: true })
    rmSync(l.userData, { recursive: true, force: true })
  }
})
