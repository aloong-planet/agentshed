// Shared: the provider-stacked trend chart with its heading (referenced by several prototype pages, so
// changing it here changes all of them).
// Under file:// an ES module import is blocked by CORS, so it hangs off window rather than exporting (the
// same rule as the logic-page template).
// It corresponds to the real app's TrendChart component; the ruling is in ADR-0008.
// Its copy follows the page's language when the page follows it (demo-dimensions.js), in the app's words;
// it is drawn in Chinese and English, and any other language shows as English, as the app falls back to it.
;(function () {
  const COPY = {
    zh: {
      total: '合计', other: '其他', noUsage: '无用量',
      archived: ' · 归档(源文件已清理)', archivedPart: (n) => `其中 ${n} 天为归档(源文件已清理)`,
      all: '全部', units: { day: '日', week: '周', month: '月' }, unitLabel: '趋势粒度',
      prefix: '近', suffix: { day: '天趋势', week: '周趋势', month: '个月趋势' },
      spanLabel: { day: '趋势天数', week: '趋势周数', month: '趋势月数' },
      context: { day: '(本地时区)', week: '(周一至周日)', month: '(自然月)' },
      legend: { day: '柱高=当日总量', week: '柱高=当周总量', month: '柱高=当月总量' }, legendShare: ',分段=各 provider 占比',
      dim: { day: ';压暗段=选中窗口之外', week: ';压暗段=整周在选中窗口之外', month: ';压暗段=整月在选中窗口之外' },
      soFar: { week: '(本周至今)', month: '(本月至今)' }
    },
    en: {
      total: 'total', other: 'Other', noUsage: 'No usage',
      archived: ' · archived (source files cleaned up)',
      archivedPart: (n) => `${n} ${n === 1 ? 'day' : 'days'} archived (source files cleaned up)`,
      all: 'all', units: { day: 'Day', week: 'Week', month: 'Month' }, unitLabel: 'Trend grouping',
      prefix: 'Last', suffix: { day: 'days’ trend', week: 'weeks’ trend', month: 'months’ trend' },
      spanLabel: { day: 'Trend days', week: 'Trend weeks', month: 'Trend months' },
      context: { day: '(local time zone)', week: '(Monday to Sunday)', month: '(calendar months)' },
      legend: { day: 'Bar height = daily total', week: 'Bar height = weekly total', month: 'Bar height = monthly total' },
      legendShare: '; segments = share per provider',
      dim: { day: '; dimmed = outside the selected window', week: '; dimmed = weeks wholly outside the selected window', month: '; dimmed = months wholly outside the selected window' },
      soFar: { week: ' (this week so far)', month: ' (this month so far)' }
    }
  }
  let lang = 'zh'
  const t = () => COPY[lang] || COPY.en
  const charts = new Set()
  const headings = new Set()
  let following = false
  // Subscribed on first use rather than at load: a page may include this file before demo-dimensions.js
  function follow() {
    if (following || !window.DemoDimensions) return
    following = true
    window.DemoDimensions.on('language', (v) => {
      lang = v
      headings.forEach((render) => render())
      charts.forEach((render) => render())
    })
  }

  // ── The choice: a unit, and for each unit its own count, so that going to another unit and back finds the
  // count left there. Prototype-only storage demonstrates the global preference. It never touches app prefs.
  // 'all' reaches back to the period of the first recorded use.
  const SPANS = { day: [30, 60, 90, 180], week: [13, 26, 52, 'all'], month: [12, 24, 48, 'all'] }
  const UNITS = Object.keys(SPANS)
  const KEY = 'agentshed-prototype-trend-scale'
  const choice = { unit: 'day', day: 30, week: 13, month: 12 }
  const views = new Set()

  function accept(raw) {
    let saved = null
    try { saved = JSON.parse(raw) } catch { /* an unreadable value keeps the choice as it is */ }
    if (!saved) return
    if (UNITS.includes(saved.unit)) choice.unit = saved.unit
    UNITS.forEach((u) => { if (SPANS[u].includes(saved[u])) choice[u] = saved[u] })
  }
  try { accept(localStorage.getItem(KEY)) } catch { /* no storage: the page still runs */ }

  function choose(patch) {
    Object.assign(choice, patch)
    try { localStorage.setItem(KEY, JSON.stringify(choice)) } catch { /* as above */ }
    views.forEach((render) => render())
  }
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY) return
    accept(event.newValue)
    views.forEach((render) => render())
  })

  const noon = (y, m, d) => new Date(y, m, d, 12)
  /** How many periods the choice draws over this history. 'all' never draws fewer than the unit's smallest count:
   * a first week's use would otherwise stand as one bar across the whole chart */
  function countOf(days) {
    const n = choice[choice.unit]
    if (n !== 'all') return n
    const now = today()
    const first = days.find((d) => Object.keys(d.by).length)?.at ?? now
    const monday = (d) => noon(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7))
    const since = choice.unit === 'week' ? Math.round((monday(now) - monday(first)) / (7 * DAY_MS)) + 1
      : (now.getFullYear() - first.getFullYear()) * 12 + now.getMonth() - first.getMonth() + 1
    return Math.max(since, SPANS[choice.unit][0])
  }
  /** The periods the choice draws, oldest first, the last one holding today: each its first and last date */
  function periods(days) {
    const now = new Date()
    const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()]
    const n = countOf(days)
    return Array.from({ length: n }, (_, i) => {
      const back = n - 1 - i
      if (choice.unit === 'day') return { from: noon(y, m, d - back), to: noon(y, m, d - back) }
      if (choice.unit === 'month') return { from: noon(y, m - back, 1), to: noon(y, m - back + 1, 0) }
      const monday = d - ((now.getDay() + 6) % 7) - back * 7
      return { from: noon(y, m, monday), to: noon(y, m, monday + 6) }
    })
  }
  const DAY_MS = 864e5
  const today = () => { const n = new Date(); return noon(n.getFullYear(), n.getMonth(), n.getDate()) }
  /** The choice over this history: `count` is a number or 'all', `days` the calendar days it covers, today included */
  const scale = (days) => ({ unit: choice.unit, count: choice[choice.unit], days: Math.round((today() - periods(days)[0].from) / DAY_MS) + 1 })
  /** The gap between bars: it closes as they grow many, and in a narrow pane a hairline rather than a pixel */
  const gapOf = (n) => (n <= 13 ? '10px' : n <= 26 ? '5px' : n <= 30 ? '3px' : n <= 60 ? '2px' : 'min(1px, 0.1%)')

  /** Draw a chart's unit switch, its count choices and its context note into the element `id` */
  function heading(id, disabled) {
    follow()
    const el = document.getElementById(id)
    const off = disabled ? 'disabled' : ''
    const render = () => {
      const u = choice.unit
      // Rebuilding the markup drops the focus: give it back to the same control
      const held = el.contains(document.activeElement) ? document.activeElement.dataset : null
      el.innerHTML =
        `<span class="seg trend-units" role="group" aria-label="${t().unitLabel}">` +
        UNITS.map((x) => `<button type="button" class="${x === u ? 'on' : ''}" data-unit="${x}" aria-pressed="${x === u}" ${off}>${t().units[x]}</button>`).join('') +
        `</span><span class="trend-span-label">${t().prefix}<span class="trend-span-options" role="group" aria-label="${t().spanLabel[u]}">` +
        SPANS[u].map((n) => `<button type="button" class="trend-span-choice" data-span="${n}" aria-pressed="${n === choice[u]}" ${off}>${n === 'all' ? t().all : n}</button>`)
          .join('<span class="trend-span-separator" aria-hidden="true">/</span>') +
        `</span>${t().suffix[u]}</span><span>${t().context[u]}</span>`
      if (held?.unit) el.querySelector(`[data-unit="${held.unit}"]`)?.focus()
      if (held?.span) el.querySelector(`[data-span="${held.span}"]`)?.focus()
    }
    el.addEventListener('click', (event) => {
      const b = event.target.closest('button')
      if (!b || b.disabled) return
      if (b.dataset.unit) choose({ unit: b.dataset.unit })
      else choose({ [choice.unit]: b.dataset.span === 'all' ? 'all' : Number(b.dataset.span) })
    })
    headings.add(render)
    views.add(render)
    render()
  }

  /** Call `listener` now and on every change of the choice */
  function watchScale(listener) {
    views.add(listener)
    listener()
  }

  // The prototype cards and chart share daily mock totals, one provider per side, in the pages' side order
  // (Claude, Codex, Grok, Antigravity). Google belongs to the Antigravity mock side.
  const SIDE_PROVIDERS = [['Anthropic'], ['OpenAI'], ['xAI'], ['Google']]
  function totalsFor(days, span) {
    return SIDE_PROVIDERS.map((providers) => days.slice(-span).reduce((sum, day) =>
      sum + providers.reduce((n, p) => n + (day.by[p] || 0), 0), 0))
  }
  function scaleHistory(days, last30) {
    const current = totalsFor(days, 30)
    return days.map((day) => ({ ...day, by: Object.fromEntries(Object.entries(day.by).map(([p, n]) => {
      const side = SIDE_PROVIDERS.findIndex((providers) => providers.includes(p))
      return [p, Math.round(n * last30[side] / current[side])]
    })) }))
  }

  /**
   * One window's per-model rows: a model's amount is its side's total split by the models' mock amounts `v[col]`,
   * so the rows of a side always add up to the figure the cards show for it
   */
  const SIDE_OF_CLASS = { anthropic: 0, openai: 1, xai: 2, google: 3 }
  function modelRows(models, col, side) {
    const sum = [0, 0, 0, 0]
    models.forEach((m) => { sum[SIDE_OF_CLASS[m.cls]] += m.v[col] })
    return models.map((m) => ({ nm: m.nm, cls: m.cls, v: Math.round(side[SIDE_OF_CLASS[m.cls]] * m.v[col] / sum[SIDE_OF_CLASS[m.cls]]) }))
      .filter((m) => m.v > 0)
  }

  const PROVIDERS = ['Anthropic', 'OpenAI', 'Google', 'xAI', 'Other']
  const CLS = { Anthropic: 'anthropic', OpenAI: 'openai', Google: 'google', xAI: 'xai', Other: 'other' }
  // Provider names are proper nouns and stay as they are; only the catch-all bucket is translated
  const providerName = (p) => (p === 'Other' ? t().other : p)
  // Single-side mode → the provider that side runs today. One provider per side is a fact of the moment, not
  // an invariant: ADR-0008 segments by provider so that a side may mix vendors without changing the chart.
  const MODE_PROVIDER = { Claude: 'Anthropic', Codex: 'OpenAI', Grok: 'xAI', Antigravity: 'Google' }

  function fmt(n) {
    return n >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n)
  }

  /**
   * Generate mock daily history ending today. opts: `days`, the days generated; `history`, the days back at
   * which usage starts (earlier days are empty); `scale`, the magnitude; `withGoogle`, the Antigravity side's
   * usage (Google models); `archivedAfter`, the age in days past which a day only Claude Code used is archived
   */
  function mockDays(seed, opts) {
    const o = opts || {}
    const count = o.days || 30
    const base = o.scale || 9e7
    const rnd = ((s) => () => (s = (s * 9301 + 49297) % 233280) / 233280)(seed)
    const now = today()
    return [...Array(count)].map((_, i) => {
      const back = count - 1 - i
      const at = noon(now.getFullYear(), now.getMonth(), now.getDate() - back)
      const by = {}
      // Usage grows over the months, or the totals of a year would be thirty times a fortnight's
      const sc = (0.2 + rnd() * 1.7) * Math.max(0.12, 1 - back / 330)
      by.Anthropic = Math.round(base * sc)
      if (rnd() < 0.7) by.OpenAI = Math.round(base * 0.28 * sc * (0.3 + rnd()))
      // Antigravity: a few scattered days and most of the last ten — a thin blue segment in the combined view,
      // and a sparse run of data days in its single-side view
      const google = rnd()
      if (o.withGoogle && ((back < 100 && back % 13 === 4) || (back < 10 && back % 3 !== 1))) by.Google = Math.round(base * 0.13 * (0.4 + google))
      // Grok is the side newly in use, with volume on the last few days only: in the combined view a thin
      // segment, in the single-side view a few data days in the whole span
      const grok = rnd()
      if (back < 6) by.xAI = Math.round(base * 0.22 * (0.35 + grok))
      if (back >= (o.history || count) || (back > 30 && i % 17 === 0)) Object.keys(by).forEach((p) => delete by[p])
      const archived = Boolean(o.archivedAfter) && back > o.archivedAfter && Boolean(by.Anthropic) && !by.OpenAI && !by.Google
      return { at, by, archived }
    })
  }

  // ── The x axis: periods with usage only (total > 0 under the current view), with no evenly spaced filler.
  // A day: M/D on the first visible label and the first after a month change, the day number alone elsewhere.
  // A week: the M/D of its Monday, always whole — a bare number beside "week" would read as the week's number —
  // with the year where it changes, and on the first visible label when that is not this year.
  // A month: its name, with the year on the first visible label and on each January.
  // When space runs out, thin every other one from right to left at equal priority; labels are pinned to
  // real bar centres (measured from the DOM, so the axis and bars align naturally) and clamped at the ends.
  const zh = () => lang === 'zh'
  const monthName = (d) => (zh() ? `${d.getMonth() + 1}月` : d.toLocaleString('en', { month: 'short' }))
  const monthYear = (d) => (zh() ? `${d.getFullYear()}年${monthName(d)}` : `${monthName(d)} ${d.getFullYear()}`)
  const monthDay = (d) => `${d.getMonth() + 1}/${d.getDate()}`
  const fullDate = (d) => (zh() ? `${d.getFullYear()}/${monthDay(d)}` : `${monthDay(d)}/${d.getFullYear()}`)
  function axisText(unit, d, prev) {
    if (unit === 'week') return (prev ?? today()).getFullYear() === d.getFullYear() ? monthDay(d) : fullDate(d)
    if (unit === 'month') return prev && prev.getFullYear() === d.getFullYear() ? monthName(d) : monthYear(d)
    return prev && prev.getMonth() === d.getMonth() ? String(d.getDate()) : monthDay(d)
  }

  let measureCtx = null
  function measurerOf(axisEl) {
    if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d')
    // The font comes from the axis container's computed style, a single source of truth with the CSS
    const cs = getComputedStyle(axisEl)
    measureCtx.font = `${cs.fontSize} ${cs.fontFamily}`
    return (text) => measureCtx.measureText(text).width
  }

  const colsOf = (chartEl) => [...chartEl.querySelectorAll('.col')]

  function renderAxis(axisEl, chartEl, rows) {
    const W = axisEl.clientWidth
    const cols = colsOf(chartEl)
    if (!W || cols.length !== rows.length) return
    const MINGAP = 4
    const measureText = measurerOf(axisEl)
    // Bar centres are converted from getBoundingClientRect relative to the axis container — not relying on
    // offsetParent (a bar's positioned ancestor is not the chart)
    const axisLeft = axisEl.getBoundingClientRect().left
    const act = []
    rows.forEach((r, i) => {
      if (r.total > 0) act.push({ i, from: r.from })
    })
    // The text depends on the previous visible label and thinning changes the text → iterate to a fixed point
    // (it only removes, never adds, so it must converge)
    for (;;) {
      let prev = null
      for (const c of act) {
        c.text = axisText(choice.unit, c.from, prev)
        c.w = measureText(c.text)
        const colRect = cols[c.i].getBoundingClientRect()
        const center = colRect.left + colRect.width / 2 - axisLeft
        c.left = Math.min(Math.max(center - c.w / 2, 1), W - 1 - c.w)
        prev = c.from
      }
      let removed = false
      for (;;) {
        const at = act.findIndex((c, k) => k > 0 && c.left < act[k - 1].left + act[k - 1].w + MINGAP)
        if (at < 0) break
        act.splice(at, 1)
        removed = true
      }
      if (!removed) break
    }
    axisEl.innerHTML = act.map((c) => `<span style="left:${c.left.toFixed(1)}px">${c.text}</span>`).join('')
  }

  // A hover tip is centred on its bar; near an end of the chart it would leave the pane, so there it hangs
  // from the bar's own edge instead
  function alignTips(chartEl) {
    const box = chartEl.getBoundingClientRect()
    const REACH = 160
    colsOf(chartEl).forEach((col) => {
      const r = col.getBoundingClientRect()
      const mid = r.left + r.width / 2
      col.classList.toggle('tip-from-left', mid - box.left < REACH)
      col.classList.toggle('tip-from-right', box.right - mid < REACH)
    })
  }

  // ── The vertical axis: round amounts, at most five above 0, written exactly
  function valueTicks(largest) {
    if (!(largest > 0)) return []
    let step = 0
    for (let power = 1; !step; power *= 10) step = [power, 2 * power, 5 * power].find((s) => largest / s <= 5) || 0
    const text = (n) => {
      const unit = [[1e9, 'B'], [1e6, 'M'], [1e3, 'k']].find(([size]) => n >= size)
      return unit ? n / unit[0] + unit[1] : String(n)
    }
    return Array.from({ length: Math.floor(largest / step) + 1 }, (_, i) => ({ value: i * step, text: text(i * step) }))
  }

  /** A period's providers in the fixed order: each one's amount, and the part of it from archived days */
  function segmentsOf(days, mode) {
    const shown = mode === 'total' ? PROVIDERS : [MODE_PROVIDER[mode]]
    return shown.map((p) => ({
      p,
      v: days.reduce((n, d) => n + (d.by[p] || 0), 0),
      arch: days.reduce((n, d) => n + (d.archived ? d.by[p] || 0 : 0), 0)
    })).filter((s) => s.v > 0)
  }

  function periodName(row) {
    const { unit } = choice
    if (unit === 'day') return monthDay(row.from)
    const current = row.to >= today()
    if (unit === 'month') return monthYear(row.from) + (current ? t().soFar.month : '')
    const from = row.from.getFullYear() === today().getFullYear() ? monthDay(row.from) : fullDate(row.from)
    return `${from} – ${monthDay(row.to)}${current ? t().soFar.week : ''}`
  }

  /** The hover breakdown: the period's total, then each provider's amount and share */
  function tipOf(row) {
    const used = row.days.filter((d) => Object.keys(d.by).length)
    const archived = used.filter((d) => d.archived).length
    const all = archived > 0 && archived === used.length
    return [`${periodName(row)} · ${t().total} ${fmt(row.total)}${all ? t().archived : ''}`].concat(
      row.total === 0 ? [t().noUsage]
        : row.segs.map((s) => `${providerName(s.p)}  ${fmt(s.v)}  ${Math.round((s.v / row.total) * 100)}%`),
      archived && !all ? [t().archivedPart(archived)] : []
    ).join('\n')
  }

  /**
   * Render one trend chart; its heading is drawn by `heading`.
   * @param {{chart:string, xaxis:string, legend:string, seg:string}} ids The DOM container ids
   * @param {Array} days0 What mockDays produced
   */
  function mount(ids, days0) {
    let days = days0
    follow()
    let mode = 'total'
    let lastRows = null
    // How many trailing days are "in range". null = the whole window; the caller drives it via setRange.
    let range = null
    const $ = (id) => document.getElementById(id)

    function render() {
      const { unit } = choice
      const index = new Map(days.map((d) => [d.at.getTime(), d]))
      const now = today()
      const start = range === null ? null : noon(now.getFullYear(), now.getMonth(), now.getDate() - range + 1)
      const rows = periods(days).map(({ from, to }) => {
        const held = []
        for (let d = from; d <= to; d = noon(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
          const day = index.get(d.getTime())
          if (day) held.push(day)
        }
        const segs = segmentsOf(held, mode)
        // Dimmed only when no day of the period is in the window
        return { from, to, days: held, segs, total: segs.reduce((s, x) => s + x.v, 0), out: start !== null && to < start }
      })
      const largest = Math.max(...rows.map((r) => r.total))
      const max = largest || 1
      const chartEl = $(ids.chart)
      chartEl.style.gap = gapOf(rows.length)
      const part = (p, v, total, hatched) => v > 0 ? `<div class="sp ${CLS[p]}${hatched ? ' arch' : ''}" style="height:${(v / total) * 100}%"></div>` : ''
      chartEl.innerHTML =
        // First, so that the bars paint over its lines
        `<div class="yaxis">${valueTicks(largest).map((k) => `<div class="ytick" style="bottom:${(k.value / max) * 100}%"><span>${k.text}</span></div>`).join('')}</div>` +
        rows.map((r) =>
          `<div class="col${r.out ? ' out' : ''}" style="height:${Math.max(1.5, (r.total / max) * 100)}%" data-tip="${tipOf(r).replace(/"/g, '&quot;')}">${
            r.segs.map((s) => part(s.p, s.arch, r.total, true) + part(s.p, s.v - s.arch, r.total, false)).join('')}</div>`
        ).join('')
      lastRows = rows
      alignTips(chartEl)
      renderAxis($(ids.xaxis), chartEl, rows)
      // The legend belongs to the combined view: a single side's bars are one colour
      const used = PROVIDERS.filter((p) => rows.some((r) => r.segs.some((s) => s.p === p)))
      $(ids.legend).hidden = mode !== 'total' || !used.length
      $(ids.legend).innerHTML = used
        .map((p) => `<span class="lg"><span class="sw ${CLS[p]}"></span>${providerName(p)}</span>`).join('') +
        `<span class="lg-note">${t().legend[unit]}${t().legendShare}${range === null ? '' : t().dim[unit]}</span>`
    }

    // A width change re-lays out only the axis and the tips (the bars flex on their own and need no redraw)
    new ResizeObserver(() => {
      if (!lastRows) return
      alignTips($(ids.chart))
      renderAxis($(ids.xaxis), $(ids.chart), lastRows)
    }).observe($(ids.chart))

    $(ids.seg).addEventListener('click', (e) => {
      if (e.target.tagName !== 'SPAN' || e.target.id === ids.seg) return
      $(ids.seg).querySelectorAll('span').forEach((s) => s.classList.toggle('on', s === e.target))
      // A side's name is a proper noun in every language; whatever else the switch says is the total
      const name = e.target.textContent.trim()
      mode = MODE_PROVIDER[name] ? name : 'total'
      render()
    })
    render()
    charts.add(render)
    views.add(render)
    // The caller keeps the range control (it lives in the totals-card row); the chart only reacts.
    return {
      setRange: function (n) {
        range = n
        render()
      },
      // Demo harness only: swapping the mock days so the chart cannot contradict the cards above it
      // (a prototype whose bars show volume on a day its cards call empty teaches the wrong thing).
      setDays: function (d) {
        days = d
        render()
      }
    }
  }

  window.TrendChartProto = { mount, mockDays, heading, watchScale, scale, countOf, gapOf, totalsFor, scaleHistory, modelRows }
})()
