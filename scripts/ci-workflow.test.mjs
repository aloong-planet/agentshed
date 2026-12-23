// CI wiring: the actual YAML's triggers, conditions, commands and final exit status. Rules are tested
// in ci-routing/ci-gate tests. Gap: GitHub's scheduler and hosted runner need the actual PR CI run;
// evaluating expressions locally does not prove scheduling, the one result `needs` holds for a job that runs on
// several machines, or the online ruleset configuration.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { truthy } from '@actions/expressions/result'
import { evaluate, jobEnv, text } from './testing/workflow.mjs'

const require = createRequire(import.meta.url)
const ROOT = fileURLToPath(new URL('../', import.meta.url))
const yaml = require('../build/mac-packaging.cjs').yamlParser()
const workflow = yaml.load(readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8'))
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const job = (id) => workflow.jobs[id] ?? assert.fail(`Missing ${id}`)
const commands = (id) => job(id).steps.filter((step) => step.run).map((step) => step.run)

test('every target PR and main push gets classification, policy and a gate with the existing cancellation policy', () => {
  assert.deepEqual(workflow.on, { push: { branches: ['main'] }, pull_request: { branches: ['main'] } })
  assert.deepEqual(workflow.permissions, { contents: 'read' })
  assert.deepEqual(workflow.concurrency, { group: '${{ github.workflow }}-${{ github.ref }}', 'cancel-in-progress': true })
  for (const id of ['changes', 'repo-policy']) {
    assert.equal(job(id).if, undefined)
    assert.equal(job(id)['continue-on-error'], undefined)
  }
  assert.ok(commands('changes').includes('node scripts/ci-scope.mjs'))
  assert.equal(job('changes').steps.find((step) => step.uses?.startsWith('actions/checkout@')).with['fetch-depth'], 0)
  assert.deepEqual(job('changes').outputs, { app: '${{ steps.scope.outputs.app }}' })
  assert.equal(job('changes').steps.find((step) => step.run === 'node scripts/ci-scope.mjs').id, 'scope')
})

test('the application jobs follow classification', () => {
  for (const [app, expected] of [
    ['false', []],
    ['true', ['app-checks', 'e2e']]
  ]) {
    const context = { needs: { changes: { outputs: { app } } } }
    const running = ['app-checks', 'e2e'].filter((id) => truthy(evaluate(job(id).if, context)))
    assert.deepEqual(running, expected)
  }
  for (const id of ['app-checks', 'e2e']) {
    assert.deepEqual([job(id).needs].flat(), ['changes'])
    assert.equal(job(id)['continue-on-error'], undefined)
  }
})

test('the jobs retain the application and repository checks with independent installs', () => {
  const expected = {
    'app-checks': ['pnpm install --frozen-lockfile', 'rustup toolchain install --no-self-update', 'pnpm typecheck', 'pnpm lint', 'pnpm test', 'pnpm test:engine', 'pnpm test:scripts', 'pnpm check:i18n'],
    'repo-policy': ['pnpm install --frozen-lockfile', 'pnpm test:ci', 'pnpm check:ui', 'pnpm check:lang', 'pnpm check:nul']
  }
  for (const [id, runs] of Object.entries(expected)) assert.deepEqual(commands(id), runs, id)
  for (const [id, config] of Object.entries(workflow.jobs)) {
    for (const step of config.steps) {
      const label = `${id}: ${step.name ?? step.run ?? step.uses}`
      const failureArtifact = id === 'e2e' && step.uses?.startsWith('actions/upload-artifact@')
      assert.equal(step.if, failureArtifact ? 'failure()' : undefined, `${label} must not skip required work`)
      assert.equal(step['continue-on-error'], undefined, `${label} must not swallow failure`)
    }
  }
  assert.ok(commands('e2e').includes('xvfb-run -a pnpm e2e'))
  assert.equal(pkg.scripts.e2e, 'node scripts/build-engine.mjs --quiet && electron-vite build && playwright test ${E2E_SHARD:+--shard=$E2E_SHARD}')
  // The engine module (ADR-0045) builds from source wherever the app is tested: the toolchain engine/ pins is installed
  // there, before the tests and the e2e run that build it
  for (const [id, builds] of [['app-checks', 'pnpm test'], ['e2e', 'xvfb-run -a pnpm e2e']]) {
    const runs = commands(id)
    const install = job(id).steps.find((step) => step.run === 'rustup toolchain install --no-self-update') ?? assert.fail(`${id}: no toolchain install`)
    assert.equal(install['working-directory'], 'engine', id)
    assert.ok(runs.indexOf(install.run) < runs.indexOf(builds), id)
  }
  // and the module's Rust tests run in that job (the list above), in engine/, where rustup reads the pinned toolchain
  assert.equal(pkg.scripts['test:engine'], 'cd engine && cargo test --locked --lib')
  assert.ok(pkg.scripts.verify.includes('pnpm test:engine'))
  assert.ok(pkg.scripts.verify.includes('pnpm test:ci'))
  assert.ok(pkg.scripts.verify.includes('pnpm e2e'))
})

/** The expression context of each machine the e2e job runs on */
const e2eMachines = () => {
  const { matrix } = job('e2e').strategy
  // A second list would multiply `strategy.job-total`, which the cases are divided by
  assert.deepEqual(Object.keys(matrix), ['shard'])
  return matrix.shard.map((shard) => ({ matrix: { shard }, strategy: { 'job-total': matrix.shard.length } }))
}

/** The names of the e2e spec files, as they lie under e2e/ */
const specFiles = () => readdirSync(join(ROOT, 'e2e'), { recursive: true }).filter((name) => name.endsWith('.spec.ts')).sort()

/**
 * The spec files the e2e script's test command runs under each env, as Playwright lists them. It lists stand-ins of the same
 * names, one case each, under the real configuration: loading the real files requires `electron`, whose first require
 * downloads the binary (e2e/global-setup.ts), and the job that runs this test has none. One listing at a time, because
 * Playwright processes that start together on an empty compile cache can remove each other's entries.
 */
function e2eFiles(t, envs) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'agentshed-e2e-shards-')))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  symlinkSync(join(ROOT, 'node_modules'), join(folder, 'node_modules'))
  copyFileSync(join(ROOT, 'playwright.config.ts'), join(folder, 'playwright.config.ts'))
  mkdirSync(join(folder, 'e2e'))
  writeFileSync(join(folder, 'e2e/global-setup.ts'), 'export default () => {}\n')
  for (const name of specFiles()) {
    mkdirSync(dirname(join(folder, 'e2e', name)), { recursive: true })
    writeFileSync(join(folder, 'e2e', name), `import { test } from '@playwright/test'\ntest(${JSON.stringify(name)}, () => {})\n`)
  }
  const command = pkg.scripts.e2e.split(' && ').at(-1)
  return envs.map((env) => {
    const listing = execFileSync('sh', ['-c', `${command} --list`], {
      cwd: folder,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${ROOT}node_modules/.bin:${process.env.PATH}`, PWTEST_CACHE_DIR: join(folder, 'cache'), E2E_SHARD: undefined, ...env }
    })
    return listing.split('\n').filter((line) => line.includes(' › ')).map((line) => line.split(' › ').at(-1))
  })
}

test('the machines of the e2e job run at the same time and, between them, every spec file once', (t) => {
  const machines = e2eMachines()
  assert.ok(machines.length > 1, 'one machine runs every case')
  assert.equal(job('e2e').strategy['max-parallel'], undefined)
  const step = job('e2e').steps.find(({ run }) => run?.endsWith('pnpm e2e'))
  const parts = e2eFiles(t, machines.map((machine) => jobEnv(step, machine)))
  assert.deepEqual(parts.flat().sort(), specFiles())
})

test('an e2e machine that fails neither stops the others nor takes the name of their reports', () => {
  assert.equal(job('e2e').strategy['fail-fast'], false)
  // upload-artifact fails on a name the run already has
  const upload = job('e2e').steps.find((step) => step.uses?.startsWith('actions/upload-artifact@'))
  const names = e2eMachines().map((machine) => text(upload.with.name, machine))
  assert.equal(new Set(names).size, names.length, names.join(', '))
})

test('the stable gate propagates real command failures and cannot be dependency-skipped', () => {
  assert.deepEqual(Object.keys(workflow.jobs).sort(), ['app-checks', 'changes', 'ci-gate', 'e2e', 'repo-policy'])
  const gate = job('ci-gate')
  assert.equal(gate.name, 'CI gate')
  assert.equal(gate.if, '${{ always() }}')
  assert.deepEqual([...gate.needs].sort(), ['app-checks', 'changes', 'e2e', 'repo-policy'])
  assert.equal(gate['continue-on-error'], undefined)
  const step = gate.steps.find((item) => item.env?.NEEDS_JSON) ?? assert.fail('Missing gate step')
  assert.equal(step.run, 'node scripts/ci-gate.mjs')
  const needs = {
    changes: { result: 'success', outputs: { app: 'true' } },
    'repo-policy': { result: 'success' }, 'app-checks': { result: 'success' },
    e2e: { result: 'success' }
  }
  const run = (block, env) => spawnSync('bash', ['-e', '-o', 'pipefail', '-c', block], { env: { ...process.env, ...env }, encoding: 'utf8' })
  const gateEnv = () => ({ NEEDS_JSON: evaluate(step.env.NEEDS_JSON, { needs }).coerceString() })
  assert.equal(run(step.run, gateEnv()).status, 0)
  needs['app-checks'].result = 'failure'
  const failed = run(step.run, gateEnv())
  assert.equal(failed.status, 1)
  assert.match(failed.stderr, /app-checks: failure/)
  assert.equal(run(step.run, { NEEDS_JSON: '{bad-json' }).status, 1)
})

test('the application job runs the full lint', () => {
  assert.equal(pkg.scripts.lint, 'eslint . --max-warnings 0')
  assert.ok(commands('app-checks').includes('pnpm lint'))
})
