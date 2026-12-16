import type { Locale } from './types'
import { plural } from './plural'

export const en: Locale = {
  languageName: 'English',
  languageNameEn: 'English',
  htmlLang: 'en',

  rail: {
    agents: 'Agents',
    projects: 'Projects',
    search: 'Search',
    settings: 'Settings'
  },

  settings: {
    title: 'Settings',
    lead: 'Preferences for this app only. They apply to the whole interface and are never written to any agent side’s configuration.',
    sectionLanguage: 'Language',
    interfaceLanguage: 'Interface language',
    followSystem: 'Follow system',
    languageFoot:
      'With “Follow system”, the interface follows your macOS preferred languages; English is used when none of them is supported.',
    sectionAppearance: 'Appearance',
    mode: 'Mode',
    modeLight: 'Light',
    modeDark: 'Dark',
    palette: 'Theme',
    appearanceFoot:
      'With mode set to “Follow system”, light and dark follow your macOS appearance; choosing Light or Dark instead fixes light and dark to that choice, regardless of later system changes. The theme and light/dark are independent and combine freely; Purple is used when nothing is chosen. Changes apply across the whole app immediately — no saving needed.',
    themePurple: 'Purple',
    themeBlue: 'Mist Blue',
    themeAmber: 'Amber Brown',
    sectionPlanUsage: 'Plan usage',
    claudeUsageRefresh: 'Refresh Claude Code usage in the background',
    codexUsageOnline: 'Read Codex usage from OpenAI',
    planUsageFootClaude: 'Claude Code: runs its own usage command after you have used it; this uses none of your plan.',
    planUsageFootCodex: 'Codex: uses its sign-in on this computer, and renews it as Codex does when it expires.',
    sectionUpdates: 'Updates',
    autoCheckUpdates: 'Check for updates automatically',
    switchOn: 'On',
    switchOff: 'Off',
    currentVersion: 'Current version',
    checkNow: 'Check now',
    installNow: 'Install now',
    checking: 'Checking…',
    upToDate: 'You’re up to date',
    checkFailed: 'Couldn’t check for updates',
    versionDownloading: (version) => `Version ${version} is downloading`,
    versionReady: (version) => `Version ${version} is ready to install`,
    updatesFoot: 'New versions download in the background. When one is ready, click the update button at the bottom left to install it and restart; otherwise it installs when you quit.',
    updatesDevFoot: 'Updates are not checked in a development run (the app is not packaged).'
  },

  launch: {
    cannotWriteTitle: 'Agentshed can’t start',
    cannotWriteMessage: (dir) => `Agentshed can’t write to its settings directory, which may be read-only or on a full disk:\n\n${dir}`
  },

  menu: {
    about: 'About Agentshed', checkForUpdates: 'Check for Updates…', hide: 'Hide Agentshed', hideOthers: 'Hide Others',
    unhide: 'Show All', quit: 'Quit Agentshed',
    edit: 'Edit', undo: 'Undo', redo: 'Redo', cut: 'Cut', copy: 'Copy', paste: 'Paste', selectAll: 'Select All', searchSessions: 'Search Sessions…',
    view: 'View', reload: 'Reload', toggleDevTools: 'Developer Tools', resetZoom: 'Actual Size',
    zoomIn: 'Zoom In', zoomOut: 'Zoom Out', fullscreen: 'Enter Full Screen',
    window: 'Window', minimize: 'Minimize', close: 'Close'
  },

  toast: {
    languageSwitched: (name) => `Interface language switched to ${name}`,
    languageFollowSystem: (name) => `Now following the system · currently ${name}`,
    saveTrendSpanFailed: 'Couldn’t save the trend span. It stays in effect until the app restarts, then goes back.',
    saveThemeFailed: 'Couldn’t save the theme. It stays in effect until the app restarts, then goes back.',
    saveModeFailed: 'Couldn’t save the appearance mode. It stays in effect until the app restarts, then goes back.',
    saveLanguageFailed: 'Couldn’t save the language. It stays in effect until the app restarts, then goes back.',
    saveAutoCheckUpdatesFailed: 'Couldn’t save the automatic update check setting. It stays in effect until the app restarts, then goes back.',
    saveCodexUsageOnlineFailed: 'Couldn’t save the setting for reading Codex usage from OpenAI. It stays in effect until the app restarts, then goes back.',
    saveClaudeUsageRefreshFailed: 'Couldn’t save the setting for refreshing Claude Code usage in the background. It stays in effect until the app restarts, then goes back.',
    archiveFileFailed: 'Usage history can’t be saved right now because its file in the settings directory can’t be read or written.'
  },

  update: {
    tipReady: 'Update available',
    tipDownloading: (percent: number) => `Downloading update ${percent}%`,
    tipInstalling: 'Installing update…',
    installFailed: 'Couldn’t install the update',
    toastUpToDate: (version) => `Agentshed is up to date (${version})`,
    toastFound: (version) => `Version ${version} found — downloading in the background`
  },

  planUsage: {
    days: (d, h) => (h === 0 ? `${d}d` : `${d}d ${h}h`),
    hours: (h, m) => (m === 0 ? `${h}h` : `${h}h ${m}m`),
    minutes: (m) => `${m}m`,
    resetsIn: (time) => `Resets in ${time}`,
    notStarted: 'Not started',
    startsOnUse: 'Starts with your next use',
    nameSession: '5-hour',
    nameWeekly: 'Weekly',
    nameDays: (n) => `${n}-day`,
    nameHours: (n) => `${n}-hour`,
    nameMinutes: (n) => `${n}-min`,
    fullSession: '5-hour limit',
    fullWeekly: 'Weekly limit (all models)',
    fullWeeklyModel: (model) => `${model} weekly limit`,
    fullLength: (name) => `${name} limit`,
    ageNow: 'just now',
    ageMinutes: (n) => `${n} min ago`,
    ageHours: (n) => `${n} h ago`,
    ageDays: (n) => `${n} ${plural('en', n, { one: 'day', other: 'days' })} ago`,
    tipShare: (name, left, used) => `${name}: ${left}% left (${used}% used)`,
    tipReset: (at, countdown) => `Resets ${at} (in ${countdown})`,
    tipRecorded: (side, age) => `${side} recorded this ${age}`,
    tipRead: (age) => `Read from OpenAI ${age}`,
    tipResetSince: (name, at, side) => `${name} reset ${at}, and ${side} has recorded no use since: 100% left`,
    tipNextPeriod: 'The next period starts with your next use',
    tipLastRecord: (age) => `The last record was ${age}`,
    tipResetSinceRead: (name, at) => `${name} reset ${at}, and no use has been read since: 100% left`,
    tipLastRead: (age) => `The last reading from OpenAI was ${age}`,
    tipSignInAgain: 'Sign in to Codex again to read its usage from OpenAI'
  },

  agents: {
    sideProjects: (projects) => `${projects} ${plural('en', projects, { one: 'project', other: 'projects' })}`,
    tabInstructions: 'Instructions',
    notDetected: 'No agent side’s data directory was detected on this machine',
    notDetectedHint: 'Install and use any of the agents; the overview appears at the next automatic scan (returning to this window triggers one)',
    archivedNote: (days, earliest) =>
      `For ${days} of those days (earliest ${earliest}) the source session files have already been auto-cleaned by the agent, so the numbers come from the local archive (hatched bars)`,
    byModel: 'By model (across projects; the Codex side approximates each session’s main model)',
    byProject: 'By project',
    moreRows: (n) => `${n} more`,
    fewerRows: 'Show less',
    notAProject: 'Not in the project list',
    unknownDirectory: 'Unregistered directories',
    unknownDirectoryTip:
      'Agentshed found no project for the directories of these sessions and does not tell them apart: their usage is counted together',
    undetected: 'Not detected',
    unreadableConversations: (n) => `${n} ${plural('en', n, { one: 'conversation', other: 'conversations' })} couldn’t be read`,
    unreadableTip: 'agy may have changed its conversation format in an update; their usage is not counted',
    emptyGlobalLib: 'Every side’s global library is empty',
    sideMismatch: (project) => `${project} does not belong to the agent side this skill lives on`,
    installed: (skill, project, side) => `Installed ${skill} → ${project} (${side})`,
    installedShared: (skill, project, sides) =>
      `Installed ${skill} → ${project}’s shared directory (by copy; loaded by ${sides})`,
    landingFailed: (skill, project, where, reason) => `${skill} → ${project} (${where}): ${reason}`,
    pickStale: 'Stale, disabled',
    pickLibrary: 'Global library, disabled',
    pickHasSame: 'Same name installed',
    grokBorrowHint: 'Grok reads Claude Code’s global skills / subagents / plugins / MCP at runtime; those borrowed components belong to the Claude side and do not join Grok’s lists',
    skillsHint: 'Merged into one list · click a row for package files · click a file to preview · no cross-side diff · plugins are read-only',
    levelPluginPkg: 'Plugin package', levelGlobalLib: 'Global library',
    installTo: 'Install to…',
    pickTarget: 'Choose a target project (installed by copy)',
    srcGlobalConfig: 'global config', srcPlugin: 'bundled with plugin',
    globalMcp: 'Global MCP',
    noGlobalMcp: 'No global MCP (project-level .mcp.json belongs to the project details)',
    noMcpSection: 'config.toml has no mcp_servers section',
    noAgMcp: 'No MCP servers (none in mcp_config.json, and no enabled plugin brings any)',
    mcpFromPlugin: (plugin) => `From the ${plugin} plugin`
  },

  instructions: {
    none: 'None',
    unreadable: 'The file cannot be read (permissions or I/O error)'
  },

  shell: {
    pickProject: 'Select a project to see its details',
    waitingUpdate: 'Showing previous data, waiting for an update',
    scanning: 'Scanning the agent sides…'
  },
  search: {
    title: 'Search',
    placeholder: (projects, sessions) =>
      `Search the questions in ${sessions} ${plural('en', sessions, { one: 'session', other: 'sessions' })} across ${projects} ${plural('en', projects, { one: 'project', other: 'projects' })}…`,
    placeholderNone: 'Search questions…',
    idle: 'Search what you asked in every project’s sessions.',
    idleSub: 'Click a hit to open that session at that question.',
    reading: 'Reading the sessions’ questions…',
    hitsFound: (hits, sessions, projects) =>
      `Found **${hits}** ${plural('en', hits, { one: 'hit', other: 'hits' })} · ${sessions} ${plural('en', sessions, { one: 'session', other: 'sessions' })} · ${projects} ${plural('en', projects, { one: 'project', other: 'projects' })}`,
    projectCounts: (sessions, hits) =>
      `${sessions} ${plural('en', sessions, { one: 'session', other: 'sessions' })} · ${hits} ${plural('en', hits, { one: 'hit', other: 'hits' })}`,
    noHits: (tab, fullText) =>
      `No hits. Only questions are searched here — to search answers and tool output, open the project and switch its “${tab}” tab to “${fullText}”.`,
    failed: 'This search could not be completed. Change the keyword to try again.',
    noSessions: 'No sessions to search yet.',
    noSessionsSub: 'Once an agent has had a conversation in a registered project, it can be searched here.'
  },
  skills: {
    searchPlaceholder: 'Search skills…',
    noNameMatch: 'No skill name matched',
    listFailed: (detail) => `Listing failed: ${detail}`,
    pillPlugin: 'Plugin', pillProject: 'Project', pillGlobal: 'Global', pillSymlink: 'symlink',
    pkgSummary: (files, size) =>
      `${files} ${plural('en', files, { one: 'file', other: 'files' })} · ${size}`,
    srcPluginPkg: 'Plugin package', srcProject: 'Project', srcGlobal: 'Global library',
    listing: 'Listing…',
    colFile: 'File', colLines: 'Lines', colSize: 'Size', colMtime: 'Modified',
    noPreviewable: 'No previewable text files in this package',
    tagEntry: 'Entry', close: 'Close', raw: 'Raw', preview: 'Preview',
    loading: 'Loading…', emptyFile: 'Empty file',
    installMissing: 'Install directory missing', pkgUnreadable: 'Skill package unreadable'
  },

  subagents: {
    noneGlobal: 'No subagent definitions on any side',
    globalHint: 'Sides merged into one list · same name on one row (no content diff) · click a row for the full definition',
    noDescription: '(no description)',
    noneProject: 'No subagent definitions at project or global level',
    projectHint: 'Effective view · project level shadows on both Claude and Codex · click a row for the full definition',
    levelProject: 'Project', levelGlobal: 'Global',
    overridesBuiltin: 'Overrides built-in', shadows: 'Shadows same name', shadowed: 'Shadowed by project level',
    metaShadows: ' · overrides a lower-level definition of the same name',
    metaShadowed: ' · shadowed by a project-level definition (not in effect)',
    noSideDef: 'No definition on this side', inherited: '— (inherited)',
    projectGroup: (dir) => `Project level · ${dir}`,
    globalGroup: (side) => `Global level · ${side}`
  },

  memory: {
    codexLegacy: 'Codex memory is not enabled; the entries above are leftover files in the directory.',
    codexEmpty: 'Codex memory is enabled but empty.',
    codexDisabled: 'Codex memory is not enabled — turn it on with the /memories command inside Codex, or via Settings → Personalization → Enable memories (experimental).',
    noneGlobal: 'No automatic memory in any project',
    globalHint: 'Most recently modified first · includes stale (badged) · click a row for its files, click a file for its content',
    stale: 'Stale',
    codexGlobalDir: 'Global memory directory', noMainFile: 'No MEMORY.md',
    noneProject: 'No automatic memory in this project yet',
    claudeOnly: 'Memory is a Claude-side mechanism (Codex memory is global — see the Memory tab on the global page)',
    mainTitle: 'MEMORY.md (main automatic memory file)',
    noMain: 'No MEMORY.md (topic files only)',
    topicsTitle: (n) => `Topic files (${n}) · click to view`,
    noTopics: 'No topic files',
    unreadable: (detail) => `File cannot be read: ${detail}`,
    loading: 'Loading…'
  },

  plugins: {
    projectMissing: '(project stale)',
    installMissing: 'Install directory missing (cache cleaned up) — only the registry record is visible; bundled components cannot be read',
    noBundled: 'None of the four bundled component types',
    codexCacheEnum: 'Cache enumeration',
    cachedVersions: (n) => `(${n} cached ${plural('en', n, { one: 'version', other: 'versions' })})`,
    cacheOnly: 'cache enumeration only',
    codexFoot: 'The Codex group lists only plugins present in the cache; there is no enabled/disabled semantics, and bundled skills can be previewed but are not merged into the Skills tab',
    codexFootDetail: '; Codex plugins take effect globally, with no project-level enablement semantics',
    claudeGlobalHint: 'Enablement basis: user layer · click a row to expand bundled components',
    noPlugins: 'No plugins installed',
    enabled: 'Enabled', notEnabled: 'Not enabled',
    claudeProjectHint: 'Enablement basis: this project’s effective set (local > project > user)',
    enabledShort: 'Enabled', disabledShort: 'Disabled',
    noLayerMentions: 'Not mentioned in any layer',
    verdictFrom: (verdict, layer) => `${verdict} — decided by the ${layer}`,
    layerLocal: 'local layer', layerProject: 'project layer', layerUser: 'user layer',
    fromMarketplace: (marketplace) => `From ${marketplace}`,
    inEffectGlobally: (marketplace) =>
      marketplace === null ? 'In effect globally' : `In effect globally · from ${marketplace}`
  },
  session: {
    forkPoints: (n) =>
      `This session has **${n} ${plural('en', n, { one: 'fork point', other: 'fork points' })}**. The chain shown is traced from the last message back along the parent links to the root — i.e. "what this conversation finally looks like"; abandoned branches are not shown.`,
    forkedFrom: 'This session was forked from',
    anotherSession: 'another session',
    parentTitle: (title) => `“${title}”`,
    forkedFromTail: '— the replayed prefix has been stripped, so only what follows this fork is shown below. **See that session for the earlier history**.',
    forkedFromCopiedTail: '— the copied history has been stripped, so only what follows this fork is shown below. **See that session for the earlier history**.',
    forkedFromGone:
      'This session was forked from a session that is **no longer on this machine** — the copied history has been stripped, so only what follows this fork is shown below.',
    stripUncertainOrphan:
      '**Uncertain prefix stripping**: this session was forked from a parent **outside the scan set** (its file was cleaned up, or it belongs to an unregistered project), so stripping could only be heuristic — **it may have stripped too much (losing messages) or too little (duplicates)**. Please check against the original. Not failing silently is the only guarantee available here.',
    stripUncertainMismatch: (parent) =>
      `**Uncertain prefix stripping**: the replayed segment does not line up entry by entry with the parent session “${parent}” (the parent log may have been rewritten), so only **the part that passes verification** was stripped — the beginning may duplicate the parent or be missing. Please check against the original.`,
    fetching: 'Fetching…',
    rebuilding: 'Index signature mismatch (the file was appended to or rewritten) → rebuilding the index for **this file only**…',
    turnFailed: (detail) => `This turn could not be fetched: ${detail}`,
    fetchedNote: (ms, bytes) =>
      `Fetched on demand in ${ms} ms · read only this turn’s byte range, ${bytes} — independent of total file size`,
    back: (project) => `Back to ${project} · Sessions`,
    backToSearch: 'Back to search results',
    goToProject: (project) => `Go to ${project} · Sessions`,
    goToProjectStale: (project) => `Go to ${project}`,
    headMeta: (side, questions, tok, mb, ago) =>
      `${side} · ${questions} ${plural('en', questions, { one: 'question', other: 'questions' })} · ${tok} tok · ${mb} · last active ${ago}`,
    sessionId: 'Session ID',
    sessionIdUnavailable: 'Session ID unavailable',
    idUnreadable: 'This session’s ID could not be read',
    copyId: 'Copy session ID',
    revealFile: 'Show the record file in Finder',
    copyResume: 'Copy resume command',
    resumeStale: 'The project directory no longer exists, so this command’s cd will fail',
    copyFailed: 'Copy failed: the clipboard refused it',
    revealFailed: (detail) => `Cannot show it in Finder: ${detail}`,
    cannotOpen: (detail) => `Cannot open this session: ${detail}`,
    mainline: (n, days) =>
      `Questions (main line) · ${n} ${plural('en', n, { one: 'question', other: 'questions' })}${days}`,
    dayCount: (n) => ` · ${n} ${plural('en', n, { one: 'day', other: 'days' })}`,
    expandAll: 'Expand all',
    collapseAll: 'Collapse all',
    ascending: 'Oldest first',
    descending: 'Newest first',
    dayGroup: (day, n) => `${day} · ${n} ${plural('en', n, { one: 'question', other: 'questions' })}`,
    foot: 'The main line lists only human questions; harness noise is not rendered. All questions are listed at once (their text is read by byte range on demand, independent of file size). Click a question to expand the whole turn in place: body, tool calls, subagent dispatches and reasoning blocks.'
  },

  turn: {
    typeSeparator: ', ',
    thinking: 'Thinking',
    thinkingSum: (chars) =>
      `${chars} ${plural('en', chars, { one: 'char', other: 'chars' })} · plain text available`,
    reasoning: 'Reasoning',
    reasoningSum: (n) =>
      `only ${n} ${plural('en', n, { one: 'heading', other: 'headings' })} · body unavailable`,
    reasoningNote:
      'Codex reasoning bodies are `encrypted_content` and are **never obtainable**. Below are the only plain-text headings in the record — **not equivalent** to Claude’s plain-text thinking, and not pretended to be.',
    input: 'Input',
    output: 'Output',
    empty: '(empty)',
    noOutput: '(no output recorded)',
    truncatedNote:
      'The output exceeded the agent’s per-entry cap, so the transcript **only stored a truncated version**; the original sits alongside under `tool-results/` (path shown above) and this product does not read it — what you see here is the truncated version, not claimed to be complete.',
    subSteps: (n) => `${n} ${plural('en', n, { one: 'step', other: 'steps' })} · no result`,
    dispatchPrompt: 'Dispatch prompt',
    innerSteps: 'Inner steps',
    unlinkedNote:
      'The inner steps of this dispatch are not shown here: either the record has **no stable reference chain** that would place them under it, or they sit in the subagent’s own record, which is not read. No speculative pairing is made; the full transcript is in its own file, if any.',
    backToMain: 'Back to main session',
    noReturn: '(no result)',
    unknownRecords: (count, types) =>
      `This turn contains **${count} ${plural('en', count, { one: 'unrecognised record', other: 'unrecognised records' })}** (types: ${types}) — kept as-is in the source file, not rendered. This usually means an agent update introduced a new record type.`
  },
  detail: {
    notInSnapshot: 'This project is not in the snapshot (select another project in the list)',
    copyPath: 'Copy project path',
    openDir: 'Open the project directory in Finder',
    dirGone: 'The project directory no longer exists',
    openDirFailed: (detail) => `Cannot open it in Finder: ${detail}`,
    staleTag: 'Stale',
    staleCause: (n) =>
      `Why stale: the project directory no longer exists (deleted or moved), while the {sides} ${n > 1 ? 'registries' : 'registry'} still ${n > 1 ? 'record' : 'records'} it.`,
    staleFx: 'Removing the records takes this row off the list; token totals and the trend are unaffected (the statistics are independent of the registries).',
    staleSend: 'Send this line to {sides} and let each of them delete it themselves:',
    stalePrompt: (p) => `My project "${p}" is stale (the directory no longer exists) — please remove its records from your configuration.`,
    staleCopy: 'Copy',
    staleCopied: 'Copied',
    staleCopyFailed: 'Copy failed',
    tabOverview: 'Overview',
    tabSkills: 'Skills',
    tabMcp: 'MCP',
    tabSessions: 'Sessions',
    tabInstructions: 'Instructions',
    byModel: 'By model',
    recentSessions: 'Recent sessions',
    noSessions: 'No sessions in this project yet',
    sessionCountNote: (n) =>
      `${n} ${plural('en', n, { one: 'session', other: 'sessions' })} in total — see the “Sessions” tab for all of them.`,
    noSessionsHint: 'No sessions in this project yet. They appear automatically once any agent side has a conversation in this directory.',
    searching: 'Searching…',
    noHits: 'No hits. Only questions are searched by default — try switching to “Full text”.',
    hitsFound: (hits, sessions) =>
      `Found ${hits} ${plural('en', hits, { one: 'hit', other: 'hits' })} · ${sessions} ${plural('en', sessions, { one: 'session', other: 'sessions' })}`,
    folded: (n) =>
      ` · ${n} ${plural('en', n, { one: 'hit', other: 'hits' })} folded away (replays or abandoned branches)`,
    recentFirst: 'Newest first',
    oldestFirst: 'Oldest first',
    forkUncertain: 'uncertain strip',
    hitCount: (n) => `${n} ${plural('en', n, { one: 'hit', other: 'hits' })}`,
    inBody: 'Body',
    sortNote: (order, n) =>
      `By last activity, ${order} · ${n} ${plural('en', n, { one: 'session', other: 'sessions' })}`,
    descending: 'descending',
    ascending: 'ascending',
    forkTip: 'This session was forked from another; the replayed prefix has been stripped',
    forkTipCopied: 'This session was forked from another; the copied history has been stripped',
    forkUncertainTip: 'The parent session is outside the scan set or fails verification, so the replayed prefix could only be stripped heuristically — some may remain (duplicates)',
    questionCount: (n) => `${n} ${plural('en', n, { one: 'question', other: 'questions' })}`,
    sessionsFoot: 'Only sessions of registered projects are listed; subagent and warm-up sessions are not listed separately, though their tokens still count — so this count and the denominator of the token cards above are not the same thing.',
    sessionsFoot2: '“Last activity” takes the largest timestamp inside the file, which is a different pipeline from the project list’s activity (which uses file mtime).',
    searchPlaceholder: (n) =>
      `Search across ${n} ${plural('en', n, { one: 'session', other: 'sessions' })} in this project…`,
    scopeQuestions: 'Questions',
    scopeFullText: 'Full text',
    levelPlugin: 'Plugin package',
    levelProject: 'Project level',
    levelGlobal: 'Global level',
    uninstall: 'Uninstall',
    uninstalled: (name) => `Uninstalled ${name}`,
    uninstallFailed: (name, reason) => `Couldn’t uninstall ${name}. ${reason}`,
    secClaudeProject: 'Project level · .claude/skills',
    secClaudeGlobal: 'Global level · Claude',
    secCodexGlobal: 'Global level · Codex',
    secShared: 'Shared · .agents/skills',
    secAgGlobal: 'Global level · Antigravity',
    secPlugin: 'Bundled in plugins · effectively enabled here (namespaced, read-only)',
    noSkills: 'No skills in effect for this project',
    confirmTitle: 'Uninstall the project-level skill?',
    confirmBody: 'The following directory will be deleted (handle your project’s git state yourself; no copy-diff check is performed):',
    confirmShared: (sides) => `This directory is loaded by ${sides}: once it is deleted, none of them has this skill.`,
    sideJoin: ' and ',
    cancel: 'Cancel',
    del: 'Delete',
    mcpTitle: 'Project level · .mcp.json (enabled/disabled comes from project settings)',
    noMcp: 'This project has no .mcp.json; see the Agents page for global MCP',
    mcpEnabled: 'Enabled',
    mcpDisabled: 'Disabled',
    mcpDefault: 'Default'
  },
  projects: {
    searchPlaceholder: 'Search projects…',
    filterAll: 'All',
    showStale: 'Show stale projects',
    noMatch: 'No matching projects',
    staleTag: 'Stale',
  },
  token: {
    winAll: 'Total · all history',
    winToday: 'Today',
    winD7: 'Last 7 days',
    winDays: (days) => `Last ${days} days`,
    winWeeks: (weeks) => `Last ${weeks} weeks`,
    winMonths: (months) => `Last ${months} months`,
    winAllWeeks: 'All weeks',
    winAllMonths: 'All months',
    compCacheRead: 'Cache reads',
    compUncached: 'Uncached input',
    /* Not bare “Output”: turn.output already renders that way, and the two name different things —
       a turn's reply text versus the tokens the model generated. English needs two words where the
       source language draws that distinction with two different words. */
    compOutput: 'Generated output',
    compTipCacheRead: (v) => `${v} · input served from cache, never recomputed`,
    compTipUncached: (v) => `${v} · cache writes included: everything the model read afresh this turn`,
    compTipOutput: (v) => `${v} · tokens the model generated`,
    byModelIn: (title, win) => `${title} · ${win}`,
    noUsageInWindow: 'No usage in the selected window',
    trendUnits: 'Trend grouping',
    trendUnit: { day: 'Day', week: 'Week', month: 'Month' },
    trendPrefix: 'Last',
    trendAll: 'all',
    trendSuffix: { day: 'days’ trend', week: 'weeks’ trend', month: 'months’ trend' },
    trendCounts: { day: 'Trend days', week: 'Trend weeks', month: 'Trend months' },
    trendContext: { day: '(local time zone)', week: '(Monday to Sunday)', month: '(calendar months)' },
    legendNote: {
      day: 'Bar height = daily total; segments = share per provider',
      week: 'Bar height = weekly total; segments = share per provider',
      month: 'Bar height = monthly total; segments = share per provider'
    },
    legendDimNote: {
      day: '; dimmed = outside the selected window',
      week: '; dimmed = weeks wholly outside the selected window',
      month: '; dimmed = months wholly outside the selected window'
    },
    tipTotal: (label, total) => `${label} · total ${total}`,
    tipSoFar: { week: ' (this week so far)', month: ' (this month so far)' },
    tipArchived: ' · archived (source files cleaned up)',
    tipArchivedDays: (days) =>
      `${days} ${plural('en', days, { one: 'day', other: 'days' })} archived (source files cleaned up)`,
    tipNoUsage: 'No usage',
    noModelData: 'No model data yet'
  },
  /** The display names that vary by language (the rest, such as Anthropic / Claude, are proper nouns and
   * are not translated) */
  label: {
    providerOther: 'Other',
    trendTotal: 'Total'
  },

  placeholder: {
    unreadableLine: '(this line can no longer be read)',
    untitledSession: '(untitled session)',
    unknownTool: '(unknown tool)',
    unknown: '(unknown)',
    codexGlobalMemory: '(Codex global memory)',
    truncated: '…(truncated)'
  },

  errors: {
    badArgs: (channel, field) =>
      field ? `Invalid call arguments: ${channel} (field ${field})` : `Invalid call arguments: ${channel}`,
    sessionNotWhitelisted:
      'This session is not in the allowed list — open the project details first',
    engineNotReady: 'The scan engine is not ready yet — please try again shortly',
    turnOutOfRange: (i, total) =>
      `Turn index out of range: ${i} (of ${total} ${plural('en', total, { one: 'turn', other: 'turns' })})`,
    turnTooLong: (size, limit) => `It is ${size}, over the ${limit} limit for one turn, so it was not read`,
    memoryFileNotWhitelisted: 'This memory file path is not in the allowed list',
    memoryFileUnreadable: 'This file can no longer be read (moved or deleted?)',
    pluginRootNotRegistered:
      'This plugin package root is not registered — wait for the scan to finish',
    projectNotOpened: 'The project is not open — open the project details first',
    projectNotListed: 'The directory is not one of the app’s projects',
    projectDirUnreadable: 'The project directory can no longer be read (moved or deleted?)',
    projectDirNotOpened: 'The system refused to open the project directory',
    skillPackageUnavailable: 'The skill package is unavailable or outside the allowed roots',
    skillFileNotWhitelisted: 'This skill file path is not in the allowed list',
    skillFileUnreadable: 'The skill file cannot be read',
    sessionNotIndexed: 'This session is not indexed — try again after the next scan',
    sessionFileUnreadable: 'The session file can no longer be read (moved or deleted?)',
    sessionMetaUnreadable: 'The session’s first-line metadata is unreadable, so the index cannot be rebuilt',
    sessionParseFailed: 'The session file cannot be read (has its format changed?)',
    prefsStoreNotReady: 'The preference store is not ready',
    prefsWriteFailed: 'The preference could not be saved',
    invalidPref: (field) => `Invalid preference value: ${field}`,
    contractMissing: (path) => `Received an invalid payload: ${path} is missing`,
    contractType: (path, expect) => `Received an invalid payload: ${path} should be ${expect}`,
    contractEnum: (path, value) =>
      `Received an invalid payload: ${path} has the value ${value}, which is not one of the allowed values`,
    untrustedSender: (sender) => `Untrusted IPC caller: ${sender}`,
    linkProtocolUnsupported: 'Unsupported link protocol',
    linkOutOfScope: 'The link target is outside the readable scope',
    skillBadName: 'Invalid skill name',
    skillStaleTarget: 'The target is a stale project (its directory no longer exists)',
    skillTargetNotProject: 'The target is not one of the app’s projects',
    skillTargetGlobalLibrary: 'Blocked: this would change a global library, and nothing was installed or deleted',
    skillMissingSource: (name) => `No such skill in the global library: ${name}`,
    skillCopyMissing: 'The project-level copy does not exist',
    skillConflict: 'Blocked: the target already has a project-level skill with this name, and nothing was overwritten',
    skillCopyFailed: 'Copy failed and was cleaned up',
    skillLinkLeadsNowhere: (link) => `The link ${link} leads nowhere, so nothing was installed`,
    skillLinkLeadsBack: (link) => `The link ${link} leads back into the skill, so nothing was installed`,
    skillDeleteFailed: (path) => `It could not be fully deleted: ${path}`,
    registryProjectsInvalid: 'The registry’s projects key is missing or not an object',
    registryUnreadable: (path) => `The registry cannot be read: ${path}`,
    registryParseFailed: (path) => (path ? `The registry is corrupt: ${path}` : 'The registry is corrupt'),
    subagentUnreadable: 'The file cannot be read (permissions or I/O error)',
    subagentTomlFailed: 'Failed to parse the toml (corrupt or a syntax error); Codex itself will not load it either',
    subagentMissingName: 'No valid name field (Codex will not load this file)'
  },

  subagentError: {
    unreadable: 'Unreadable',
    parseFailed: 'Parse failed',
    detail: (msg) => `${msg}. Other entries are unaffected.`
  }
}
