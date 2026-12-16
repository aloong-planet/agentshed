# Agentshed

[简体中文](README.md) · **English**

**Your coding agents, in full view.** A macOS app. See, across every project, which skills, plugins and
MCP servers Claude Code, Codex and other coding agents have installed, what they remember and how many tokens
they burned; revisit every session question by question, search what you asked across all of them, and install
skills from your global library into any project.

Website: [agentshed.aloongplanet.com](https://agentshed.aloongplanet.com)

![The Agents overview in Agentshed](docs/assets/readme/hero-en.png)

## What it does

### Every agent at a glance

- The Agents page opens first: every agent side's global picture on one screen, with its token totals for
  all history, today, the last 7 days and the span its trend shows.
- An agent that records its subscription usage on this machine, such as Claude Code or Codex, shows on its card
  the plan's name, how much of each limit window is left and when it resets. Claude Code's come from its own
  record, which Agentshed refreshes by running Claude Code's own usage command in the background after you use it;
  Codex's are the newer of OpenAI's reading and Codex's own record. The refresh and the reading from OpenAI can each be
  turned off in Settings.
- Its sections gather what the agents have globally: skills, subagents, plugins, MCP servers, memory and
  instructions.

### Every project in one list

- Every project any agent side has registered, one directory to one project, sorted by activity. Search by
  name or path, narrow the list to one agent side, and show or hide projects whose directory is gone.
- A project's page shows what that project has as it actually takes effect there — skills, subagents,
  plugins, MCP servers, memory and instructions — and its sessions. Its header copies
  the project's path in one click and opens its directory in Finder.

### Skills, subagents, plugins and memory

- Filter a skills list by name, and expand a skill to read its package's files.
- Install a skill from your global library into a project as a full copy, or uninstall a project's copy: the
  app shows what it will delete and asks first.
- The agent sides' subagents in one view, showing which one applies in a project.
- Plugins grouped by agent side, with how each is installed and whether it is enabled; expand one to see the
  skills, subagents, hooks and MCP servers it bundles, and read its skills before enabling it.
- Memory: what an agent remembers about each project, summarised and in full.

### Token usage

- Token consumption per project and across all of them, split by day, project and model, with a trend by
  day, week or month; by week and by month it can reach back over everything recorded.
- Each day's totals are archived, so the history survives an agent cleaning up or rewriting its own session
  files.

### Sessions

- A project's sessions, one per row with how many questions you asked. Open one to read it indexed by
  question, and expand a whole turn — its tool calls, subagents and reasoning — when you need it.
- Search a project's sessions by question, or in full text, and jump straight to the hit.
- A forked conversation shows only what is new since the fork, a branched one shows the branch you carried
  on, and anything that cannot be recovered is labelled.
- A session's page shows the session's own ID and copies it in one click; it can also show its record file in
  Finder, or copy a one-line resume command that changes into the project's directory and picks the conversation
  up in its agent's own command-line tool.

### Global search

- Search what you asked across every project's sessions from a page of its own, or with ⌘⇧F from anywhere.
  Hits are grouped by project, and a hit opens its session at that question, inside its project.

### The app itself

- Light or dark, or following the system, in one of three themes.
- The interface follows the system's preferred language by default, or the language you pick.
- A new version downloads in the background and installs with one click, or when you quit.

## What it reads, changes and sends

- It reads the files your coding agents leave on your Mac: their configuration, installed components,
  memories and session records.
- It writes to them only when you install or uninstall a skill in a project, and when it renews Codex's
  sign-in the way Codex itself does. It never changes an agent's configuration.
- It uses the network to check GitHub Releases for a new version of the app and download it, and to ask
  OpenAI for Codex's plan usage with Codex's sign-in. After you use Claude Code, it also runs Claude Code's own
  usage command in the background, which asks Anthropic. Each can be turned off in Settings. Nothing about your
  projects or sessions leaves your Mac.

## Download and install

Agentshed needs macOS 12 or later on an Apple Silicon (M-series) Mac.

1. Download the DMG from [the Agentshed website](https://agentshed.aloongplanet.com/) or from [GitHub Releases](https://github.com/aloong-planet/agentshed/releases).
2. Open it and drag Agentshed into your Applications folder.
3. Open Agentshed from Applications. The first time, macOS asks once whether to open an app downloaded from the internet, and notes that Apple checked it for malicious software and found none. Click Open.

## Development

Agentshed is an Electron app, built with pnpm 9 and Node.js 22. Its token engine is a Rust module built from source,
so Rust is needed too: with [rustup](https://rustup.rs) installed, the toolchain `engine/rust-toolchain.toml` pins is
fetched on the first build.

```sh
pnpm install
pnpm dev      # run the app, reloading as you edit
pnpm verify   # the full check: types, lint, unit tests, the engine's Rust tests, script tests, the copy
              # and language checks, the end-to-end tests on a fresh build, and a smoke run of the app
              # in development
```

- [`docs/specs/`](docs/specs/README.md): what the app does today, feature by feature, with the
  requirements behind each feature and its edge cases.
- [`docs/adr/`](docs/adr/README.md): the architecture decisions.
- [`docs/CONTEXT.md`](docs/CONTEXT.md): the vocabulary the code and the documents share.
- The website is built and deployed from the [aloong-planet-home](https://github.com/aloong-planet/aloong-planet-home) repository (`apps/agentshed/`); its requirements are in [`agentshed-site`](https://github.com/aloong-planet/aloong-planet-home/blob/main/docs/specs/agentshed-site.md).

## Licence

[MIT](LICENSE)
