// The command that takes the website's screenshots (scripts/site-shots.mjs): what it refuses before it starts the app, that
// it removes only a home it made, and the two promises of the made-up home (scripts/lib/site-shots-home.mjs): no link leads
// out of it, and both languages show the same projects and figures.
//
// Gap: the capture itself is not run here, since it needs the built app and a macOS display. A layout change that breaks a
// cut shows in the pictures, which whoever runs the command looks at (docs/ops/site-assets.md).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { makeSiteHome } from './lib/site-shots-home.mjs'
import { main } from './site-shots.mjs'

const scratch = []
const dir = (name) => {
  const path = mkdtempSync(join(tmpdir(), `site-shots-test-${name}-`))
  scratch.push(path)
  return path
}
test.after(() => scratch.forEach((path) => rmSync(path, { recursive: true, force: true })))

const walk = (root) => readdirSync(root, { recursive: true }).map((p) => join(root, p)).sort()

for (const [what, argv] of [
  ['no output directory', ['overview']],
  ['a view that does not exist', ['--out', 'x', 'overviews']],
  ['an option that does not exist', ['--out', 'x', '--force']]
]) {
  test(`${what} is refused and nothing is taken`, async () => {
    let taken = 0
    assert.equal(await main(argv, { home: join(dir('args'), 'demo'), take: () => { taken += 1 } }), 1)
    assert.equal(taken, 0)
  })
}

test('a directory already at the home\'s place stops the run and is left as it was', async () => {
  const home = join(dir('taken'), 'demo')
  mkdirSync(home)
  writeFileSync(join(home, 'mine.txt'), 'kept')
  assert.equal(await main(['--out', dir('out')], { home, take: () => assert.fail('a capture started') }), 1)
  assert.equal(readFileSync(join(home, 'mine.txt'), 'utf8'), 'kept')
})

test('each language is taken over a home of its own, which is gone afterwards, after a failed capture too', async () => {
  const home = join(dir('runs'), 'demo'), out = dir('out'), runs = []
  const take = ({ lang, views }) => runs.push([lang, views, existsSync(join(home, '.claude.json'))])
  assert.equal(await main(['--out', out, 'search', 'tokens'], { home, take }), 0)
  assert.deepEqual(runs, [['en', ['search', 'tokens'], true], ['zh', ['search', 'tokens'], true]])
  assert.equal(existsSync(home), false)

  assert.equal(await main(['--out', out], { home, take: () => Promise.reject(new Error('the capture failed, on purpose')) }), 1)
  assert.equal(existsSync(home), false)
})

test('no link in the made-up home leads out of it', () => {
  const home = realpathSync(dir('links'))
  makeSiteHome(home, 'en')
  const links = walk(home).filter((p) => lstatSync(p).isSymbolicLink())
  assert.notEqual(links.length, 0)
  assert.deepEqual(links.filter((p) => !realpathSync(p).startsWith(home + sep)), [])
})

test('both languages hold the same files with the same usage, and different text', () => {
  // One place for both, as the command makes them: the home's path is part of the file names and records
  const home = dir('languages'), now = Date.now()
  const read = (lang) => {
    makeSiteHome(home, lang, now)
    const files = walk(home).filter((p) => p.endsWith('.jsonl'))
    const usage = files.map((p) => [p, readFileSync(p, 'utf8').match(/"(?:usage|last_token_usage)":\{[^}]*\}/g)])
    const questions = readFileSync(files.find((p) => p.endsWith('next-version.jsonl')), 'utf8')
    for (const name of readdirSync(home)) rmSync(join(home, name), { recursive: true })
    return { usage, questions }
  }
  const en = read('en'), zh = read('zh')
  assert.ok(en.usage.length > 100 && en.usage.every(([, figures]) => figures !== null))
  assert.deepEqual(zh.usage, en.usage)
  assert.notEqual(zh.questions, en.questions)
})
