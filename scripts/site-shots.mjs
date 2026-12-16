#!/usr/bin/env node
// Takes the website's twelve screenshots from a built app over a made-up home: six views, in English and in Chinese. The
// command `pnpm site:assets --shots <directory>` then sends them to the website repository (docs/ops/site-assets.md).
//
//   pnpm site:shots --out <directory> [view ...]
//
// The package script builds the app first, so the cuts are never an earlier build's. With views named, only those are
// taken, each in both languages, and the directory's other files stay. macOS only: the project page shows the home's path,
// so the home is made at a short one, /Users/Shared/demo, which must not exist and is removed at the end.
//
// What each cut holds is set by the website repository's spec (aloong-planet-home agentshed-site::REQ-005). Here each view
// gets the window size in which its pane fits the cut and the point the cut starts at. Both follow the app's layout, so
// after a change of these views look at all twelve: the bottom edge must fall between two rows and the right edge must
// show the pane whole. Nothing here can tell that it does not.
/* global document -- the functions given to win.evaluate run in the app's page */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeSiteHome } from './lib/site-shots-home.mjs'
import { SHOT_SIZE, VIEWS } from './site-assets.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const HOME = '/Users/Shared/demo'
const SYSTEM_LANGUAGE = { en: 'en-US', zh: 'zh-CN' }
const SCALE = 2

export function parseArgs(argv) {
  const options = { out: undefined, views: [] }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--out') options.out = argv[++i]
    else if (VIEWS.includes(arg)) options.views.push(arg)
    else throw new Error(arg.startsWith('-') ? `unknown option ${arg}` : `${arg} is not a view: ${VIEWS.join(', ')}`)
  }
  if (options.out === undefined) throw new Error('--out <directory> is required: where the screenshots go')
  if (options.views.length === 0) options.views = [...VIEWS]
  return options
}

/** Starts the built app over `home` and takes the views in one language */
async function capture({ home, out, views, lang }) {
  const { _electron: electron } = await import('@playwright/test')
  const T = (en, zh) => (lang === 'en' ? en : zh)
  const userData = mkdtempSync(join(tmpdir(), 'agentshed-site-shots-'))
  let app
  try {
    app = await electron.launch({
      cwd: root,
      args: ['.', `--user-data-dir=${userData}`],
      env: {
        ...process.env,
        NODE_ENV: 'production',
        AGENTSHED_HOME_OVERRIDE: home,
        AGENTSHED_NO_FOREGROUND: '1',
        AGENTSHED_SYSTEM_LANGUAGES: SYSTEM_LANGUAGE[lang]
      }
    })
    const win = await app.firstWindow()
    const cdp = await win.context().newCDPSession(win)
    // The page's size is set here, whatever size the window got
    const size = async (width, height) => {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: SCALE, mobile: false })
      await win.waitForTimeout(500)
    }
    const shot = async (view, x, y) => {
      await win.evaluate(() => document.fonts.ready)
      await win.mouse.move(0, 0) // no row is drawn hovered
      await win.waitForTimeout(700)
      // A clip of 517.5pt is rounded down to 1034 pixels, so a whole point more is taken and the extra row cut off below
      const { data } = await cdp.send('Page.captureScreenshot', {
        format: 'png',
        clip: { x, y, width: SHOT_SIZE.width / SCALE, height: Math.ceil(SHOT_SIZE.height / SCALE), scale: 1 }
      })
      const png = await app.evaluate(
        ({ nativeImage }, { data, width, height }) =>
          nativeImage.createFromBuffer(Buffer.from(data, 'base64')).crop({ x: 0, y: 0, width, height }).toPNG().toString('base64'),
        { data, ...SHOT_SIZE }
      )
      writeFileSync(join(out, `${view}-${lang}.png`), Buffer.from(png, 'base64'))
      console.log(`${view}-${lang}.png`)
    }
    const rail = (i) => win.locator('.rail .ri').nth(i).click()
    const tab = (name) => win.locator('.pane-head .tabs .tab', { hasText: name }).click()
    const topOf = async (selector) => (await win.locator(selector).first().boundingBox()).y
    const openProject = async () => {
      await rail(1)
      await win.locator('.side .row', { hasText: 'notes-app' }).first().click()
    }
    // The cuts start here: past the rail (48pt), or past the rail and the side list (320pt)
    const AGENTS_X = 56, PROJECT_X = 320

    const take = {
      overview: async () => {
        await size(984, 800)
        await tab('Skills')
        await win.locator('.pane-body').getByText('accessibility-check').first().waitFor()
        await shot('overview', AGENTS_X, (await topOf('.pane-head .stats')) - 11)
      },
      tokens: async () => {
        await size(984, 1200)
        await tab('Token')
        await shot('tokens', AGENTS_X, await topOf('.pane-body'))
      },
      memory: async () => {
        await size(984, 800)
        await tab('Memory')
        await win.locator('.pane-body .it.row-btn', { hasText: 'notes-app' }).first().click()
        await win.locator('.pane-body').getByText('release-flow.md').first().click()
        await win.locator('.d-title').waitFor()
        await win.waitForTimeout(600) // the drawer slides in
        await shot('memory', 64, 0) // the drawer ends at the window's edge, 984pt
        await win.keyboard.press('Escape')
      },
      project: async () => {
        await openProject()
        await size(1240, 1400) // tall enough for the list, so that no scroll bar shows
        await tab('Skills')
        await win.locator('.pane-body').getByText('offline-sync').first().waitFor()
        await shot('project', PROJECT_X, 0)
      },
      session: async () => {
        await openProject()
        await size(1240, 800)
        await tab(T('Sessions', '会话'))
        await win.locator('.pane-body .card .se', { hasText: T('Make Markdown headings', '让 Markdown 的各级标题') }).first().click()
        await win.locator('.qlist .q').first().click()
        await win.locator('.turn .ans').last().waitFor()
        await shot('session', PROJECT_X, 0)
      },
      search: async () => {
        await size(984, 800)
        await rail(2)
        await win.locator('.gsearch .pane-head input').fill(T('release', '发布'))
        await win.locator('.gsearch .hit').first().waitFor()
        await win.evaluate(() => document.activeElement?.blur())
        await shot('search', AGENTS_X, (await topOf('.gsearch .pane-head input')) - 10)
      }
    }

    await size(1280, 800)
    await win.locator('.startup-display-hint[data-state="ready"]').waitFor({ state: 'attached', timeout: 60_000 })
    await win.locator('.pane-head .stats .stat.side-codex .quota-ring').first().waitFor({ timeout: 30_000 })
    await win.waitForTimeout(2_500) // the first scan's figures settle
    // The Agents page comes first: it is the page the app opens on
    for (const view of ['overview', 'tokens', 'memory', 'project', 'session', 'search']) if (views.includes(view)) await take[view]()
  } finally {
    await app?.close()
    rmSync(userData, { recursive: true, force: true })
  }
}

/** Runs the command; resolves to the exit code. `deps` replaces the home's place and the capture in tests. */
export async function main(argv, deps = {}) {
  const { home, take } = { home: HOME, take: capture, ...deps }
  let options
  try {
    options = parseArgs(argv)
  } catch (error) {
    console.error(error.message)
    return 1
  }
  const out = resolve(options.out)
  for (const lang of Object.keys(SYSTEM_LANGUAGE)) {
    // Outside the try below, whose end removes the directory: one this run did not make is never removed
    try {
      mkdirSync(home)
    } catch (error) {
      console.error(`the made-up home cannot be made, and ${home} must not exist (an interrupted run leaves it behind): ${error.message}`)
      return 1
    }
    try {
      mkdirSync(out, { recursive: true })
      makeSiteHome(home, lang)
      await take({ home, out, views: options.views, lang })
    } catch (error) {
      console.error(error)
      return 1
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  }
  return 0
}

function isMain() {
  return process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
}

if (isMain()) process.exitCode = await main(process.argv.slice(2))
