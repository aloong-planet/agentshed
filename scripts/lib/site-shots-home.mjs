// The made-up home that the website's screenshots are taken over (scripts/site-shots.mjs), in English or Chinese. Every
// project, session, memory file, skill, figure and plan is invented: nothing is read from a real home, and the only links
// lead from the made-up skill directories to the made-up library beside them. What each cut needs from it is set by the
// website repository's spec (aloong-planet-home agentshed-site::REQ-005).
import { mkdirSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
const write = (p, text) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text) }
const jsonl = (rows) => `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`
const iso = (t) => new Date(t).toISOString()

/**
 * Fills the empty directory `home`. Every moment is counted back from `now`: the cuts say "today" of sessions up to an
 * hour old, so a run in the first hour of a day shows some of them as yesterday's.
 */
export function makeSiteHome(home, lang, now = Date.now()) {
  if (!['en', 'zh'].includes(lang)) throw new Error(`${lang} is not a language of the website's screenshots`)
  if (readdirSync(home).length > 0) throw new Error(`${home} is not empty`)
  const L = (en, zh) => (lang === 'en' ? en : zh)

  // Seeded, so that both languages draw the same figures
  let seed = 20261216
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
  const at = (daysAgo, hour, minute = Math.floor(rnd() * 60)) => {
    const d = new Date(now); d.setDate(d.getDate() - daysAgo); d.setHours(hour, minute, 0, 0)
    return d.getTime() > now - MIN ? new Date(now - (5 + Math.floor(rnd() * 40)) * MIN) : d
  }

  // Project name and its share of the usage
  const SHARES = { 'notes-app': 26, 'billing-service': 18, 'mobile-client': 13, 'docs-site': 9, 'data-pipeline': 8, 'search-api': 6.5,
    'design-system': 5, 'infra': 4, 'cli-tools': 3, 'release-bot': 2.4, 'image-resizer': 1.8, 'status-page': 1.2, 'playground': 0.8 }
  const names = Object.keys(SHARES)
  const P = Object.fromEntries(names.map((n) => [n, join(home, 'work', n)]))
  for (const p of Object.values(P)) mkdirSync(p, { recursive: true })
  const sideOf = { codex: ['notes-app', 'billing-service', 'data-pipeline', 'search-api', 'cli-tools'], grok: ['docs-site', 'design-system'] }
  const pick = (list) => {
    let r = rnd() * list.reduce((s, n) => s + SHARES[n], 0)
    for (const n of list) { r -= SHARES[n]; if (r <= 0) return n }
    return list.at(-1)
  }
  const DAYS = 75
  const weight = (d) => {
    const day = new Date(now - d * DAY).getDay()
    return (0.3 + 0.7 * (1 - d / DAYS)) * (day === 0 || day === 6 ? 0.4 : 1) * (0.6 + 0.8 * rnd())
  }

  // ---- Claude Code: the registry, the plan, usage
  const resets = (ms) => iso(now + ms)
  write(join(home, '.claude.json'), JSON.stringify({
    numStartups: 318,
    projects: Object.fromEntries(Object.values(P).map((p) => [p, {}])),
    oauthAccount: { accountUuid: 'acc-made-up-0001', emailAddress: 'dev@example.com', organizationName: 'Example', planDisplayName: 'Max' },
    cachedUsageUtilization: { fetchedAtMs: now - 4 * MIN, accountUuid: 'acc-made-up-0001', utilization: { five_hour: null, seven_day: null, limits: [
      { kind: 'session', group: 'session', percent: 34, resets_at: resets(2 * HOUR + 18 * MIN + 30_000), scope: null },
      { kind: 'weekly_all', group: 'weekly', percent: 41, resets_at: resets(4 * DAY + 6 * HOUR + 30 * MIN), scope: null }
    ] } }
  }))
  const claudeDir = (n) => join(home, '.claude', 'projects', P[n].replace(/[^a-zA-Z0-9]/g, '-'))
  let msg = 0
  const usageOf = (total) => ({ input_tokens: Math.round(total * 0.004), output_tokens: Math.round(total * 0.0035),
    cache_creation_input_tokens: Math.round(total * 0.024), cache_read_input_tokens: Math.round(total * 0.9685) })
  const claudeUsage = (t, model, total, content) => { msg++; return { type: 'assistant', timestamp: iso(t), requestId: `req_${msg}`,
    message: { id: `msg_${msg}`, role: 'assistant', model, ...(content ? { content } : {}), usage: usageOf(total) } } }
  const CLAUDE_MODELS = [['claude-opus-5-5', 0.52], ['claude-fable-5-2', 0.27], ['claude-sonnet-5-5', 0.14], ['claude-haiku-5-5', 0.07]]
  const ASKS = L(
    ['Tidy up the settings loader and add tests', 'Why does the nightly job run twice?', 'Split the upload module into smaller files', 'Explain how the cache is invalidated', 'Find the slow query on the orders page'],
    ['整理设置加载的代码，补上测试', '夜间任务为什么会跑两遍？', '把上传模块拆成小一点的文件', '讲讲缓存是怎么失效的', '找出订单页那条慢查询'])
  for (let d = DAYS - 1; d >= 0; d--) {
    const w = weight(d), sessions = 3 + Math.floor(rnd() * 4)
    for (let s = 0; s < sessions; s++) {
      const n = pick(names), t0 = at(d, 9 + Math.floor(rnd() * 10)).getTime()
      const rows = [{ type: 'user', timestamp: iso(t0), message: { role: 'user', content: ASKS[Math.floor(rnd() * ASKS.length)] } }]
      for (const [model, share] of CLAUDE_MODELS) if (rnd() < 0.8) rows.push(claudeUsage(t0 + 60_000, model, 5e8 * w * share / sessions))
      write(join(claudeDir(n), `usage-${d}-${s}.jsonl`), jsonl(rows))
    }
  }

  // ---- Codex: the registry, usage, the latest rate limits
  const codexFile = (t0, id) => { const d = new Date(t0)
    return join(home, '.codex', 'sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'), `rollout-${iso(t0).slice(0, 19).replace(/:/g, '-')}-${id}.jsonl`) }
  let roll = 0
  const codexSession = (t0, n, model, total, ask, rateLimits = null) => {
    const id = `019f${String(++roll).padStart(4, '0')}-0000-7000-8000-00000000c0de`, cwd = P[n]
    write(codexFile(t0, id), jsonl([
      { timestamp: iso(t0), type: 'session_meta', payload: { id, cwd } },
      { timestamp: iso(t0), type: 'turn_context', payload: { model, cwd } },
      ...[ask].flat().map((m, i) => ({ timestamp: iso(t0 + i * MIN), type: 'event_msg', payload: { type: 'user_message', message: m } })),
      { timestamp: iso(t0 + 4 * MIN), type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: {
        input_tokens: Math.round(total), cached_input_tokens: Math.round(total * 0.95), output_tokens: Math.round(total * 0.006), reasoning_output_tokens: 0, total_tokens: Math.round(total * 1.006) } }, rate_limits: rateLimits } }
    ]))
  }
  write(join(home, '.codex', 'config.toml'), sideOf.codex.map((n) => `[projects."${P[n]}"]\ntrust_level = "trusted"\n`).join('\n'))
  for (let d = DAYS - 1; d >= 0; d--) {
    if (rnd() < 0.18 && d > 0) continue
    const w = weight(d)
    for (const [model, share] of [['gpt-6-astra', 0.7], ['gpt-6.3-astra', 0.3]]) {
      if (rnd() < 0.8) codexSession(at(d, 10 + Math.floor(rnd() * 9)).getTime(), pick(sideOf.codex), model, 1.9e8 * w * share, ASKS[Math.floor(rnd() * ASKS.length)])
    }
  }
  const win = (used, minutes, ms) => ({ used_percent: used, window_minutes: minutes, resets_at: Math.floor((now + ms) / 1000) })
  codexSession(now - 12 * MIN, 'search-api', 'gpt-6-astra', 2.1e7, L('Review the migration plan', '看一下迁移方案'), { limit_id: 'codex', limit_name: null,
    primary: win(22, 300, 3 * HOUR + 5 * MIN + 30_000), secondary: win(58, 10080, 5 * DAY + 2 * HOUR + 30 * MIN),
    credits: { has_credits: false, unlimited: false, balance: null }, plan_type: 'pro', rate_limit_reached_type: null })

  // ---- Grok
  write(join(home, '.grok', 'trusted_folders.toml'), sideOf.grok.map((n) => `[folders."${P[n]}"]\ntrusted = true\n`).join('\n'))
  for (const [i, n] of sideOf.grok.entries()) {
    const id = `019f-grok-${i}`, dir = join(home, '.grok', 'sessions', encodeURIComponent(P[n]), id), rows = []
    write(join(dir, 'summary.json'), JSON.stringify({ info: { id, cwd: P[n] } }))
    for (let d = 40; d >= 0; d--) {
      if (rnd() < 0.35) continue
      const inputTokens = Math.round(3.2e7 * weight(d)), outputTokens = Math.round(inputTokens * 0.01)
      const u = { inputTokens, outputTokens, cachedReadTokens: Math.round(inputTokens * 0.8), cacheCreationTokens: 0, costUsdTicks: 1 }
      rows.push({ timestamp: Math.floor(at(d, 15).getTime() / 1000), method: '_x.ai/session/update', params: { sessionId: id, update: {
        sessionUpdate: 'turn_completed', prompt_id: 'p', stop_reason: 'end_turn', usage: { ...u, totalTokens: inputTokens + outputTokens, modelUsage: { 'grok-4.6-build': u } } } } })
    }
    write(join(dir, 'updates.jsonl'), jsonl(rows))
  }

  // ---- Skills: one shared library linked into the sides, some of a side's own, and the notes-app project's
  const FILES = { 'references/checklist.md': 3200, 'references/examples.md': 7400, 'scripts/check.mjs': 2600, 'assets/template.md': 1500 }
  const skill = (dir, name, description, size, extra) => {
    write(join(dir, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\n${'Follow the steps in order and report what was checked.\n'.repeat(Math.ceil(size / 55))}`)
    for (const f of Object.keys(FILES).slice(0, extra)) write(join(dir, name, f), 'Keep each entry to one line.\n'.repeat(Math.ceil(FILES[f] / 29)))
  }
  const library = join(home, '.agents', 'skills')
  const LIB = [['accessibility-check', 5200, 2, 'ccgk'], ['api-design', 8300, 3, 'cc'], ['commit-style', 1900, 0, 'ccgk'], ['db-migrations', 6100, 2, 'cc'], ['debugging', 4700, 1, 'ccgk'],
    ['docs-writing', 5600, 4, 'gk'], ['release-notes', 3100, 1, 'cc'], ['security-review', 9400, 3, 'ccgk'], ['test-first', 7200, 2, 'cc'], ['ui-review', 6800, 4, 'cc']]
  for (const [name, size, extra, links] of LIB) {
    skill(library, name, `How to do ${name.replaceAll('-', ' ')} here`, size, extra)
    for (const [key, dir] of [['cc', '.claude'], ['gk', '.grok']]) if (links.includes(key)) {
      mkdirSync(join(home, dir, 'skills'), { recursive: true }); symlinkSync(join(library, name), join(home, dir, 'skills', name))
    }
  }
  skill(join(home, '.claude', 'skills'), 'code-review', 'Review a change for real bugs', 6400, 3)
  skill(join(home, '.claude', 'skills'), 'refactor-plan', 'Plan a refactor in small steps', 3900, 1)
  const app = P['notes-app']
  skill(join(app, '.claude', 'skills'), 'offline-sync', 'How notes sync after being offline', 4300, 2)
  skill(join(app, '.claude', 'skills'), 'release-flow', 'The steps of a release of this app', 2700, 1)
  skill(join(app, '.agents', 'skills'), 'editor-shortcuts', 'Add a shortcut to the editor', 2100, 0)

  // ---- Memory
  const memory = (n, files) => { for (const [f, text] of Object.entries(files)) write(join(claudeDir(n), 'memory', f), text) }
  memory('notes-app', {
    'MEMORY.md': L('# Memory\n- [Release flow](release-flow.md)\n- [Offline mode](offline-mode.md)\n- [Sync conflicts](sync-conflicts.md)\n', '# 记忆\n- [发版流程](release-flow.md)\n- [离线模式](offline-mode.md)\n- [同步冲突](sync-conflicts.md)\n'),
    'offline-mode.md': L('# Offline mode\nEdits are queued and sent in order.\n', '# 离线模式\n离线时的编辑先排队，联网后按顺序发送。\n'),
    'sync-conflicts.md': L('# Sync conflicts\nKeep both versions and ask.\n', '# 同步冲突\n两个版本都保留，再问用户。\n'),
    'release-flow.md': L(
      '---\nname: release-flow\ndescription: run the full tests before tagging, and name each fix in the release notes\nmetadata:\n  type: feedback\n---\n\nRun the full test suite locally before a release; tag only once it is all green.\n\n**Why**: the 1.3 release only found a regression in the sync module on CI, and had to be tagged again.\n\n**How to apply**:\n\n- tag after `pnpm verify` passes\n- the release notes name the issue each fix closes; conflicts are handled as in [sync conflicts](sync-conflicts.md)\n- wait for the CI build to finish before telling the testers\n\nRelated: [offline mode](offline-mode.md)\n',
      '---\nname: release-flow\ndescription: 打 tag 前先跑完整测试，发布说明里写清每个修复\nmetadata:\n  type: feedback\n---\n\n发版前先在本地跑完整测试，全部通过才打 tag。\n\n**原因**：1.3 发版时，同步模块的回归到 CI 才发现，只好重新打 tag。\n\n**怎么做**：\n\n- `pnpm verify` 通过后再打 tag\n- 发布说明写明每个修复对应的 issue；遇到冲突按[同步冲突](sync-conflicts.md)处理\n- 等 CI 构建完成，再通知测试的同事\n\n相关：[离线模式](offline-mode.md)\n')
  })
  memory('mobile-client', { 'MEMORY.md': L('# Memory\nTest on the smallest screen first.\n', '# 记忆\n先在最小的屏幕上测试。\n') })
  memory('billing-service', { 'MEMORY.md': L('# Memory\nAmounts are integers in cents.\n', '# 记忆\n金额一律用整数，单位是分。\n'), 'webhooks.md': L('# Webhooks\nRetry with backoff.\n', '# 回调\n失败后逐次拉长间隔重试。\n') })
  memory('docs-site', { 'MEMORY.md': L('# Memory\nEvery page has a description.\n', '# 记忆\n每个页面都要写描述。\n') })

  // ---- Sessions to search in, and the one shown open
  const chat = (n, file, t0, asks) => write(join(claudeDir(n), `${file}.jsonl`), jsonl(asks.flatMap((q, i) => [
    { type: 'user', timestamp: iso(t0 + i * 7 * MIN), message: { role: 'user', content: q } },
    claudeUsage(t0 + i * 7 * MIN + MIN, 'claude-opus-5-5', 4e6, [{ type: 'text', text: L('Done.', '已完成。') }])
  ])))
  chat('mobile-client', 'next-version', now - 50 * MIN, L(
    ['What is still missing before the 1.4 release?', 'Add the sync-conflict fix to the release notes', 'Script the release so a pushed tag builds it', 'Run the end-to-end tests once more before the release'],
    ['1.4 发布前还差什么？', '把同步冲突的修复写进发布说明', '写个脚本，推送 tag 就自动构建发布', '发布前再跑一遍端到端测试']))
  chat('billing-service', 'callbacks', at(1, 16, 10).getTime(), L(
    ['How should failed payment callbacks be retried?', 'Roll the new billing rules out as a staged release to 5% of users', 'Watch the error rate after the release'],
    ['支付回调失败后应该怎么重试？', '新计费规则先灰度发布给 5% 的用户', '发布后盯一下错误率']))
  codexSession(at(3, 11, 20).getTime(), 'data-pipeline', 'gpt-6-astra', 4e6, L(
    ['Hold the schema change until the release is out', 'Which jobs read the old column?'], ['表结构的改动等这次发布之后再上', '哪些任务还在读旧的列？']))
  chat('docs-site', 'cache', at(4, 10, 5).getTime(), L(
    ['Every release of the site needs the cache cleared by hand, can that be automated?'], ['网站每次发布都要手动清缓存，能自动化吗？']))

  // The session page: several questions, the newest with its tool calls and a subagent
  {
    const t = now - 26 * MIN, m = 'claude-opus-5-5', rows = []
    const say = (dt, text) => rows.push(claudeUsage(t + dt, m, 9e6, [{ type: 'text', text }]))
    const ask = (dt, text) => rows.push({ type: 'user', timestamp: iso(t + dt), message: { role: 'user', content: text } })
    const tool = (dt, id, name, input, result) => {
      rows.push(claudeUsage(t + dt, m, 9e6, [{ type: 'tool_use', id, name, input }]))
      rows.push({ type: 'user', timestamp: iso(t + dt + 5_000), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: result }] } })
    }
    ask(0, L('Make Markdown headings easier to tell apart', '让 Markdown 的各级标题更容易区分'))
    say(MIN, L('The third and fourth levels share one size. I will look at where they are set.', '三级和四级标题字号相同，我先看看是在哪里定的。'))
    ask(9 * MIN, L('Check that long code blocks do not push the page wider', '确认长代码块不会把页面撑宽'))
    say(10 * MIN, L('They scroll inside their own box.', '长代码块会在自己的框里滚动。'))
    const q = 18 * MIN
    ask(q, L('Use one heading scale in replies and in file previews', '回复和文件预览用同一套标题字号'))
    say(q + 20_000, L('I will find where each place sets its headings, then check the preview.', '我先找出两处各在哪里设置标题，再核对预览效果。'))
    tool(q + 40_000, 'tu_1', 'Grep', { pattern: 'h3|h4', path: 'src/styles' }, 'src/styles/reply.css\nsrc/styles/preview.css')
    tool(q + 60_000, 'tu_2', 'Read', { file_path: 'src/styles/preview.css' }, '.preview h3 { font-size: 1.15em; }\n.preview h4 { font-size: 1.15em; }')
    rows.push(claudeUsage(t + q + 80_000, m, 9e6, [{ type: 'tool_use', id: 'tu_ag', name: 'Agent', input: { description: L('Check contrast in dark mode', '核对深色模式的对比度'), prompt: 'Check the headings in dark mode', subagent_type: 'ui-checker' } }]))
    rows.push({ type: 'assistant', timestamp: iso(t + q + 90_000), isSidechain: true, agentId: 'ag_ui', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'stu_1', name: 'Bash', input: { command: 'pnpm check:contrast' } }] } })
    rows.push({ type: 'user', timestamp: iso(t + q + 100_000), toolUseResult: { agentId: 'ag_ui', status: 'completed' }, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu_ag', content: [{ type: 'text', text: L('All headings pass.', '各级标题都通过。') }] }] } })
    tool(q + 110_000, 'tu_3', 'Edit', { file_path: 'src/styles/headings.css', old_string: '', new_string: 'h3 { font-size: 1.3em; }' }, 'Updated')
    say(q + 130_000, L(
      'Both places now read the same scale, kept in headings.css.\n\nWhat changed\n\n- H3 goes from 1.15em to 1.3em.\n- H4 goes from 1.15em to 1.1em, in bold.\n- Dark mode passes the contrast check.',
      '两处现在共用同一套字号，写在 headings.css 里。\n\n改动\n\n- 三级标题从 1.15em 改为 1.3em。\n- 四级标题从 1.15em 改为 1.1em，加粗。\n- 深色模式的对比度检查也通过了。'))
    write(join(claudeDir('notes-app'), 'markdown-headings.jsonl'), jsonl(rows))
  }
}
