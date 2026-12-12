<p align="center">
  <a href="https://scream.chat">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dots-dark.svg" />
      <img width="420" alt="SC CODE" src="assets/logo-dots-light.svg" />
    </picture>
  </a>
</p>

<p align="center"><b>A 24/7 coding agent that runs on your own computer.</b><br/>Hand it the problem. Go about your day; it keeps working. Your data stays on your machine. Enterprise-grade security.</p>

<p align="center">
  <a href="https://github.com/LIUTod/scream-code/releases/download/v0.22.2/SCCODE-V0.22.2-MAC.dmg"><img src="assets/readme/download-macos.svg" alt="Download for macOS" height="44" /></a>
  <a href="https://github.com/LIUTod/scream-code/releases/download/v0.22.2/SCCODE-V0.22.2-WINDOWS.exe"><img src="assets/readme/download-windows.svg" alt="Download for Windows" height="44" /></a>
  <a href="https://github.com/LIUTod/scream-code/releases/download/v0.22.2/SCCODE-V0.22.2-LINUX.deb"><img src="assets/readme/download-linux.svg" alt="Download for Linux" height="44" /></a>
  <a href="#command-line"><img src="assets/readme/download-cli.svg" alt="Install the command line" height="44" /></a>
</p>

<p align="center">
  Desktop <a href="https://github.com/LIUTod/scream-code/releases/tag/v0.22.2"><b>v0.22.2</b></a> (2026-12-12) ·
  English · <a href="README.zh.md">简体中文</a> ·
  <a href="https://scream.chat">scream.chat</a>
</p>

<p align="center"><img src="assets/readme/hero-en.png" width="920" alt="SC CODE for the desktop: sessions on the left, the conversation in the middle, the agent's workspace on the right" /></p>

<table>
<tr>
<td width="150" align="center"><a href="https://todapi.work"><img src="assets/sponsor-todapi.png" alt="todapi" width="130" /></a></td>
<td><b>Sponsor · <a href="https://todapi.work">todapi</a></b>: DeepSeek, Kimi, MiniMax and other models <b>from 10% of the list price</b>, one gateway and one key for many models, pay as you go. Thanks to todapi for sponsoring this project.</td>
</tr>
</table>

## What it does

| | |
| --- | --- |
| **Works while you are away** | Work handed to the background goes on with the window and the terminal closed, and picks up again after a power loss. Code changes happen in their own git worktree; anything irreversible, like a push, asks you first. |
| **Driven by a goal** | Give it a goal and it works round after round; an independent judge agent accepts the result, and a rejection must name the exact gap. |
| **A team of agents** | Coding, exploring, verifying and reviewing members work in parallel; the desktop's studio shows who is doing what and what they said. |
| **A browser made for the agent** | The built-in browser: the agent clicks, types and downloads by element number with a pointer you can watch, and you can take over at any time. |
| **Gets better with use** | Memory shared across sessions; a weekly self-review proposes improvements, and every change can be rolled back. |
| **Reachable anywhere** | Messages and approvals over Feishu and WeChat; 130+ model providers, or any OpenAI-compatible endpoint. |

## Design: a persistent agent runtime

<p align="center"><img src="assets/readme/architecture-en.png" width="920" alt="Figure 1: a persistent agent runtime, work that survives the window, the process and the machine" /></p>

Most agents keep their work in the window or terminal that started it: close it, crash it or lose the network, and the turn is gone. SC CODE gives the work to a **session** instead of a process: each session has exactly one owner at a time, is handed to an always-on host when you quit and taken back when you open it, and keeps its state on disk.

That changes what the agent can do: **unattended working time** is no longer cut short by the window, a crash, a dropped network or a reboot; **lost and duplicated work** drops to zero in the verified hand-off model, and a session never has two writers; **interruptions** come down to the steps that cannot be undone, while the rest proceeds. The hand-off protocol and the process lock are executable models explored over every interleaving; the checks found and fixed real races in the earlier protocols.

## Download

| | Installer | Runs on |
| --- | --- | --- |
| **macOS** | [`SCCODE-V0.22.2-MAC.dmg`](https://github.com/LIUTod/scream-code/releases/download/v0.22.2/SCCODE-V0.22.2-MAC.dmg), or the one-liner below | Apple silicon |
| **Windows** | [`SCCODE-V0.22.2-WINDOWS.exe`](https://github.com/LIUTod/scream-code/releases/download/v0.22.2/SCCODE-V0.22.2-WINDOWS.exe) | Windows 10 / 11, x64 |
| **Linux** | [`SCCODE-V0.22.2-LINUX.deb`](https://github.com/LIUTod/scream-code/releases/download/v0.22.2/SCCODE-V0.22.2-LINUX.deb) | Debian / Ubuntu, x64 |
| **Command line** | `npm install -g scream-code` | Node.js >= 22.19 |

Install on macOS in one line (recommended, no security prompt):

```bash
curl -fsSL https://github.com/LIUTod/scream-code/releases/latest/download/install-mac.sh | bash
```

> [!NOTE]
> The desktop builds are not yet signed by a platform vendor. A `.dmg` downloaded in the browser opens the first time with right-click → **Open**; on Windows, choose **More info → Run anyway** in SmartScreen. The desktop app ships its own runtime (no Node.js needed); [Git](https://git-scm.com/downloads) is recommended (background coding uses worktrees).

The command line and the desktop app run the same engine on the same `~/.scream-code` home: sessions, memory, skills and the background service are shared. Every version is on [Releases](https://github.com/LIUTod/scream-code/releases).

## Command line

```bash
npm install -g scream-code
scream                 # terminal UI
scream -C              # continue the last session in this folder
scream -p "fix lint"   # run one prompt without the UI
```

The first start opens the model setup (`/config`); switch models any time with `/model`. Editing files or running commands asks for your approval first. Work handed to the background goes on after you close the terminal; run `/service` once to have it start again after a reboot.

<details>
<summary><b>All slash commands</b> (type <code>/</code> to browse them too)</summary>

| Command | Description |
|---------|-------------|
| **Modes & execution** | |
| `/auto` | Toggle auto permission mode |
| `/yes` (`/yolo`) | Toggle auto-approve mode |
| `/ask` | Toggle read-only Q&A mode |
| `/bot` | Unattended mode: reversible actions run, irreversible ones are refused and land in "waiting for you" |
| `/goal [objective]` (`/goaloff`) | View/manage auto goals (goal-driven loop) |
| `/wolfpack` (`/wp`) | Toggle wolfpack mode: auto-approve + batch concurrency |
| `/rlm` | RLM mode: persistent Python workspace; `rlm()` spawns real recursive sub-agents |
| `/rlm-max-depth [N]` | Show or set the RLM recursion depth limit (0 = unlimited, the default) |
| `/script` | Script mode: run JavaScript in a sandbox that batches tool calls (on by default) |
| `/plan` | Toggle plan mode |
| `/fusionplan` (`/fp`) | Fusion plan mode (multi-agent parallel planning) |
| `/btw` | Ask a quick question without interrupting the conversation |
| `/eval` | Run end-to-end tests (agent health check) |
| **Resident & background** | |
| `/service` | Resident service: on/off, status, keep awake, daily token limit |
| `/jobs` (`/cron`) | Background jobs, this session's reminders, waiting for you: list, create, pause, delete, turn on the weekly self-review |
| `/tasks` (`/task`) | Browse background commands and sub-agents running in this session |
| `/line` | Feishu & WeChat channels: setup wizard |
| **Session** | |
| `/new` (`/clear`) | Start a new session in this workspace |
| `/sessions` (`/resume`) | Browse and restore sessions |
| `/compact` | Compact conversation context |
| `/fork` | Copy the session into a new branch |
| `/title` (`/rename`) | Set or show the session title |
| `/revoke [N]` | Undo the last N conversation rounds |
| `/export-md` (`/export`) | Export the session as Markdown |
| `/export-debug-zip` | Export the session as a debug ZIP |
| `/status` | Show session and runtime status |
| `/usage` | Show token usage and context window |
| `/budget` | Set a token limit for this session |
| **Memory & knowledge** | |
| `/memory` (`/memo`, `/mem`) `[query]` | Browse, search, inject memory memos; `/memory history` shows the change history |
| `/knowledge` (`/know`) `[query]` | Manage the local knowledge base (ingest / search / delete / stats) |
| **Models & configuration** | |
| `/model [alias]` | Switch model |
| `/config` (`/login`) | Configure model services: quick pick, custom DIY setup, or image generation (`/config image`) |
| `/logout` (`/disconnect`) | Remove configured models |
| `/language` (`/lang`) | Switch interface language |
| `/theme` | Set the terminal UI theme |
| `/permission` | Select permission mode |
| `/grants` | Review and revoke session approvals |
| `/editor` | Set external editor |
| `/settings` | Open UI settings |
| `/like` | Set your preferences (nickname, tone, more) |
| `/init` | Analyze the codebase and generate AGENTS.md |
| `/update` | Update to the latest version |
| `/version` | Show version info |
| **Extensions** | |
| `/plugin` (`/skills`, `/plugins`) | Skill center: activate, install, uninstall; Change history at the bottom |
| `/extension` | Code extensions: activate or deactivate a plugin entry point |
| `/make-skill` | Distill this session's approach into a skill |
| `/mcp` | Manage MCP servers (install / disable / uninstall) |
| **Interface & tools** | |
| `/search` | Search the conversation (same as `Ctrl+Shift+F`), Esc to close |
| `/trace` | View the session working trajectory |
| `/sidebar` (`/sb`) | Open/close the session status (`Ctrl+X`) |
| `/hl` (`/highlight`) | Toggle the faint band behind user messages (on by default) |
| `/blockrows` (`/rows`) | Adjust activity block rows (collapsed height / changed lines per edit / tool-result rows / reasoning rows) |
| `/codebg` (`/codeblock`) | Toggle the background behind code blocks |
| `/mermaid` (`/diagram`) | How mermaid blocks render: box-drawing frames / ASCII frames / source |
| `/snaptimer` (`/timer`) | Toggle the per-turn elapsed timer |
| `/copy` (`/yank`) | Copy the last reply to the clipboard |
| `/help` (`/h`, `/?`) | Show commands and shortcuts |
| `/hotkeys` (`/keys`) | Keyboard shortcut reference |
| `/exit` (`/quit`, `/q`) | Exit |

Skills work as commands too: `/skill:<name>`. For example, after image setup, `/image` or just ask for a picture.

</details>

## Documentation

[Background service](docs/host.md) · [Feishu / WeChat](docs/line.md) · [Configuration](docs/configuration.md) · [Skills](docs/skills.md) · [Plugins](docs/plugins.md) · [MCP](docs/mcp.md) · [Sessions](docs/sessions.md) · [Architecture](docs/architecture.md)

---

<p align="center">
  <a href="https://scream.chat">scream.chat</a> · <a href="LICENSE">MIT License</a> · Made with ❤️ by <a href="https://github.com/LIUTod">LIUTod</a>
</p>
