# scream-code Development Guide

> This guide covers the whole monorepo. Sections marked **apps/scream-code** are app-specific; the rest apply to all workspace packages.

## Table of Contents

1. [Workspace Overview](#workspace-overview)
2. [Code Quality & Style](#code-quality--style)
3. [TUI Sanitization](#tui-sanitization)
4. [Testing Guidance](#testing-guidance)
5. [Commands & Workflow](#commands--workflow)
6. [TUI File Layout (apps/scream-code)](#tui-file-layout-apps-scream-code)
7. [Module Responsibilities (apps/scream-code)](#module-responsibilities-apps-scream-code)
8. [ScreamTUI Internal Sections (apps/scream-code)](#screamtui-internal-sections-apps-scream-code)
9. [Where New Features Go (apps/scream-code)](#where-new-features-go-apps-scream-code)
10. [TUI Coding Conventions (apps/scream-code)](#tui-coding-conventions-apps-scream-code)
11. [How to Set Themes (apps/scream-code)](#how-to-set-themes-apps-scream-code)
12. [MCP (apps/scream-code)](#mcp-apps-scream-code)
13. [Slash Commands (apps/scream-code)](#slash-commands-apps-scream-code)
14. [Agent-Core Mechanisms](#agent-core-mechanisms)
15. [General Coding Requirements](#general-coding-requirements)

---

## Workspace Overview

### Packages

| Package | Path | Responsibility |
| ----------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------- |
| `agent-core` | `packages/agent-core/` | Agent runtime: turn loop, session, tools, MCP client, compaction, memory, goal/wolfpack |
| `ltod` | `packages/ltod/` | Multi-provider LLM client with streaming support |
| `jian` | `packages/jian/` | Execution environment abstractions (filesystem, process, sandbox) |
| `node-sdk` | `packages/node-sdk/` | Node.js SDK (`ScreamHarness`, `Session`) consumed by the app |
| `memory` | `packages/memory/` | Cross-session memory store and scoring |
| `knowledge` | `packages/knowledge/` | Local knowledge base: ingest, entity/event extraction, vector + graph search |
| `config`      | `packages/config/`      | Platform configuration, identity, model aliases, i18n dictionaries (`t()`) |
| `evals` | `packages/evals/` | Evaluation harness and edit benchmark |
| `apps/scream-code` | `apps/scream-code/` | CLI and terminal UI application (`scream` command) |

### Terminology

- When the user says **"agent"** or **"session"**, they mean the `packages/agent-core` runtime (`Session`, `Agent`, turn loop), not the assistant.
- **"app"** / **"TUI"** / **"CLI"** refers to `apps/scream-code`.
- **"SDK"** refers to `@scream-code/scream-code-sdk` exported from `packages/node-sdk`.
- **"LLM layer"** refers to `packages/ltod`.
- **"memory"** refers to `packages/memory` task-experience records.

### Cross-package Import Rules

- `apps/scream-code` must use core capabilities **only through `@scream-code/scream-code-sdk`**. Never import `@scream-code/agent-core` directly in app code (enforced in CI by `scripts/check-import-boundary.mjs`).
- `packages/agent-core` must not depend on `apps/scream-code`.
- Prefer package-local imports. When crossing packages, import from the package's public `index.ts` or documented subpaths.
- For Node built-ins, prefer namespace imports: `import * as fs from 'node:fs/promises'`, `import * as path from 'node:path'`.

### agent-core intra-package dependency direction

`packages/agent-core/src` top-level directories form three layers (dependencies may only point downward):

- **Support layer** (any layer may depend on it; must not depend upward): `utils/` `errors/` `flags/` `logging/` `config/` `profile/` `lsp/` `markit/`
- **Orchestration layer** (depends on support-layer and tool-layer public contracts): `agent/` `session/` `rpc/` `loop/`
- **Tool layer** (depends on the support layer and the public contracts of `loop/` and `agent/tool`): `tools/` `mcp/` `plugin/` `skill/`

Rules:

- `import type` across layers is allowed (types are erased at compile time — no runtime coupling): the tool layer may `import type` orchestration-layer types (`GoalSnapshot`, `PlanData`, `CronManager`, `ContextMessage`, etc.), but must not `import type` private implementation details of orchestration-layer class instances.
- The tool layer must NOT **value-import** orchestration-layer runtime implementations (`agent/goal`, `agent/context`, `agent/plan`, `agent/cron` class instances and constants). Tools that need agent state should go through the execution context (`ToolContext`) first; the ~18 existing constructor-injected `Agent` references are a legacy pattern — new code should avoid reading state directly from inside the agent; constants a tool needs should live in the tool or be exported via an explicit orchestration-layer contract.
- `agent/` may value-import `tools/` (existing pattern, including deep paths like `tools/cron/*`, `tools/support/*`; prefer public entry points in new code).
- **Existing exception (do not add new ones)**: `agent/cron/manager.ts` value-importing `tools/cron/` clock/scheduler/cron-fire-xml/persist/session-store is a legacy implementation-reuse exception; new code must not copy it; prefer moving shared logic to the support layer or local to `agent/cron`.
- Before adding a cross-layer **value import**, first explain why it cannot be solved via `ToolContext` or a local constant.

---

## Code Quality & Style

- **Lint warning budget**: the oxlint warning count is locked to `scripts/lint-baseline.json` and enforced by `scripts/lint-ratchet.mjs` in CI — only down, never up. `import/no-cycle`, `import/no-self-import`, and `no-console` inside `apps/scream-code/src/tui/` are hard errors (the cycle check stays disabled in test files, pre-existing).

### TypeScript

- Avoid `any`. If unavoidable, add a short comment explaining why.
- Keep the codebase erasable-TypeScript compatible (Node strip-only): do **not** introduce `enum`, `namespace`/`module`, `import =`, or `export =` — constructs that need JS emit. Use string-literal unions instead of `enum`. The current codebase has zero `enum` usages; keep it that way.
- Do **not** introduce new `ReturnType<>` usage for new code; prefer explicit type names. Existing uses (e.g., timer IDs) should migrate to named aliases when touched.
- Avoid inline type imports such as `import('pkg').Type` or `import('./module').Type`. Use top-level imports.
- Optional object properties: pass `undefined` directly — do not use conditional spread.
- Internal methods with only a single parameter should not be turned into options objects just for stylistic uniformity.
- Except for a package's own public `index.ts`, internal `index.ts` barrels should prefer `export * from './module'`.

### Classes

- The current codebase uses `private readonly` for internal class state. Keep this style within a file; do not mix `private readonly` and native `#private` fields in the same component.
- Constructor parameter properties are fine (e.g., `constructor(private readonly host: Host)`).
- Leave externally accessible members bare (no `public` keyword).

### Promises & Async

- New code should prefer `Promise.withResolvers()` when it simplifies control flow. Do not refactor existing `new Promise` code purely for style.
- In Bun contexts, prefer `await Bun.sleep(ms)` over `new Promise(r => setTimeout(r, ms))`.

### Prompts & Static Copy

- Tool descriptions and system prompts live in `.md` files next to the code that uses them.
- Import them through the project's raw-text loader, e.g.:
  ```ts
  import DESCRIPTION from './tool.md';
  ```
  Do not inline multi-line prompts as template literals.
- UI copy, option labels, help text, and dialog titles should stay next to the component or command that uses them. Do not centralize them into a global "copy constants" module.
- **Language**: anything a *user* reads goes through `t('key', { params })` with an entry in both `packages/config/src/i18n/locale/en.ts` and `zh.ts` (the placeholders must match) — never a Chinese or English literal in a component, command, or CLI option. Text the *model* reads (injected reminders, tool results, instructions sent through `session.prompt`) is English, like the system prompt. Two tests enforce this: `apps/scream-code/test/i18n-call-sites.test.ts` (every literal `t()` key exists and every `{placeholder}` is supplied — a typo is otherwise silent and the user reads the raw key) and `apps/scream-code/test/i18n-hardcoded-text.test.ts` (no CJK outside comments in `apps/scream-code/src`, except the files listed there with a reason, e.g. `line/`, which replies to Chinese chat platforms). Rebuild `packages/config` after editing the dictionaries (see the dist rebuild rule).
- `system.md` opens with the **capability-first rule** (right after the primary-goal paragraph), unconditionally: take stock of what already exists — the product surface this prompt describes, tools, skills, subagents, memory, knowledge, session facilities — and start from whatever covers the task; add or change only the part nothing covers. It sits **outside** the `{% if IS_MAIN %}` block on purpose, so specialists inherit it too, and it points at the existing sections (`Product Documentation`, `Product Command Index`, `Suggesting Capabilities`, `Skills`, `Self Assets`) instead of restating them. `test/profile/default-agent-profiles.test.ts` locks both the wording and the main/specialist reach.

### Logging

- **Never use `console.log` / `console.warn` / `console.error` in TUI components or render paths** — it corrupts terminal rendering.
- `console.log` is allowed only in CLI-only, non-interactive flows (e.g., `channel-setup.ts`).
- Runtime errors should go through the logger or be written to the app log file, not printed to stdout/stderr.
- Existing `console.error` in `apps/scream-code/src/tui/tui-state.ts` should be treated as a legacy escape hatch, not a pattern to copy.

### Generated Files

- `dist/`, `.turbo/`, and build artifacts are generated. Never hand-edit them.
- `packages/agent-core/src/tools/builtin/**/*.md` are hand-authored prompt files; edit them directly.

---

## TUI Sanitization

All text rendered in the TUI must be sanitized. Raw content — file contents, error messages, tool output, paths — breaks terminal rendering: tabs create visual holes, long lines overflow, and absolute paths leak the home directory.

**Rules:**

- **Tabs → spaces** via `replaceTabs()` (from local TUI render utils).
- **Truncate** lines with `truncateToWidth()` / `ui.truncate()`. Reuse existing `TRUNCATE_LENGTHS` constants; do not invent ad-hoc numbers.
- **Shorten paths** with `shortenPath()` (replaces home with `~`).
- **Apply to every render path**, not just the happy path:
  - Success output (file previews, command output, search results).
  - **Error messages** — these often embed file content (e.g., patch failure messages include unmatched lines). If a message contains file content, run `replaceTabs()` and truncate.
  - Diff content (added and removed).
  - Streaming previews.

**Streaming tool previews:** Tool-call previews can have multiple render paths. If you add preview-only fields or depend on partially streamed args, update every path — not only the final renderer. Verify both live streaming and rebuilt transcript paths after any preview change.

---

## Testing Guidance

Test the contract the system exposes — not the easiest internal detail to assert.

- Issue-specific regression tests go under `packages/*/test/**/regressions/<issue-number>-<short-slug>.test.ts` (name includes the issue number so failures trace back to the report). General tests live next to the code they cover.

- Every new test must defend one **concrete, externally observable contract**: behavior, output shape, state transition, error mapping, or a regression-prone parsing boundary. If you cannot name the contract, do not add the test.
- No placeholder tests, tautologies, or "the code ran" assertions (`expect(true).toBe(true)`, bare `not.toThrow()`, non-empty string checks, length-grew checks, "prompt exists" checks without semantic assertion).
- Prefer contract-level tests over implementation details. Avoid asserting internal helper wiring, field assignment, singleton identity, incidental ordering, prompt boilerplate, or passthrough option forwarding unless another component depends on that exact detail.
- Don't duplicate coverage across abstraction levels. If an integration test already proves the behavior, drop the narrower unit test that restates it through mocks.
- Tests **must be full-suite safe**, not just file-local safe. No long-lived file-wide mutations of `Bun.*`, `process.platform`, `process.env`, or `Bun.env` when a narrower seam exists. Prefer per-test `vi.spyOn(...)` with `vi.restoreAllMocks()` in `afterEach`.
- **Never use `mock.module()`**. It mutates the global module registry and leaks across files. Use `spyOn` on the imported module object instead.
- For lifecycle/stateful code, prefer one test per invariant or transition over several tiny tests asserting one field each from the same transition.
- **HOME isolation**: `build/isolate-home.ts` (shared repo infra, same directory as `raw-text-plugin.mjs`) redirects `HOME`/`TMPDIR`/`USERPROFILE` to a one-shot tmp dir and is wired into `packages/{jian,config,memory,knowledge,ltod}/vitest.config.ts`. `agent-core` and `apps/scream-code` still isolate only `SCREAM_CODE_HOME` (their suites assert real-homedir paths, e.g. `test/mcp/oauth-store.test.ts`, `apps/scream-code/test/utils/paths.test.ts` — extending the isolation there requires updating those assertions first).
- For error handling, trigger the real failure path and assert the surfaced contract — don't instantiate error classes directly or inspect internal metadata.
- Smoke tests are acceptable only when they catch a failure mode narrower tests would miss. "Package boots" or "command starts" alone is not enough.
- Assert exact strings, ordering, and formatting only when downstream code parses or depends on the exact bytes. Otherwise assert semantic content.
- Compile-time guarantees → type checks/type tests, not runtime placeholders.
- Don't add tests for tiny low-risk changes unless they protect a real contract or fix a regression-prone edge case.
- Prefer focused package-local verification for the changed area.

### Test Placement (apps/scream-code)

- Component behavior tests live next to the corresponding component's tests.
- Command parsing tests go under `test/tui/commands/`.
- reverse-rpc tests go under `test/tui/reverse-rpc/`.
- Pure utility tests go next to the corresponding utils tests.
- Do not create a generic `some-feature.test.ts` just to land a small feature.

---

## Commands & Workflow

- **Never commit, push, or publish unless explicitly asked.**
- Type-check: `bun run typecheck` (per package) or the workspace check command.
- Tests: `bunx vitest run` (package) or `bun run test` (workspace).
- Build: `bun run build`.
- Do not run raw `tsc` directly.
- **Dist rebuild rule (runtime uses build output, not `src/`)**: after changing `packages/config` (i18n/locales), `packages/node-sdk` (e.g. permission-mode validation), or `packages/agent-core`, run `pnpm --filter @scream-code/<pkg> run build` so their `dist/` is fresh. `apps/scream-code` bundles workspace deps into its own `dist/` via tsdown — after any package-level change that the app consumes (including error-message text), also run `pnpm --filter scream-code run build`, otherwise the running TUI keeps executing stale inline copies (symptom seen in practice: a fixed validation message still reports the old wording).

### Dependency Install Scripts

`pnpm-workspace.yaml` sets `onlyBuiltDependencies: []`: dependency install scripts are denied by default. Nothing in this workspace needs to run code at install time, and a failing `postinstall` in a transitive dependency can silently break a feature (an optional runtime once downloaded a GPU bundle, and when that download failed npm pruned the whole optional chain). If a dependency genuinely must build at install time, add it to that list in the same PR that introduces it and state why — never flip the list to a wildcard.

### Changesets

When generating a changeset (`.changeset/*.md`), never decide on a `major` bump on your own. `major` is reserved for breaking changes — renamed or removed commands/arguments, removed public APIs, changed behavior semantics, or incompatible user configuration. When you judge a change to meet the major criteria, stop and ask the user for confirmation first; only write `major` after they explicitly agree. Otherwise default to `minor` (fall back to `patch` when the change is clearly a fix with no new surface).

### Releasing

Releases are manual.

- **Lockstep versioning**: the root `package.json`, the 8 `packages/*` and `apps/scream-code` (10 files) carry one version. Only `apps/scream-code` (`scream-code`) is published to npm; the other 9 are private.
- **Steps**:
  1. Bump: one commit `chore(release): bump packages to X.Y.Z` that sets `version` to `X.Y.Z` in all 10 `package.json` files.
  2. Publish `scream-code` to npm (`pnpm publish` in `apps/scream-code`, or the root `pnpm run publish`, which runs every check first and then `changeset publish`). The package's `prepublishOnly` (`scripts/verify-publish.mjs`) syncs the README and product docs into the package, rebuilds, and checks the built version.
  3. Tag the release commit `vX.Y.Z` (with the `v` prefix).
  4. Delete the `.changeset/*.md` files that shipped; the ones left describe unreleased changes (`.changeset/README.md`).
- Every push to `main` runs the pre-release checks in `release.yml`; its "Create Release Pull Request" job runs only on manual dispatch and is not part of the flow. There are no `CHANGELOG.md` files.

### Git

- **Never commit, push, or publish unless explicitly asked** (see above). When committing is asked for:
  - Stage only files you changed in this session — explicit `git add <path>`; **never** `git add -A` / `git add .`.
  - Run `git status` before committing and verify the staged set contains only your files.
- Never run: `git reset --hard`, `git checkout .`, `git clean -fd`, `git stash`, `git commit --no-verify`.
- If a rebase/merge conflict occurs, resolve only files you modified; if a conflict is in a file you did not touch, abort and ask the user.
- Never force-push.

### Dependency Safety

- Treat npm dependency and lockfile changes as reviewed code. Direct external dependencies currently use caret ranges (`^x.y.z`) — keep that convention, but never upgrade a batch of deps blindly.
- Before upgrading behavior-sensitive dependencies (network stacks, parsers, SDKs), read the target version's changelog and evaluate functional impact — do not apply blindly.
- Lockfile changes ship with the code that caused them and are reviewed like code; never commit lockfile changes silently.

---

## TUI File Layout (apps/scream-code)

`apps/scream-code` is the terminal UI / CLI app. The entry chain is:

`src/main.ts` -> `src/cli/commands.ts` -> `src/cli/run-shell.ts` -> SDK `ScreamHarness` -> `src/tui/scream-tui.ts`

Main directories:

- `src/constant/`: non-copy constants shared by CLI/TUI — product, protocol, paths, terminal control, updates, and so on.
- `src/cli/`: command-line arguments, subcommands, and CLI startup.
- `src/tui/`: the interactive terminal UI.
- `src/tui/scream-tui.ts`: the TUI master assembler, responsible for wiring state, layout, editor, session, SDK events, and dialogs together.
- `src/tui/commands/`: slash command definitions, parsing, ordering, and dynamic skill command generation.
- `src/tui/components/`: pi-tui components, organized by UI type.
- `src/tui/constant/`: non-copy constants reused across TUI modules — symbols, terminal sequences, render sizing, streaming-arg match rules, and so on.
- `src/tui/components/chrome/`: persistent UI chrome — footer, todo panel, welcome, loader, device code.
- `src/tui/components/dialogs/`: selectors, approval panels, question popups, and settings popups that temporarily replace the editor.
- `src/tui/components/editor/`: the custom input box and the file mention provider.
- `src/tui/components/media/`: image, diff, code highlight, and other media displays.
- `src/tui/components/messages/`: message blocks in the transcript — assistant, user, tool call, thinking, usage, subagent, and so on.
- `src/tui/components/panes/`: right-side / activity-area panes such as the activity pane and queue pane.
- `src/tui/components/sidebar/`: the session-status sidebar (`Ctrl+X`, `/sidebar`): `session-status.ts` (the column, the heatmap, the data types) and `sidebar-manager.ts` (open state, width, data provider).
- `src/tui/reverse-rpc/`: the adapter layer that bridges SDK approval/question callbacks to the UI.
- `src/tui/theme/`: themes, color tokens, style helpers, and the pi-tui markdown theme.
- `src/tui/utils/`: TUI-only utility functions.
- `src/utils/`: app-wide utilities — clipboard, git, history, image, process, usage, and so on.

---

## Module Responsibilities (apps/scream-code)

- `cli` only interprets command-line input, assembles startup arguments, and invokes the TUI. Do not put TUI interaction logic into the CLI.
- `ScreamTUI` coordinates; it does not accumulate complex business rules. New logic that can be tested independently should be split into `commands`, `components`, `reverse-rpc`, or `utils` first.
- `commands` only owns slash-command declaration, parsing, and the parsed-result types. The actual execution can be dispatched from `ScreamTUI`, but complex logic should continue to sink downward.
- `components` only handle presentation and local interaction; they must not call the SDK directly, and must not read or write session state directly.
- `reverse-rpc` converts SDK approval/question requests into the data shape a UI panel/dialog needs, and converts the user's choice back into an SDK response.
- `theme` is the single source of truth for colors and styles. Components must not bypass the theme system and use chalk named colors directly.
- `utils` holds utility functions with no UI-state dependency. Logic that needs `TUIState` or a component instance must not live under app-level `src/utils`.
- Resume replay orchestration lives in the `Session Replay` section of `ScreamTUI`, because it intentionally drives the same stateful render hooks as live events. Stateless replay parsing, limiting, and projection helpers belong in `src/tui/utils/message-replay.ts`.
- `apps/scream-code` may only use core capabilities through `@scream-code/scream-code-sdk`. Do not import `@scream-code/agent-core` directly in app code.

---

## ScreamTUI Internal Sections (apps/scream-code)

`src/tui/scream-tui.ts` is large. When you modify it, place code into the existing responsibility section — do not just drop it where it happens to be convenient.

- Types and state creation: `ScreamTUIStartupInput`, `TUIState`, `createInitialAppState`, `createTUIState`. Before adding new global UI state, decide whether it really belongs in `TUIState`.
- Startup helpers: slash commands, autocomplete, skill commands, input history.
- Lifecycle: `start`, `init`, `stop`. They only handle startup/shutdown order — do not stuff feature implementations into them.
- Layout and editor: `buildLayout`, `setupEditorHandlers`, external editor, clipboard image, exit shortcuts.
- User input: `handleUserInput`, `executeSlashCommand`, `handleBuiltInSlashCommand`, `sendNormalUserInput`.
- Sending and queueing: `enqueueMessage`, `sendMessageInternal`, `sendMessage`, `steerMessage`, `finalizeTurn`.
- Session management: create, restore, switch, close, sync runtime state, subscribe to session events.
- Session replay: hydrate resume snapshots, drive replay records through live render hooks, and clean up transient replay state.
- Event routing: `handleEvent` only dispatches; concrete events go into the corresponding `handleXxx`.
- Streaming rendering: assistant delta, thinking, tool call, tool result, compaction, subagent, background agent.
- Transcript: `createTranscriptComponent`, `appendTranscriptEntry`, the activity block (reasoning, tools, subagents).
- Activity / queue / footer: `updateActivityPane`, `resolveActivityPaneMode`, `updateQueueDisplay`, terminal progress.
- Dialogs / selectors: help, session picker, memory picker, editor/model/thinking/theme/permission/settings selectors, approval / question panels.
- Slash command handlers: `handleThemeCommand`, `handleModelCommand`, `handlePlanCommand`, `handleCompactCommand`, `handleLoginCommand`, and so on.

If a section keeps growing, split pure functions, state projections, presentation components, and handler logic into the corresponding directories rather than continuing to expand `ScreamTUI`.

---

## Where New Features Go (apps/scream-code)

The feature type decides where it lands:

- New CLI arguments: change `src/cli/commands.ts` / `src/cli/options.ts`, then pass them into the TUI via `src/cli/run-shell.ts`. Do not let the CLI operate on the session directly.
- New CLI subcommands: put them under `src/cli/sub/`, with non-interactive command logic only; when SDK access is needed, go through `@scream-code/scream-code-sdk`.
- New slash commands: first change definition, parsing, and types under `src/tui/commands/`; put the execution entry into the slash-command handler section of `ScreamTUI`; split complex execution logic into `utils` or focused components when it has no reason to stay in `ScreamTUI`.
- New skill-derived commands: hook into `buildSkillSlashCommands` / the skill command map — do not hard-code a single skill.
- New transcript message types: define the data shape in `src/tui/types.ts`, add or extend a component under `components/messages/`, and register the renderer in `createTranscriptComponent`.
- New tool-result display: prefer extending `components/messages/tool-renderers/registry.ts` and the corresponding renderer; do not stack branches inside `ToolCallComponent`.
- New popup / selector: put it under `components/dialogs/` and mount it via `mountEditorReplacement`; if the trigger comes from an SDK callback, also check whether `reverse-rpc/` needs an adapter/controller/handler.
- New SDK event handling: add the dispatch in `handleEvent`, then add the corresponding `handleXxx`. If the event simply maps to a transcript entry.
- New session start / resume behavior: put it in the session management section, keeping `init` focused only on startup orchestration. New resume replay behavior belongs in the `Session Replay` section and should reuse live rendering paths where possible.
- New status bar, activity area, or queue display: change `chrome/footer`, `panes/status-bar-pane`, `panes/queue`, and the corresponding `updateXxx` method. **Each fact is said once, in one place.** The status row above the editor is a single line (`StatusLine`) that says only what is going on *now*: working → pulse wave + `<phase> · <elapsed>` in `textDim` grey, so it never glares (read live from `utils/status-text.ts`, so the clock moves without a rebuild; the reconnect detail replaces it, in `warning`); blocked → `◆ 等待批准 · 4m` / `◆ 等待回答` / `◆ 压缩中` (`warning`, bold — the row used to be empty exactly when the person is needed); idle → `Tips  <tip>` on the left and `Ctrl+B 关闭` fixed on the right while the chat is empty. The scroll cue is the only chip that shares this row. **Notices live in the footer, not here.** `utils/notice-board.ts` is the single notice slot: a key (a newer notice replaces the older with the same key), a priority (lower first: reminder 1, MCP failed 2, MCP auth 2.5, collaboration 3, MCP progress 4) and its own TTL; `top()` is what the footer draws, and the next one takes over when it expires. Callers keep the same host methods (`showCollabActivity`, `showReminderActivity`, `showMcpNotice` / `clearMcpNotice`); `clearStatusActivity()` drops them all. No hardcoded greys: colours come from the theme (`textDim` / `textMuted` / `warning` / `success` / `accent`). `hidden` (a dialog owns the screen) renders an empty row but the dock still reserves one line — `minSize: 0` was rejected because the dock's shrink pass would then squeeze the row to nothing while long output grows the editor. The wave's colour is a silence report over the **model** stream only (green hold 10s → yellow 15s → deep red 25s, `utils/wave-color`): any tool call in flight — arguments still streaming in (`调用中`, judged from `hasInFlightToolCalls()`, which counts previews) or the process running (`执行中`) — keeps it on the brand colour, because a quiet build is local work and a call the user is watching fill out is not a dead connection. The retired `ActivityPaneComponent` is gone — don't reintroduce it.
- **Status row fitting & motion**: the one-line status row is fitted through `fitRow` (`utils/fit-row.ts`, the same engine as the footer): pulse wave (rank 0, `keep`, never dropped) > scroll cue > phase text / tip; an item shrinks through its variants (a tip is cut with a single `…` at 70 → 50 → 34 → 22 columns), then drops whole — never a bare `...`, never mid-word into the close key (the close key gives way first). The row is drawn at every width (the footer never carries the work state). While working its right side offers `Esc 中断` in the quiet tones — the first item to give way, and hidden while a picker or a panel that replaced the editor owns the keys (`keysTaken`), because Esc closes that instead. **One motion setting** lives in `utils/motion.ts`: `SCREAM_MOTION=off` and its older name `SCREAM_REDUCED_MOTION=1` both turn decoration off (`motionEnabled()`), `SCREAM_SPINNER_INTERVAL_MS` retunes spinners or, at `0`, stops them (`spinnerPeriodMs()`, which is `undefined` whenever spinners must stay still). Every animated component asks that setting and keeps no private switch: spinners (status-bar wave, thinking block, activity group, background-agent notice, moon loader) start no timer and keep their first frame when `spinnerPeriodMs()` is `undefined`, and use its value instead of a literal cadence; blinks and pulses (compaction bullet, approval panel, question dialog, welcome intro and glances, balance flash) check `motionEnabled()`; the stream fade goes through `isReducedMotion()`, which defers to the same setting. **A new animated component must do the same** (`test/tui/components/motion-gating.test.ts` lists them). Information that merely changes over time is not decoration: the footer's only decoration is the model name's glow while a turn runs (green `shimmerText` while the model works, blue `shimmerTextWithPalette` peaking at `planMode` while a tool runs; one steady colour of the same hue with motion off), and its clock repaints at 30 frames a second only while that glow moves, otherwise once a second whatever the motion setting (the goal clock, and the status row's phase clock with motion off). Context gauge colours come from `utils/context-level.ts` (share OR absolute tokens, whichever trips first).
- New configuration option: first change the read/write and schema in `src/tui/config.ts`, then wire the settings UI; when persistence is needed, go through `saveTuiConfig`.
- New constants: constants shared by CLI/TUI and not copy belong in `src/constant/`; non-copy constants reused only within the TUI belong in `src/tui/constant/`. Component-local copy, option labels, help descriptions, dialog title/footer text — keep these next to the corresponding component or command, do not centralize them into a global copy constants module.
- New general-purpose capability: if it does not depend on TUI state, put it under `src/utils/`; if it depends on TUI state or a component, put it under `src/tui/utils/`.

---

## TUI Coding Conventions (apps/scream-code)

- Do not over-encapsulate, especially for one- or two-line functions — do not introduce a two-layer wrapper, just inline.
- Functions with no state / UI side effects do not belong as private methods on the `ScreamTUI` class; put them in external utils.
- Constants must live in the corresponding `constant` directory; they must not be scattered through component or logic code.
- Inside `handleInput(data)`, when comparing a printable character (letter, digit, space, punctuation), it is **forbidden** to write literal comparisons such as `data === 'q'`. With the Kitty keyboard protocol enabled in terminals like VSCode, these keys are sent as CSI-u sequences (e.g. `\x1b[113u`), and a bare comparison will never match. Decode with `printableChar(data)` from `src/tui/utils/printable-key.ts` first, then compare; function keys continue to use `matchesKey(data, Key.*)`; control characters (codepoint < 32) may still be compared against the raw `data`. `test/tui/printable-key-guard.test.ts` enforces this in CI.

- **The session-status sidebar is one borderless, scrollable column** (`components/sidebar/session-status.ts`): title and a calendar heatmap drawn the way the reference project draws its activity map (**a column a day**, weeks across up to a year, at least ten, Monday/Wednesday/Friday down, five shades `░▒▓█` by the quartiles of the used days in the brand colour, unused days a quiet dot, a blank row above the legend) — with one deliberate difference: **each month is written above the week that holds its first day**, not spread evenly (a month is 4.3 weeks, so an even spread drifts from the real dates by the end of a year); a name that would touch the next one drops the older month. The model share bars are `▇` tiles (seven eighths of the cell's height) so three bars do not fuse into one staircase. **Month and weekday names follow the interface language**: `sidebar.month_N` / `sidebar.weekday_N`, `8月` and `周一` in Chinese, `Aug` and `Mon` in English, usage numbers, a live block (first-token time with a ten-sample trend, one background-jobs row only while there are jobs, session numbers only after the first request, running agents only, the goal on two rows), then the last 30 days' model shares. Rules: **a thin `│` on the left and no other border**; **the width follows the terminal** (`sidebarWidthFor`: 40% of it, 40 to 60 columns; `/sidebar width <n|auto>` overrides) and the body answers the stack's width question itself (it is given a width as big as the terminal on the measuring pass, anything smaller is the room it already has); **it scrolls with the mouse only** (it is a `ScrollView` with `overscroll: 'contain'`; the scrollbar is a `┃` drawn only while the content is taller than the room) — `PgUp`/`PgDn` and the arrows stay with the transcript, so never bind a key to it; every row is held to the room (`put`/`pad` cut, never overflow). **A model is named by its id** (`normalizeModelId`: the recorded key minus the provider alias, last path segment) so aliases, re-adds and provider changes merge, and the share window is 30 days; names that collide when cut keep their end. **Usage is counted from the session logs, not accumulated** (`utils/usage-ledger.ts`): `usage.record` lines of every `agents/*/wire.jsonl` (records carrying `fold` are skipped: the child's own log has them), one entry per local day in `<dataDir>/usage-ledger.json`; days up to yesterday are frozen once counted (`computedThrough`) and the first open counts the history in the background, newest files first, showing the percentage; today is recounted from the files touched today (30 s at most) and never saved. A day is recounted, never added to, so two terminals need no merging; per-model detail is kept for 90 days and 20 models a day (the rest as `OTHER_MODELS`). The tracker starts only when the sidebar is first drawn, so a session that never opens it reads no logs. The sidebar makes no network request.
- **A panel that replaces the editor sizes itself** (`src/tui/utils/panel-rows.ts`). The dock clips from the bottom and shares an overflow among everything in it by size, so a panel taller than its room loses the choices and key hints. Ask `panelViewportRows(state)` (terminal rows less the todo panel and banners above the editor) and `panelRowBudget(rows)` (less the status row, footer and one transcript row) on every render, and give rows back from the body — never from the choices. Whatever a limited region leaves out is counted (`… N more`), never silently cut: a shortened command that reads as the whole command is an approval bug.
- **One selection look** (`src/tui/utils/select-row.ts`): every list marks its cursor row the same way — `pointerCell` (`❯ ` / two blanks), `rowLabel` (bold primary / plain), and `selectedRow` / `selectableRow`, which paint the row (and the selected item's description lines) inverted on the solid `selectionBg` bar (the primary green) across the full width: every foreground in the row is repainted — dim/muted grey to `selectionMuted`, everything else (the green label, `← 当前`, status colours) to `selectionFg` — inner resets and backgrounds reopen the bar, other attributes (bold, the reverse-video cursor) stay; no bar below 256 colours. So on a selected row a state cannot be told by colour alone: give it a glyph too. `currentMark` is the `← 当前` suffix. The `/` menu gets the same look from pi-tui ≥ 1.5.3 through the select-list theme (`pointer`, `selectedLine` in `createEditorTheme`). A new list uses these helpers, never its own marker. Dialog layout: title (a sub-menu opened from `/settings` shows `设置 › …` via `breadcrumb` and Esc returns to `/settings` on the entry left, `initialValue`) → optional status lines (`名称：值` reads as a field) → list → one key-hint line at the bottom (`↑↓ 选择 · Enter 确认 · Esc 取消`; `返回` in a sub-menu). ←/→ page only when a list has several pages.

---

## How to Set Themes (apps/scream-code)

Themes are managed centrally under `src/tui/theme/`:

- `colors.ts` defines semantic tokens: `ColorPalette`, `darkColors`, `lightColors`.
- `styles.ts` builds common chalk helpers on top of `ColorPalette`.
- `pi-tui-theme.ts` produces the theme configuration markdown / pi-tui requires.
- `bundle.ts` packs `colors`, `styles`, and `markdownTheme` into a `ScreamTUIThemeBundle`.
- `index.ts` / `detect.ts` handle the theme type and auto/dark/light resolution.
- `code-surface.ts` derives the code-block surface from the terminal's own background.

When setting or switching themes:

- The UI entry goes through `ThemeSelectorComponent`, `handleThemeCommand`, and `applyThemeChoice`.
- The real apply step goes through `ScreamTUI.applyTheme`, which should update `state.theme`, `state.appState.theme`, and notify the relevant components to refresh their palette.
- Persisting the user's choice goes through `saveTuiConfig`. Do not let a component write the config file itself.

When writing color:

- Do not use chalk named colors such as `chalk.red`, `chalk.cyan`, `chalk.white`, `chalk.gray`, `chalk.dim`, or `chalk.yellow` directly.
- If a component already has `colors`, use `chalk.hex(colors.<token>)(text)`.
- If a component already has `state.theme.styles` or styles passed in, prefer helpers such as `styles.error(text)`, `styles.dim(text)`.
- When new visual semantics have no token, first add a semantic field to `ColorPalette`, and fill in both `darkColors` and `lightColors`.
- In light themes, text tokens against a white background must be at least 4.5:1; borders and large chrome must be at least 3:1.
- Do not cache styled chalk functions at module top level. Theme switching must take effect within a single render, so styles must be generated on the render path from the current palette.
- **Surfaces are derived, not hardcoded.** We never paint the page — the terminal does — so a fixed panel hex is only right for one ground: `#f7f9fb` sits 0.4 L\* from an off-white terminal and `#16191f` sits below VS Code's `#1e1e1e`, i.e. the same constant inverts. `mdCodeBlockBg` therefore comes from `codeSurfaceFor(ground, theme, inks)` (light grounds step **down** 6 L\*, dark grounds step **up** 8 L\*, floor 4 L\* enforced, and a candidate is rejected unless it keeps body ink at 4.5:1 and comment ink at 3.5:1 — raising on a dark ground dims comments, so the direction is chosen against the ink, not only against the ground), fed by the OSC 11 reply that `detect.ts` / `terminal-theme.ts` now carry through as `backgroundHex` in the theme bundle. `getColorPalette(theme, ground)` memoises per ground; `CODE_SURFACE_FALLBACK` (`#eef1f5` / `#1a1f26`) covers terminals that never answer (and an explicit `theme = "dark" | "light"`, which skips detection) — the dark value is dark enough to hold the comment ink at 4.6:1, which `#20262f` did not. A new background token must follow the same rule — no second constant.
- **Code block chrome is not code.** The language lives in `codeBlockBorder` (the opening fence) and renders as a caption row above the panel; `codeBlockLine` hard-slices to the full width (`sliceByColumn`) instead of word-wrapping, because a word wrapper drops the space at every break (`-g` + `scream-code`), and a tag inside the row is copied along with the code and steals columns. Every row must stay pure code so `copy` reproduces the source.

After a theme change, non-comment code must not contain chalk named colors such as `chalk.white`, `chalk.cyan`, `chalk.red`, `chalk.green`, `chalk.gray`, `chalk.yellow`, `chalk.blue`, `chalk.magenta`, `chalk.whiteBright`, or `chalk.blackBright`.

---

## MCP (apps/scream-code)

**Oversized tool results** (`packages/agent-core/src/mcp/output.ts` `mcpResultToModelOutput`): text over `MCP_INLINE_TEXT_CHARS` (20K) is saved whole to a private temp file (`tools/support/persist-output.ts`) and the model gets the first `MCP_PREVIEW_CHARS` (2K), the size and the path to read with Read; media parts stay as they are. When the file cannot be written the old 100K in-context cut applies. `FetchURL` shares the helper: an optional `question` sends a page of at least 4K characters to the housekeeping model (`Agent.answerFromPage`, the session model when none is set; page capped at 120K characters; billed to the answering model) and only the answer comes back, with the saved page's path; without a question a page over 30K characters comes back as its start plus the path.

ScreamCode has a built-in MCP client. Agents can call external tools (browser automation, GitHub operations, filesystem access, etc.) through the Model Context Protocol.

### Architecture

```
/mcp panel → write mcp.json → McpConnectionManager → StdioClient/HttpClient
                 ↑                                          ↓
           ~/.scream-code/mcp.json                   MCP server process
                                                      (launched via npx)
```

- **Config**: `~/.scream-code/mcp.json` (user-global) and `<cwd>/.scream-code/mcp.json` (project-local). Project entries override user entries with the same key (whole-entry replacement, `capabilities` included — a project entry shadowing a user entry must redeclare capabilities; known servers are rescued by fingerprinting).
- **Capabilities (config-layer semantics)**: entries may declare `capabilities: string[]` — an open-vocabulary, lowercase label of *what the server can do* (e.g. `["browser"]`), not what it is called. Resolution priority: explicit declaration > built-in fingerprints (`mcp/capabilities.ts`: default name or launch-package substring in args) > none; an explicit `[]` opts out of fingerprinting. Legacy configs keep working via fingerprints. The runtime `addServer` path bypasses schema validation, so capability resolution is defensive (dirty values degrade to fingerprints, never throw).
- **Connection manager**: `packages/agent-core/src/mcp/connection-manager.ts` — `addServer` (runtime add + connect), `stopServer` (disconnect, keep entry), `removeServer` (disconnect + delete entry), `reconnect` (reconnect existing entry). `McpServerEntry.capabilities` is resolved at the single `toPublicEntry` chokepoint and flows through `list()`/`get()`/status events; `McpServerInfo` / `McpServerStatusPayload` carry it as **optional** on the wire for old-client compat. The same chokepoint publishes `serverVersion` — `serverInfo.version` from the initialize handshake (`MCPClient.getServerVersion`), cleared whenever the connection ends. `/mcp` shows it because `@latest` in args says nothing about the version npx actually resolved.
- **Capability-driven guide injection**: `agent/injection/mcp-capability-guides.ts` — `MCP_CAPABILITY_GUIDES` maps capability → usage guide (`browser` → Chrome DevTools guide; wire variant id `mcp_browser_skill` kept for stability). One injector instance per guide, so the base class's single-slot `injectedAt` lifecycle math holds per capability. Adding a server guide = a fingerprint pattern in `mcp/capabilities.ts` + a registry entry; never hard-code server names in consumers. The browser text is written against chrome-devtools-mcp **1.13** and pinned by test (`test/agent/injection/mcp-capability.test.ts`): it must quote the real qualified prefix (`mcp__chrome-devtools__…`, hyphen preserved by `sanitizeMcpNamePart`) and name the tools a browser task depends on (`set_logpoints`, `mock_network`, `screencast_*`, `includePreserved*`, `sourcePath`).
- **Roots**: the client declares the MCP `roots` capability and answers `roots/list` with `[cwd, tmpdir()]` (`client-shared.ts` implements `toRootsResult` / `installRootsHandler`; both transports declare the capability only when a provider is passed, and `session/index.ts` injects one). Roots-aware servers (e.g. chrome-devtools-mcp) confine file writes to these directories; without the capability they fall back to the OS temp dir, which rejects workspace screenshot paths.
- **RPC chain**: `core-api.ts` → `core-impl.ts` → `session/rpc.ts` → node-sdk → TUI.
- **TUI panel**: `apps/scream-code/src/tui/commands/mcp.ts` — `/mcp` slash command with custom `McpPickerComponent`; installed rows show capability labels (`mcp.capability_*` i18n keys; unknown ids fall back to the raw capability string).
- **Footer**: MCP says nothing while healthy. While servers connect and it takes longer than 1.5 s, one summary notice (`MCP 连接中 2/5`); when they settle, a failed or auth-blocked server is announced once per change (`1 个 MCP 服务器失败 · /mcp`) and stays as a footer pill (`✕ MCP 3/5`, from `AppState.mcpSummary`) until it is resolved. Nothing about MCP is written to the transcript and nothing flashes per server (`SessionEventHandler.refreshMcpStatus`, `utils/mcp-server-status.ts`). Use `/mcp` to inspect.

### /mcp panel

```
/mcp → MCP management panel
  ├─ Installed servers (status + tool count + server-reported version)
  ├─ Enter → install+start (recommended) / update launch args (installed-but-stale) / toggle enable/disable (installed)
  ├─ a → OAuth login for an HTTP server (returns a URL, opens the browser, reconnects in the background)
  ├─ o → launch options for the installed Chrome DevTools entry (see below)
  ├─ d → uninstall (removes from mcp.json + disconnects)
  └─ Built-in recommendations: Chrome DevTools (browser automation), ScreamLife (decision memory)
```

### Authentication (`a`)

- `needs-auth` means the HTTP server answered 401 and no static
  `bearerTokenEnvVar` / `headers` were configured. The row then carries
  `[a auth]`, and Enter only points at the key (a reconnect without tokens
  cannot succeed).
- `McpConnectionManager.authenticate(name)` is the single implementation; the
  model-side synthetic `mcp__<server>__authenticate` tool and `/mcp` share it.
  It returns as soon as there is a URL — the browser step is a human's, so the
  flow completes in the background: reconnect on success, `reportAuthFailure`
  (status back to `needs-auth` + reason, emitted as a status event) on failure.
- stdio servers cannot use this path: they authenticate through their own
  command or env (`MCP_AUTH_UNSUPPORTED` says exactly that). Bearer-token HTTP
  servers report the missing env var from the client, so no separate UI hint is
  invented for them.

### Launch options (`o`) and upstream skills

- **Options are launch args, not a second store.** `commands/chrome-devtools-options.ts`
  owns the product flags (`CHROME_DEVTOOLS_BASE_FLAGS`) and the user-tradeable ones
  (`headless` / `isolated` / `viewport` / `channel` / `autoConnect`). `mcp.json`
  stays the single source of truth, so a hand-edited flag behaves like a menu
  choice and drift detection keeps seeing real args. The reset path re-applies the
  parsed options over the current product flags — "reset" means current defaults,
  not factory settings.
- **Toggles stay local; only 「Save and restart」 writes.** Every saved change
  relaunches Chrome, so the menu batches them and applies through the same
  `applyRecommendedArgs` path install/reset use (one write + `addMcpServer`, which
  reconnects). Esc discards.
- **`auto-connect` makes launch-time options inert** (the server does not launch
  Chrome), so the menu refuses to toggle `headless`/`isolated` while it is on
  instead of saving a switch that describes nothing.
- **Upstream skills** (`commands/mcp-skills.ts`): the npm package ships seven
  official Agent-Skills (`skills/<name>/SKILL.md` + `references/`). The menu
  copies them into `<scream home>/skills/` and records
  `.chrome-devtools-skills.json` (source + version + owned dir names). Ownership
  rule: a directory the manifest does not list is never overwritten or deleted —
  a same-named local skill is reported as a conflict and skipped, and removal only
  deletes manifest-listed dirs. Source is located in the npx cache
  (`<npm cache>/_npx/*/node_modules/chrome-devtools-mcp`, highest version), so the
  server must have been launched at least once. Skills load at session start:
  the menu says a restart (`/new`) is needed.

### Recommended-args drift (`/mcp` upgrade path)

Recommendation args evolve (a new privacy default, a new tool category). An
install keeps the args it was created with, so `buildRows()` compares the
user-level `mcp.json` entry against the current recommendation
(`missingRecommendedArgs`, flag tokens only — the package specifier is ignored so
a pinned `@1.13.0` is not nagged) and the recommendation row turns into
"Enter to update". Confirming rewrites that entry from `toServerConfig()` and
calls `addMcpServer`, which replaces the config and reconnects, so the flags are
live in the running session. Project-declared and plugin-owned entries are
refused (`uninstall_project_owned` / `update_plugin_blocked`): rewriting them
would be undone on the next start.

### Adding recommendations

Edit the `RECOMMENDED` array in `apps/scream-code/src/tui/commands/mcp.ts`.

### Timeouts

- Each recommendation carries an optional per-entry `startupTimeoutMs` written to mcp.json; entries without it fall back to the global default (the old blanket 300s was a Playwright-era leftover).
- Chrome DevTools recommendation: `startupTimeoutMs: 180_000` (cold `npx` download only — Chrome itself launches lazily on first tool call). Its args, in the order the rationale matters: `--no-usage-statistics` + `--no-performance-crux` (no telemetry, and trace URLs stay out of Google's CrUX API), `--redact-network-headers` (headers redacted before they reach the model), `--no-file-navigations` (a `file:` navigation plus `take_snapshot` would be an unrestricted local read that bypasses the workspace boundary), `--screenshot-format=jpeg --screenshot-quality=85 --screenshot-max-width=1600` (screenshot context size), and the opt-in categories `--category-network-mocks` + `--memory-debugging` (mock_network/remove_network_mock; the heap-analysis tools — a snapshot without them is an unreadable blob). Tool schemas stay off-context via the on-demand portal, so the wider surface costs nothing per request. Env sets `CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS=1`. See `getRecommended()`.
- Global default: `DEFAULT_STARTUP_TIMEOUT_MS = 60_000`.

---

## Slash Commands (apps/scream-code)

All slash commands are declared in `src/tui/commands/registry.ts` and dispatched in `src/tui/commands/dispatch.ts`. Beyond the session-config-modelling helpers documented in `ScreamTUI`, these commands carry non-trivial state or backend integration:

### Subagent Delegation — non-blocking by default

Delegation never parks the parent's turn waiting for a result. The `Agent` tool resolves how a call waits via `resolveWait()` (`tools/builtin/collaboration/agent.ts`): an explicit `run_in_background` always wins; otherwise `loopControl.subagentMode` decides — **`auto`** (default: a short foreground window returns quick subagents inline, then hands a still-running child to the background), **`background`** (task id immediately), **`foreground`** (legacy inline wait). `subagentForegroundBudgetMs` (default 30000) is the auto window; `0` behaves like `background`. When background dispatch is unavailable (`!allowBackground` or no manager) every mode degrades to a foreground wait rather than erroring.

- **Result delivery is notification-only.** A finished subagent's result is steered into the parent as a `<notification>` (`agent/background/index.ts` → `turn.steer`): an idle parent is woken via `steer → launch` into a new turn; a busy parent buffers it and flushes at the next step boundary. There is nothing to poll — the prompt forbids `TaskOutput(block=true)` / `sleep` loops for this.
- **A running child is not silent, but its log is empty.** An agent task writes `output.log` exactly once, on settlement, so `output_size_bytes` is structurally `0` for the whole run — the cheapest way to mistake a working subagent for a stuck one (reading precisely that got two working reviewers stopped). `BackgroundProcessManager.getActivity()` (`tools/background/manager.ts`) reads `SubagentActivityTracker` (`session/subagent-host.ts`), which `spawn`/`resume` feed from the child's **own event bus** (`turn.step.started` + `tool.call.started`) and `withChildTerminalRelease` drops per run. Event-fed, not history-scanned, on purpose: a full compaction folds earlier turns into a summary message, so a history count would fall mid-run and read as a stall. `TaskOutput` reports the pair as `subagent_steps` / `subagent_tool_calls` alongside `elapsed_seconds` and `deadline_seconds_remaining`, prints `subagent_steps: unavailable` + a note when the child could not be sampled (never a silent gap), and prints an explicit `output_pending` line next to the zero. Only two samples taken apart prove progress, a hung child is reaped by its deadline, so stopping a task stays the user's decision and never becomes a liveness probe. `getActivity` is deliberately absent from `getTask()` / `list()`: it is a snapshot read, and the `/tasks` panel polls `list()`.
- **A failed agent task keeps its reason.** The `registerAgentTask` catch path appends `[agent error] <message>` before finalizing `failed`. An agent task has no stream, so without that line the status says `failed` and both `TaskOutput` and the completion notification steered to the parent say nothing at all.
- **`Wait` is the only sanctioned block.** The existing `Wait` tool (event-driven + idle ladder, capped budget) waits for the first settled background task; it is main-only, so the prompt gates its mention behind `{% if IS_MAIN %}` and the tool description avoids naming it for specialists that lack it.
- **Quiescence barrier** (`tools/builtin/goal/update-goal.ts`): `UpdateGoal(status='complete')` is refused while any agent-class background task (`agent-` prefixed id) is still running, so a goal cannot be marked done before its delegated results land. Non-agent tasks (backgrounded bash) do not gate completion.
- **Prompt contract**: `system.md`'s delegation paragraph states the non-blocking + never-poll rule for every agent that can spawn; `agent-background-enabled.md` carries the same contract in the tool description.

### Subagent Collaboration (`ContactParent`)

Proactive child→parent communication: a running subagent can ask its parent for context (`info`), request a handoff (`handoff` — it describes the capability needed, never a named agent), or escalate a decision (`escalate`) — without blocking on a reply.

- **Tool**: `packages/agent-core/src/tools/builtin/collaboration/contact-parent.ts` — `ContactParent` (≤4 accepted requests per child turn; same-key requests deduped within a turn). Mounted for every subagent (`type === 'sub'`) and gated on `agent.ownerHost`. Handoff payloads carry `artifacts` / `evidence` / `missing` plus `expecting` (what a good reply looks like), rendered into the parent notification body.
- **Owner wiring**: `Session.instantiateAgent` sets `ownerHost = parentAgent?.subagentHost` (spawn and resume paths); the child keeps its own `subagentHost` for spawning grandchildren.
- **Profile-gated tools**: `Agent.useProfile` rebuilds the builtin registry after it writes `profileName` and the active tool names. `canSpawn` reads the `spawns` whitelist off `config.profileName` and `setActiveTools` only records names, so without that second pass a freshly spawned `plan`/`reviewer` child — whose spawn-time rebuild runs *before* its profile is applied — never received its `Agent` tool (`loopToolsFor` drops unregistered names). The rebuild keeps the same `config.hasProvider` guard as `ConfigState.update`, so provider-less agents (some tests, migrated sessions) cannot throw while building tools.
- **Delivery**: notification-only — `SessionSubagentHost.submitChildRequest` steers a `child_request` notification into the parent (buffered while the parent is mid-turn / delivered at its next boundary). There is no mailbox to poll; the rate limits are the only backpressure. A blocked parent stays responsive only when the spawning Agent tool has background dispatch (`allowBackground` plus a background manager — the same switch that gates `run_in_background`): an accepted request also resolves the child's one-shot wake-up (`waitForChildRequest` / `releaseChildRequestWait`, registered by the Agent tool while a foreground wait is live, cleaned up at wait end and at child run end on every exit path), so the foreground race in `collaboration/agent.ts` (completion / request arrival / timeout) returns `status: backgrounded` and hands the child to the background task manager — the parent reads the request at its next step boundary and steers the still-running child via `SendSubagentMessage`, instead of finding it finished. Without background dispatch (`!allowBackground` or no manager) the request leg is never wired: the wait degrades to awaiting completion and the request is delivered only after the child finishes. Both bounded outcomes share `handoffChildToBackground`; the timeout path keeps its exact behavior and wording. Completion wins a tie with a request (leg order in `Promise.race`).
- **TUI surface**: a delivered request never enters the transcript. `submitChildRequest` emits `subagent.child_request` at the steering success point (a call it deduped, rate-limited or refused returns before that point, so nothing is shown), and `session-event-handler.ts` turns that frame into a **one-line collaboration ticker above the editor** — `coder 向 Scream 求助中！问题：<request preview>` — via `host.showCollabActivity(text, 'request')` → `LifecycleController.showCollabActivity()` (single slot, newest wins, 8 s TTL, painted live by `StatusBarPaneComponent`'s activity getter so the pulse wave keeps its phase). The main agent's answer echoes as `Scream 已处理 coder 的请求！` (`'handled'`, green): `handleToolCall` remembers the `SendSubagentMessage` target because `SubagentSlots.onMessagingEnd()` drops its own mapping before the result arrives, and `handleToolResult` emits only on `isError !== true`. The request body (needs / evidence / artifacts) stays in the parent's context and in the agent card's `ContactParent` arguments — `tui/utils/child-request-notice.ts` now only parses fields (`childRequestFieldsFromEvent`, `previewText`). Replay renders nothing for `system_trigger` injections, including `child_request`, so live and replay agree; the sidebar still raises its transient requesting marker.
- **Parent protocol**: `system.md` "Child requests" section — reply via `SendSubagentMessage`; for handoffs the parent picks the specialist and routes with `Agent(...)`; when a child already finished, the `not_active` message instructs `Agent(resume=...)` so the decision is never dropped.
- **Parent→child delivery** (`SendSubagentMessage`): a `steer` sent while the child's turn is live is injected into that turn through `Turn.steer`, so it joins at the child's next step boundary (`flushSteerBuffer`) instead of waiting for the turn to end. The origin is `system_trigger`, not `user`, so a plain steer never aborts the tool call in flight — `Turn.hasPendingSteer` only trips for user steers and for an explicit `interrupt: true` (the interject lane below). Mid-run injection is capped by the same in-flight budget as the mailbox (`DEFAULT_IN_FLIGHT_LIMIT`, read through `Turn.steerQueueLength`); a full buffer falls back to the mailbox. Retried sends are deduplicated per child turn — but a key is only registered after the message actually lands, so a retry after a rejection (mailbox full, deadline elapsed) is attempted honestly. Structured-output children are the exception — their steers also wait for the bounded delivery turn, whose JSON guard (`STRUCTURED_MESSAGE_DELIVERY_PROMPT`) keeps the machine-readable contract intact. Everything else waits in `SubagentMessageBus` and is injected at the child's next turn start; `runChild` keeps a delivery budget (`MAX_PARENT_MESSAGE_DELIVERY_TURNS`) separate from the summary-expansion budget, because sharing one counter let a short summary spend the only window a queued message had. A mailbox holds up to `DEFAULT_IN_FLIGHT_LIMIT` (4) undelivered messages, each deliverable for `SUBAGENT_MESSAGE_DEADLINE_MS` (5 min); `activeCount` ignores expired ones so a dead message cannot burn a delivery turn, and a finished run never purges its mailbox — expiry or a later resume settles it. The acknowledgement names the path taken (`mid-run` / `queued` / `interjected`). A steer that lands while the turn's Stop hook is awaiting is re-flushed before the turn ends (`shouldContinueAfterStop`), so it cannot be destroyed by teardown after the parent already saw "delivered".
- **Prompts**: every subagent profile carries the "stuck or unsure → contact the parent, don't guess" line; `contact-parent.md` carries the full usage contract.
- **Permission**: the `collaboration-auto-approve` policy keeps `ContactParent` / `ReportFinding` / `SendSubagentMessage` out of the approval gate in every mode (coordination is conversation, not mutation).
- **Interject** (`SendSubagentMessage(operation: "interject")`): a steer that also carries `interrupt: true`, so `Turn.hasPendingSteer` trips and the mid-batch poll (`loop/tool-call.ts`) aborts the tools in flight — the child reads the correction at its next step instead of waiting out a long command. It keeps steer's origin (`system_trigger`, named `parent_interject`), in-flight budget, per-turn dedupe and mailbox fallback; a child with no live turn, or a structured-output child (whose answer must stay machine-parseable), degrades to the mailbox/steer path rather than interrupting. The predicate is origin-independent and preserves the other lanes: user steers keep their semantics, background/cron steers (no flag) and auto-drained queue messages (`interrupt: false`) stay boundary-only. Blast radius: an interject is a batch-level abort — every tool that observes the abort signal is cut short (side-effecting commands included; a tool that never reads the signal — a long Python exec in an RLM child, say — is not cut short, and the correction only lands after it settles), approvals still pending are withdrawn, and the aborted signal cascades through `linkAbortSignal` into any foreground grandchild the batch is waiting on (`collaboration/agent.ts`). Reach for it to unstick a child, not as a per-call cancel.
- **Capability persistence (clamp, never widen)**: an agent's capability mode is otherwise in-memory only, so `SessionSubagentHost` persists the effective mode through `Session.markAgentCapability` (spawn: after `configureChild`, `all` included — a missing field means exactly "written before the field existed") and re-applies the trim plus `setCapabilityMode` on resume. Resume clamps: `narrowerCapability(requested, persisted ?? inferCapabilityFromTools(activeTools))`, because a resumed agent keeps the tool set it already has — a wider reported mode would let the RLM bridge hand a grandchild more than the child was ever granted. Widening the contract requires a fresh spawn.
- **Nested completion notifications**: a `BackgroundManager` belongs to exactly one agent and the `Agent` tool registers a background child in the *spawning* agent's manager (`agent/background/index.ts`), so a grandchild's completion notification is steered into its direct owner's turn — the owner chain, one level at a time — and never jumps to the root agent. `TaskList` / `TaskOutput` / `TaskStop` see the same boundary. A terminal notification is delivered exactly once: the delivered marks are rebuilt on resume from the notification messages still in the replayed history, and — because a full compaction folds those messages into its summary and the folded append records never replay — they also ride in the `context.snapshot` payload (`deliveredNotificationKeys`, see `exportDeliveredNotificationKeys`), so a reopened session's reconcile does not re-deliver a notification that was already steered.

### WolfPack Mode (`/wolfpack`)

Batch parallel subagent orchestration. Toggles `wolfpackMode` in `AppState`. When active, the LLM can use the `WolfPack` tool to spawn parallel subagents via a template + items pattern with **no item cap** (all items run in parallel via `Promise.allSettled`), aggregated into a single result. Follows the PlanMode pattern end-to-end.

- **Entry**: `/wolfpack` (aliases: `wp`), toggles on/off with no args
- **State machine**: `packages/agent-core/src/agent/wolfpack/index.ts` — `WolfPackMode` (enter / exit / restoreEnter / isActive)
- **Injector**: `packages/agent-core/src/agent/injection/wolfpack.ts` — `WolfPackModeInjector`, injects usage instructions on enter/exit
- **Tool**: `packages/agent-core/src/tools/builtin/collaboration/wolfpack.ts` — `WolfPackTool`, runtime-gated by `wolfpackMode.isActive`. Its description carries the same generated roster as `Agent` (`buildSubagentDescriptions`, sourced from `agent.yaml` `subagents.*.description` plus each profile's `whenToUse`), so the per-type USE WHEN / NOT FOR text drives batch selection too.
- **Permission policy**: `packages/agent-core/src/agent/permission/policies/wolfpack-mode-approve.ts` — auto-approves all tools when WolfPack is active
- **Records**: `wolfpack.enter` / `wolfpack.exit` for session replay recovery
- **Footer badge**: `wolfpack` in brand blue when active

### RLM Mode (`/rlm`)

Persistent-python runtime: a long-lived `python3 -u -i` kernel where state (variables, loaded data) survives across tool calls, plus a subagent bridge so the model can spawn recursive subagents from code. Variables and loaded data survive across calls; imports are code — they persist while the same kernel lives, but after a kernel restart (snapshot resurrection after a crash, or a cwd change) they must be re-imported.

- **Entry**: `/rlm` toggles on/off with no args; `/rlm on|off` explicit. `/rlm-max-depth N` sets the recursion cap; with no argument the TUI reports the current value (0 = unlimited; the default is unlimited). The accepted grammar is shared by the core setter and the TUI command (`session/rlm-settings.ts`).
- **Kernel**: `packages/agent-core/src/tools/builtin/python/python.ts` — `PythonTool` with a base64 single-line `exec` bootstrap injecting `rlm()`/`rlm_wait()` bridge helpers. Replies go through a `/tmp` file bridge (`scream-rlm-<nonce>-<pid>-<rid>.json`) to avoid stdin read/write contention; a per-instance nonce namespaces every reply file and channel marker.
- **Lifecycle**: the kernel instance is reused across tool-list rebuilds while the cwd is unchanged (a rebuild must not orphan a live kernel or reset the `rlm()` handle table); a different cwd disposes the old kernel and the next call starts a deterministic fresh one. `_snapshot()`/`_restore()` pickle state so a crashed kernel is resurrected with variables intact (the snapshot file is created with 0600 permissions on POSIX; Windows ignores the mode) — serialized state above the 32 MiB cap is skipped (it stays in the running kernel, but will not survive a restart). RLM settings (mode, depth, max-depth) are persisted in the session records and restored on resume.
- **State machine**: `packages/agent-core/src/agent/index.ts` — `setRlmEnabled` / `getRlmEnabled` / `inheritRlm` / `rlmDepth` / `rlmMaxDepth` (default `Infinity` = unlimited recursion).
- **Recursion**: `packages/agent-core/src/session/subagent-host.ts` — every spawn starts the child one level deeper than its spawner (the counter lives on the agent instance); children inherit the max-depth cap and RLM mode itself (python tool mounted after the child profile is applied), so the chain continues parent → child → grandchild … until the cap is reached.
- **Capability boundary**: the profile `spawns` whitelist constrains the `Agent` tool only — RLM is an independent power mode, not a spawn target. `rlm.run` (`packages/agent-core/src/agent/tool/index.ts`) forwards the caller's `capabilityMode`, so a restricted agent's `rlm()` grandchild stays restricted (and the restriction survives resume through the persisted `AgentMeta.capabilityMode`), but the derived profile type is always `coder`. Tightening this would mean adding a `spawns` check in the `rlm.run` handler — deliberately absent today.
- **Host handlers**: `packages/agent-core/src/agent/tool/index.ts` — `rlm.run` (spawn, depth-checked) / `rlm.result` (wait) / `__dispose__` (abort in-flight children on kernel teardown).
- **Resilience**: graceful interrupt first (SIGINT, 1.5s grace, state preserved), SIGKILL only if the kernel does not settle; a cancel/abort signal reaches the kernel through the same route — the running statement is unwound and the kernel keeps its state (only a kernel that fails to return to an idle prompt is restarted); `_snapshot()`/`_restore()` pickle state so a crashed kernel is resurrected with variables intact.
- **Records**: `rlm.enter` (payload carries `maxDepth`, plus `depth` on a subagent's inherited enter) / `rlm.exit` / `rlm.settings` (recursion-cap changes, written in any mode) for session replay recovery.
- **Footer badge**: `RLM` in bright yellow when active.

### Script Execution Mode (`/script`)

Sandboxed JavaScript that batches tool calls: the model writes one script, the script calls the other tools from inside a QuickJS sandbox, and **only the script's own output reaches the conversation** — the nested calls never do. Built for batch work, chained steps that need no decision in between, and filtering/aggregating before reporting.

- **Entry**: `/script` toggles on/off with no args; `/script on|off` explicit. **Enabled by default** — `RunScript` is listed in `profile/default/agent.yaml` under the main agent's `tools`; the toggle state is per session and survives resume through the regular `tools.set_active_tools` record (no dedicated enter/exit record).
- **Sandbox**: the `@earendil-works/pi-codemode` package (QuickJS compiled to wasm, one worker per execution) — this repo owns no VM code. The prelude exposes `tools.<Name>()` (auto-awaited, resolves to the tool's text), `text()`/`console.*`, `store()`/`load()`, `image()`, `exit()` and `// @options:` (`max_output_tokens`, `timeout_ms`).
- **Tool**: `packages/agent-core/src/tools/builtin/script/script.ts` — `ScriptTool`. Its description is rebuilt per step against the offered tool set (full TS-style declarations ≤12,000 chars, else names + one-liners) and carries objective "When to use / When not to use" guidance so the model decides on its own — there is no hard system-prompt instruction.
- **Nested pipeline**: `executeNestedToolCall` (`loop/tool-call.ts`) re-enters the single-call pipeline (preflight → prepare/authorize hooks → **approval** → execute → finalize) with a `nested: true` step; nested calls emit no model-visible events, consume no block ordinals and stay out of the same-step dedup ledger.
- **Record**: each nested call appears as `nestedCalls` on the parent's `tool.result` event (UI/persistence side channel; the model sees only `output`). Recording caps (256 calls / 8 KiB per-arg / 32 KiB total) only degrade the record — calls always run.
- **Side channels**: every `tool.result` event field the UI/RPC layers render but the model never sees — `nestedCalls`, `message` (e.g. LSP diagnostics), `display` (file diffs, a command's `file_changes`, search results), `useless` (micro-compaction hints), `leftErrors` (an Edit / Write that applied but left LSP errors) — survives result normalization (`loop/tool-call.ts` → `normalizeToolResult`); only `output`/`isError` reach the provider. `stopTurn` is the exception: the loop consumes it before the event boundary and strips it on purpose.
- **Store**: `store()`/`load()` persist via the tool store key `scriptStore` (successful runs only).
- **Permission**: `RunScript` is an execute tool (`tools/tool-catalog.ts`) — approval applies like Bash, and every nested call asks again.

### Goal System (`/goal`, `/goaloff`)

Persistent goal injection that survives turns and session resumes.

- **TUI**: `src/tui/commands/goal.ts` — subcommands: `status`, `pause`, `resume`, `replace`, `update`, `setup`. `/goaloff` cancels entirely. `/goal setup` runs a guided, LLM-refined objective flow (brief description -> `session.generateText` refinement -> user confirm/edit -> config wizard).
- **State**: `AppState.goal`, `goalActive`, `goalContinuationCount`. Injected into the system prompt by `GoalInjectionProvider`.
- **Storage**: persisted in session metadata (`custom.goal`) so goals survive session switch and resume.
- **Footer badge**: 🎯 + truncated goal text (green) when active.

#### Goal Loop & WriteGoalNote

The goal system runs in an autonomous loop (`driveGoal()` in `packages/agent-core/src/agent/turn/index.ts`). After each turn, if the goal is still active, the agent is prompted to continue. During execution:

- **WriteGoalNote tool**: `packages/agent-core/src/tools/builtin/goal/write-goal-note.ts` — lets the model record working notes (max 10 notes × 200 chars). Notes are stored in `GoalMode` memory state, not in conversation context, so compaction cannot lose them.
- **GoalInjector**: `packages/agent-core/src/agent/injection/goal.ts` — injects notes into each continuation turn under `## Working Notes`. Also prompts the model to use WriteGoalNote when discovering facts or hitting dead ends.
- **Lifecycle**: notes are cleared when the goal completes or is cancelled. Notes do not survive session resume (model re-accumulates them).
- **TUI ordering**: `/goal` is 6th in the quick command list (priority 120, after rlm).

#### Goal Verification Triage

The completion grader returns `{pass, reason, issues}`; each issue carries `kind: 'evidence' | 'subjective'` (unclassified/legacy strings default to `subjective`, the conservative choice).

- **Grader wiring**: `createGoalGrader` (`agent/tool/index.ts`) passes the structured `issues` through; both grader normalizers (`agent/tool/index.ts`, `update-goal.ts`) accept `issue` or `text` field names.
- **Triage** (`packages/agent-core/src/tools/builtin/goal/update-goal.ts`): a FAIL with **no concrete issues** is invalid — the feedback asks for specifics and consumes no retry budget; an **all-subjective** FAIL parks the goal immediately (no automatic rework); **evidence** gaps retry up to `MAX_EVIDENCE_RETRIES` (3) per goal, then park.
- **Parking**: `markBlocked` + `writeParkedReport` writes `<sessionDir>/unattended/<slug>-<ts>.md` (what was done / why it parked / what the human must decide). Counts clear when the goal passes.
- **Arbitration**: the grading feedback prompt instructs the agent to spawn a `reviewer` subagent when it believes the evidence is complete, then retry once with the arbitration result attached.

### Bot Mode (`/bot`)

Unattended permission mode: reversible actions auto-approve; everything else is denied outright (fail-closed). Nothing is queued for review: the denial reason goes back to the model, which skips that part, finishes the rest and lists it in its final report, and `permission.record_decision` keeps an audit trail on the wire.

- **Entry**: `/bot` toggles; `/bot on|off` explicit.
- **Policy**: `packages/agent-core/src/agent/permission/policies/bot-mode-permission.ts` — `BotModePermissionPolicy`, installed after user-configured deny rules (an explicit user deny always wins). Reversible allowlist → approve: reads/lookups (memory reads only — `MemoryWrite`/`MemoryEdit`/`MemoryConsolidateApply` are denied because a memo persists into later sessions), in-workspace `Write`/`Edit` (sensitive-file regex guard, `~` rejected, separator-boundary path check, and no deferred-execution paths: `.git`, `.husky`/`.githooks`, CI dirs and files such as `.github`/`.gitlab-ci.yml`, `.vscode`/`.idea`/`.devcontainer`, `.envrc`), read-only Bash (metacharacter exclusions block chaining/substitution/redirection/newlines; mutable git subcommands and `find`/`sort` are absent), plus goal, collaboration and cron tools and `DiscoverTools` (see "Cron / Scheduled Tasks"). `AskUserQuestion` is denied with a decide-yourself message. Everything else → deny.
- **Deny reasons**: policy deny reasons are propagated into the tool error (`permission/index.ts`), so the model can tell "parked for human review" from a permanent failure and does not retry blindly.
- **Validation**: `PermissionMode` covers `bot` across agent-core (`permission/types.ts`, `config/schema.ts`, `config/toml.ts`, `errors/codes.ts`), node-sdk (`types.ts`, `session.ts` runtime guard), and the TUI selector.

### Turn budget & stop-loss (agent-core)

- **Step budget**: `loop_control.max_steps_per_turn` (default `TURN_DEFAULTS.maxStepsPerTurn = 160`, per turn, fresh on each new user message; `0` disables). Exhaustion soft-lands: one `finalStep` wrap-up step (reminder injected in `agent/turn/index.ts` beforeStep) then `end_turn`; the result and `turn.ended` carry `stepBudgetExhausted: true` (TUI notice; LINE reply). The old thrown error `loop.max_steps_exceeded` no longer exists.
- **Session token limit**: `loop_control.max_session_tokens` (unset/0 = off; tokens, not dollars — custom providers have no catalog price, so a dollar cap would count them as free). `SessionTokenMeter` (`agent/usage/token-meter.ts`) is one instance per `Session`, passed to every agent via `AgentOptions.tokenMeter`; `UsageRecorder.record` feeds it for `source: 'fresh'` only (subagent folds pass `'fold'`, wire restore `'replay'` — both already metered), counting `grandTotal` = input incl. cache reads + output, the same total `/usage` and `/goal` budgets show. The limit is mutable: `Session.setSessionTokenBudget` (RPC `setSessionTokenBudget`, SDK `Session.setSessionTokenBudget`) moves it on the live session, so raising it clears a tripped cap at once; `getSessionTokenBudget` reads `{ usedTokens, limitTokens | null }`. `/budget` (`tui/commands/budget.ts`: picker, `/budget 50m`, `/budget off`; parsing in `utils/usage/token-limit.ts`, accepts k/m/b/万/亿) applies it live and persists the default via `setConfig` (`off` is stored as 0 — a patch cannot delete a key). `runTurn` consults `RunTurnInput.tokenCap` before every step, the step-budget wrap-up included: a reached cap ends the turn with no model request and `TurnResult.tokenCapReached` → `turn.ended.tokenCapReached` (TUI warning that points at `/budget`, `-p` non-zero, LINE reply via `line/notices.ts`); `driveGoal` pauses the goal; `CronManager.handleFire` skips recurring fires (one-shots still deliver); the cache warmer's `getEnabled` turns false. The count is what this run used (resume starts a new allowance); `/usage` shows it against the limit while one is set.
- **Failure breaker**: `agent/turn/index.ts` counts consecutive failed model tool calls via `classifyToolResult` (`aborted` = neutral — a user/parent abort must not be misattributed as a model failure; `blocked` counts). 6 → change-approach reminder; 10 → forced wrap-up (`stopTurn` + `shouldContinueAfterStop` early-exit).
- **Approval timeout stop-loss**: `permission/index.ts` — the timeout error tells the model the user is away; a second approval request for the same tool in the same turn is denied immediately instead of stalling another 5 minutes.
- **Tool annotations**: `ltod` `ToolAnnotations` (+ `Tool.annotations`), MCP-native annotations pass through (`connection-manager.mapMcpAnnotations`) and the MCP wrapper in `agent/tool/index.ts` forwards them onto the registered `ExecutableTool`. Policy `destructive-hint-ask` sits above `default-tool-approve`: a `destructiveHint` forces an approval where a prompt is still reachable (ask mode) and never grants one (hints are author-declared, unverified). Ask mode (`ask-mode-guard-deny`) is the one place a hint *widens*: an MCP tool its server declared `readOnlyHint` and not `destructiveHint` is approved — a deliberate, user-approved exception, bounded because a read-only hint can only extend a mode whose contract is already read-only, `destructiveHint` still wins, and every other MCP tool keeps the deny. Built-in read tools need no hint at all: `ask-mode-readonly-approve` (directly above `default-tool-approve`, below every tightening policy — user deny/ask rules, sensitive-file and outside-cwd access, destructive hints) approves the catalog's `READ_TOOLS`, while `LSP` stays argument-gated because `rename`/`code_actions` with apply write. Both that policy and `JobList`'s addition to the default-approve list exist for one failure mode: a background report job runs in ask mode with **no approval handler**, so any read tool that fell through to `fallback-ask` became `Approval handler is unavailable.` — `ReadGroup` / `AstGrep` / `MemoryLookup` / `KnowledgeLookup` / `ReportFinding` via the catalog, `JobList` via the default list (its siblings `TaskList` / `CronList` were already there).
- **Structured tool errors**: `ExecutableToolErrorResult.code: 'aborted' | 'failed' | 'blocked'` + `abortReason`; `turn.step.retrying/interrupted` carry `errorCode`. TUI reads the code first and falls back to the legacy regex only for records without one.
- **On-demand MCP tools**: server config `exposure: 'on-demand'` (default) keeps MCP tool schemas out of the request; the model lists/enables them with `DiscoverMcpTools` (pattern-filtered; enabling an excluded name reports `skipped`). `exposure: 'always'` opts a server back into eager declaration.

Native IM channel layer (`/line`) — Feishu/Lark and WeChat, one channel at a time.

- **Daemon / host**: the channel runs inside the background host — `src/host/run.ts` (`scream host`; `scream line` is the same process), channel wiring in `src/line/channel.ts`. Lifecycle in `src/host/control.ts`: a process lock (a listening socket the OS releases with the process) answers who runs; `stop` / `sweep` / `pause-all` / `peek` are requests to that socket signed with the home's control token (`<home>/run/control.token`; an HMAC bound to a timestamp and a one-time nonce, so the token itself never crosses the socket — see `signProcessLockRequest`), so shutdown is graceful on Windows too; 60 s shutdown grace; `host/host.log` rotated in place every 10 min past 5 MB. A pre-lock `line/daemon.pid` daemon is still found and stopped. Config `~/.scream-code/line/config.json` (0600), `assertSinglePlatformConfig` enforces single-channel (both platforms present → refuse). See "Background Host" below.
- **Feishu**: `src/line/feishu/` — WebSocket long connection; receive pipeline (dedup, group @mention fail-closed, allow_from/allow_chat, mention stripping); receipt reactions; reply as text or post-md. **Media**: `image` / `post` / `file` / `audio` / `media` are dispatched by `msgType`; images within an 800 ms window are batched into one turn (`IMAGE_BATCH_WINDOW_MS`, `≤ MAX_IMAGES_PER_TURN`); downloads go through `downloadResource()` — raw `client.request` + `Range` chunks, because the SDK builder truncates at ~2 MiB (8 MiB chunks, 512 MiB cap, Content-Range probe, short-read and size-mismatch guards). Uploads: `uploadImage` (`im.image.create`, `image_type=message`) + `uploadFile` (`im.file.create`, extension → `file_type` via `feishuFileType`), then `sendToChat`. Attachments land in `~/.scream-code/line/inbox/<sessionKey>/` (0600).
- **WeChat**: `src/line/weixin/` — ilink gateway long-poll (`getupdates`/`sendmessage`), cursor + context_token persistence (0600), typing indicator, 3800-char fence-aware chunked replies, `ret=-2` throttle fail-fast, errcode -14 session-expired pause; native QR login in `qrcode.ts`. **Media**: `inbound-media.ts` collects `image_item` / `file_item` / `video_item` / untranscribed `voice_item` (ASR text wins over the audio), CDN download + AES-128-ECB decrypt (`cdn.ts`: key parsing accepts base64-raw or base64-of-32-hex; URL param is `encrypted_query_param` while the JSON field is `encrypt_query_param`). Outbound: `uploadMedia()` = `ilink/bot/getuploadurl` (honours `upload_full_url` over `upload_param`, `media_type` 1/2/3) → CDN POST of the ciphertext → `x-encrypted-param` → `sendMediaItem` with `cdnMedia{aes_key = base64(hex), encrypt_type: 1}`. __Voice__: `voice.ts` transcodes to AMR-NB via ffmpeg (`-c:a amr_nb -ar 8000 -ac 1 -b:a 12.2k`, stdin/stdout pipes, 30 s timeout); ffmpeg missing or lacking the AMR-NB encoder raises `FfmpegUnavailableError`/`AudioConversionError` and the platform degrades to a file message with an explanatory note (never fails the turn); Lark always sends audio as a file. `cdn_base_url` is configurable (`DEFAULT_WEIXIN_CDN_BASE_URL`).
- **Sessions**: `src/line/session-driver.ts` — ScreamHarness sessions keyed `line-feishu-<hash>` / `line-weixin-<hash>`, per-session FIFO queues, unattended approval (default `auto`: deny rules still apply, blanket approval afterwards, no interactive surface; `yolo` keeps the ExitPlanMode review path; `dontAsk` maps to `bot`: the reversible allowlist approves, everything else is denied (no approval round-trip)), `LineTurnCollector` replies with final content only (thinking deltas and pre-tool narration never reach IM). Metadata `{source:'line', platform}` → channel-managed (not deletable in the session picker). `submit()` accepts `{text, images, files}` and builds `PromptPart[]` (images as `image_url` data URLs, files as paths for the model's own tools). Each session gets `setRuntimeSystemPrompt({append: buildChannelPrompt(platform)})` — the model knows it is on Lark/WeChat, that inbound media arrives as image parts / file paths, and that it has **no screenshot ability** — plus a `line_send_media` host tool (`registerTool` + harness `onToolCall`), sandboxed to the working directory via realpath, ≤ `MAX_OUTBOUND_MEDIA_BYTES` (25 MiB); kind is inferred (`image` / `voice` from audio extensions / `file`) or given explicitly as `image|file|audio`; the sender's returned note is appended to the tool output. Custom `exec` commands pick `/bin/sh -c` (POSIX) or `%ComSpec% /d /s /c` (Windows, `windowsVerbatimArguments`, `{args}` unsupported there — `%LINE_ARGS%` only, and arguments containing `& | < > ^ " %` are refused), run in `work_dir` validated by **realpath** on both sides, and `{args}` is substituted with a function replacement so `$&`/`$'` stay literal.
- **Turn deadline & reset guards**: a turn is raced against a 15-minute deadline (`TURN_TIMEOUT_MS`); on timeout the session is cancelled and the queue slot released instead of wedging the chat. `/new` marks the chat `resetting` (new messages get "try again"), drains the queue, re-checks `pending` inside the lifecycle lock, then drops the session and its `sessionKeyBySessionId` / `mediaSenders` entries. `waitIdle()` sets `closed` first and also drains in-flight session creations.
- **Commands**: `src/line/command-router.ts` — a text-only message starting with `/` is answered by the bridge and never reaches the model (`/status`, `/model [name]`, `/compact`, `/new`, `/help`); unknown commands fall through to the agent; `DESKTOP_ONLY` commands answer "needs the desktop client"; mutating commands refuse while a turn is queued/running. **Custom commands** (`config.commands`, schema `commands[]` with `prompt` xor `exec` + optional `work_dir`): `prompt` returns `{handled:true,prompt}` and the driver runs that text as the turn (`expandPrompt` substitutes `{args}` or appends); `exec` runs `/bin/sh -c` via `runCustomExec` (30 s timeout, 8 KiB output cap, `LINE_ARGS`, work_dir sandboxed by the same realpath rule) and returns its output as the reply. Reserved names (`RESERVED_COMMAND_NAMES`) and duplicates are rejected at config load. Outbound media routes back through the daemon (`driver.setMediaSender(sessionKey, …)` → `platform.sendMedia`).
- **TUI**: `src/tui/commands/line.ts` — feishu guided 6-step setup, weixin QR wizard, lifecycle actions. **Footer channel segment**: `◆ Line: Lark` (blue dot) / `◆ Line: Wechat` (green dot) / `◆ Line: 未连接` (muted) — only the dot is coloured; 30 s polling via `startLinePolling()`, immediate refresh via `refreshLineStatus()`; `autoStart` spawns the daemon on TUI boot (`src/line/auto-start.ts`).
- **CLI**: `src/cli/line-command.ts` + `src/app.ts` wiring.

### Update (`/update`)

Manual and auto update via npm. Silent background version check runs at startup.

- **Version source**: `src/cli/update/latest-version.ts` — `fetchLatestVersionFromNpm()` runs `npm view scream-code version` through the shared launch plan (`npmLaunchPlan()` in `src/utils/exec/npm.ts`): POSIX spawns the bare `npm`, while Windows hands `cmd.exe /d /s /c` one fully quoted `npm.cmd …` command line with `windowsVerbatimArguments: true`, because Node refuses to spawn a `.cmd` batch file at all (EINVAL — CreateProcess cannot run one argument-safely). `shell: true` is deliberately **not** used: it makes Node concatenate and re-tokenize the command line itself, and it triggers DEP0190 whenever args are passed alongside it. Validates semver before returning.
- **Cache**: `src/cli/update/cache.ts` — reads/writes `~/.scream-code/updates/latest.json` with `source: 'npm'` and a Zod schema.
- **Compare**: `src/cli/update/select.ts` — `semver.gt(latest, current)`.
- **Refresh**: `src/cli/update/refresh.ts` — `refreshUpdateCache()` calls `fetchLatestVersionFromNpm()`, writes the cache on success, propagates errors so a transient npm blip leaves the existing cache intact.
- **TUI startup**: `checkForUpdates()` in `scream-tui.ts` calls `refreshUpdateCache()` then `readUpdateCache()` + `selectUpdateTarget()`.
- **Welcome panel**: shows "New version available (x.y.z)" when `hasNewVersion` is true.
- **Preflight**: `src/cli/update/preflight.ts` — `runUpdatePreflight()` prompts interactively (or prints the manual command when non-TTY) and runs `npm install -g scream-code@latest` via `spawn(plan.command, [...plan.args], { stdio: 'inherit', windowsVerbatimArguments: plan.windowsVerbatimArguments })`, with `plan = npmLaunchPlan(installLatestArgs())`. Single step, no git/pnpm. Its 5-minute expiry reaps the whole process tree with `killProcessTree` (`packages/jian`) for the same reason `/update` does, and reports the timeout only after that teardown.
- **Manual trigger**: `/update` in `src/tui/commands/update.ts` — `npm install -g scream-code@latest` through the same `npmLaunchPlan()`, 5-minute timeout, network-error detection with Chinese user-facing messages. Expiry reaps the whole process tree with `killProcessTree` (`packages/jian`), because on Windows the direct child is the `cmd.exe` wrapper and signalling it alone leaves the `npm` / `node` beneath it running.

### /revoke

Undo the last N conversation turns. Anchors at user messages and restores the welcome panel if all messages are removed.

- **TUI**: `src/tui/commands/revoke.ts` — `findUndoAnchorEntryIndex`, `removeUndoContextComponents`.
- **Core**: `packages/agent-core/src/agent/context/index.ts` — `undo()` performs a backward walk, splices messages, and clamps `_tokenCount` down. `promptIdsToUndo(count)` walks the same way (injections passed over, a compaction summary ends it) and names the real user prompts an undo would remove.
- **Files with the conversation**: before undoing, the TUI asks `session.previewUndoFiles(count)`; when those turns changed files it offers `对话和代码一起撤回` / `只撤回对话` (with the file list and a note that shell-command edits are not tracked), then calls `session.undoHistory(count, { files: 'restore' | 'keep' })` and reports restored and skipped files. No changed files → the conversation is undone at once, as before.
- **File history** (`packages/agent-core/src/session/file-history.ts`, one per session, shared by every agent): the structured write tools (Write, Edit, AstEdit) pass it to `withFileMutationLock` (`tools/builtin/file/mutation-queue.ts`, optional `FileMutationRecorder`), so inside the path lock `beforeMutation` keeps the original of each file the first time it changes under a prompt (or notes it did not exist) and `afterMutation` notes the hash of what the tool left. Changes are filed under the main agent's latest real user prompt (`setPromptSource` → `context.latestRealPromptId()`, read at each change, so a resumed session and subagent or scheduled turns file correctly). `restore(promptIds)` puts each file back to its earliest record (deleting files those turns created, via `jian.removeFile`) but **leaves a file alone when its content is no longer what a tool last wrote** (edited by hand or by a shell command) and reports it; files over 5 MB are not copied (`too_large`). `changedFiles` lists only files that really changed (a failed edit that wrote nothing is left out). Undoing with `keep` forgets those prompts (`discard`). Stored in `<session>/file-history/` (index + content-addressed blobs), so it survives a restart. A recorder error never fails a write.
- **Availability**: `idle-only`.

### User Preferences (`/like`)

Collects the user's persona/preferences through a short interactive TUI and injects them into the **main agent** system prompt via the existing `{{ ROLE_ADDITIONAL }}` placeholder. Each `/like` save overwrites the previous preferences.

- **Entry**: `/like` (no arguments)
- **TUI flow**: three free-form text inputs — nickname, response tone, other preferences — followed by a save notification
- **TUI command**: `apps/scream-code/src/tui/commands/like.ts`
- **Persistence**:
  - Structured preferences are saved in `~/.scream-code/tui.toml` under `[like]`.
  - A rendered `~/.scream-code/user-prefs.md` file is written for `agent-core` to load.
- **Prompt injection**: `packages/agent-core/src/profile/context.ts` reads `user-prefs.md` into `PreparedSystemPromptContext.roleAdditional`; `packages/agent-core/src/profile/resolve.ts` maps it to `{{ ROLE_ADDITIONAL }}`.
- **Scope**: affects **new sessions / new agents** created after saving. It does not retroactively update the currently running session's system prompt, and subagents keep their default profiles.
- **Availability**: `always` (works even without an active session).


### Session Trace (`/trace`)

Replays the current session's wire log as a self-contained interactive HTML timeline and opens it in the browser. Long sessions have dedicated performance guards.

- **Entry**: `/trace` (availability `always`)
- **TUI**: `src/tui/commands/trace.ts` — reads `sessionDir/agents/main/wire.jsonl` → `buildTraceCells` → `renderTraceHtml` → writes `tmpdir()/scream-trace.html` (fixed filename + `?v=Date.now()` anti-cache), opens via `open`/`cmd start`/`xdg-open`
- **Builder**: `src/utils/trace/trace-builder.ts` — `buildTraceCells` (user/message/tool cell types); system-context records merge into the next user turn; `turn.prompt` starts a new turn
- **Renderer**: `src/utils/trace/render-trace-html.ts` — three-lane timeline Input/Model/Tools, Seq/Time dual mode, fixed two-column ledger, Turns/Calls folding; `</`→`<\/` escaping against script injection + title/sessionId HTML escaping
- **Long-session performance**: `MAX_DETAIL=4000` / `MAX_CELLS=4000` caps + old cells fold into per-turn summary rows; ledger pagination `PAGE=300`; timeline sampling `ceil(n/1500)`
- **Data model**: `src/utils/trace/trace-types.ts` — `TraceCell` (tokens/TTFT/decoding/model/finishReason/turn)

### Conversation Search (`/search`)

Opens the full-screen session search overlay (same as Ctrl+Shift+F).

- **Entry**: `/search` — `src/tui/commands/search.ts`, opens the full-screen search overlay
- **i18n**: zh/en localized descriptions

### User Message Band (`/hl`)

User messages sit on a faint band so they read apart from the replies; `/hl` toggles it with an immediate re-render.

- **Entry**: `/hl` (alias: `highlight`) — `src/tui/commands/hl.ts` `toggleUserMessageHighlight` + `requestRender`
- **Rendering**: `src/tui/components/messages/user-message.ts` — the `■` mark and the text are always `roleUser` (yellow on dark, orange-red on light), bold; on, each text row also gets a full-width band in `userMessageBg`, only as tall as the text (one spacer row above, no padding rows); off (or below 256 colours, or a `<system-reminder>`), no band. A message past 30 rendered rows shows the first 12, `… N more lines …` and the last 4. Colours are read from the live palette on every render (a theme change rewrites it in place); the cache key carries the toggle, the width and the colours in use.
- **Config**: `ui-preferences.ts` `userMessageHighlightEnabled` (default **on**; only an explicit `false` turns it off); `userMessageBg` is derived from the terminal background like the code panel: a lighter grey on dark grounds and a darker grey on light ones, a wide step so the band is not lost against the page (`userMessageSurfaceFor` in `theme/code-surface.ts`: 13 L* light / 22 L* dark, only `text` has to stay readable on it; fallback `#d8dadd` / `#4a4d52`)

### Turn Elapsed Marker (`/snaptimer`)

Stamps a light-gray elapsed-time marker (e.g. ` 23m 42s`) at the end of the assistant's final reply after each turn; global toggle, persisted.

- **Entry**: `/snaptimer` (alias: `timer`) — `src/tui/commands/snaptimer.ts` `toggleTurnElapsed`
- **Timing**: `src/tui/controllers/streaming-ui.ts` `markTurnStarted`/`formatElapsed`/`appendTurnSummaryLine`; `transcript-controller.ts` `appendElapsedToLastAssistant` matches by turnId and appends to the last line (not in the markdown source, not in the LLM context)
- **Config**: `ui-preferences.ts` `turnElapsedEnabled` (default on), persisted in `<dataDir>/ui-preferences.json`


### Mermaid Diagram Rendering (`/mermaid`)

A ```mermaid fence in an assistant reply is drawn as box art in the terminal's own
columns. Rendering is presentation-only: whenever a frame cannot be drawn
faithfully the original fence is handed back, so the feature can never make a
reply read worse than before it existed.

- **Entry**: `/mermaid` (alias: `diagram`) — `src/tui/commands/mermaid.ts`. A bare
  `/mermaid` opens a three-choice picker (`on` / `ascii` / `off`) built on the
  shared `ChoicePickerComponent`; `/mermaid on|ascii|off` skips the panel.
  `ascii` is the escape hatch for terminals that render box-drawing glyphs two
  cells wide, which would otherwise skew every frame
- **Hook**: the existing `MarkdownOptions.transform` entry point in the TUI
  package — no renderer change was needed, and none was left behind.
  `src/tui/utils/mermaid-diagram.ts` `createMermaidTransformer` replaces
  top-level `code` tokens only; the shared options factory for all three surfaces
  is `src/tui/utils/diagram-markdown-options.ts` (assistant reply, plan box,
  side-chat answer)
- **Direction is chosen by measurement, not by the model**: `draw()` renders both
  directions (about 0.5 ms each, cached per source) and picks on the numbers —
  switch when the original does not fit and the other way does (a seven-block
  chain measures 148 columns left-to-right and 26 top-down), or when both fit and
  the other way saves at least `MIN_ROWS_SAVED_BY_SWITCH` rows, because vertical
  space is what a terminal runs out of. A switch is announced in a localized
  note, so the reader knows the layout is not the one the model wrote. Only when
  both directions overflow does the block fall back to being a code block
- **Geometry rules** (each one measured, see
  `test/tui/utils/mermaid-diagram.test.ts`): rows are quoted as inline-code spans
  with trailing blanks dropped first, because CommonMark strips one space from
  each end of a span when *both* ends are spaces and that would shift a frame a
  column; rows are joined with hard breaks; a frame is never scaled or wrapped —
  wrapping folds it in half
- **Never rewrite text it cannot draw from**: the document is rebuilt from token
  `raw`, which the lexer does not preserve for CRLF input, so the transform
  compares its own rebuild against the input and abandons the whole pass when
  they differ. Missing a diagram is acceptable; changing a reply's line endings
  on the way is not
- **Notes are translatable**: every reason shown under an undrawn block goes
  through `t('mermaid.note.*')`, so a Chinese UI never sees an English
  diagnostic. The one exception is the drawing library's own incompleteness
  warning, which has no translation to offer
- **Streaming**: drawing always waits for the reply to finish — measured, a
  half-written frame changes shape about ten times per reply. `assistant-message.ts`
  `setStreaming`, driven by `streaming-ui.ts` `onStreamingTextUpdate` /
  `onStreamingTextEnd`, is what holds it back; thinking blocks are never drawn.
  `resetLiveText` also settles the block it abandons: an aborted request or a
  retried step leaves that message on screen with no further updates, and a
  component still claiming it is mid-stream would never draw
- **The note is static**: a live-width variant (measure the transcript width at
  render time, re-sync on measurement, quote the number) was built and then
  removed — the model cannot observe the terminal either way, and a runtime number
  could lag a request or contradict itself on a narrow window. Layout guidance
  instead uses a rule needing no window knowledge: horizontal by default, **never
  more than five blocks side by side** (frame width is set by what sits next to
  each other — about 12 columns per block, so five lands near 60), `TD` when a
  chain would run too wide, a four-rung ladder when it will not fit, and never
  cutting content. `terminal-diagram-prompt.ts` exports a plain function returning
  that static text
- **Telling the model**: the note is appended through the runtime system prompt
  (`setRuntimeSystemPrompt`), TUI only — other surfaces do not draw and must not
  claim it. Written **trigger-first**: an earlier draft listed only the format
  rules plus a six-node cap, and the model read that as permission to explain
  less, trimming diagrams to comply and asking the user whether to redraw one.
  `terminal-diagram-prompt.test.ts` asserts both halves: that the claims are true
  against the real renderer, and that the note contains no node quota and says
  splitting — not cutting — is the answer to size. Synced from
  `session-manager.ts` `setSession` and on every `/mermaid` change; withdrawn when
  the mode is `off`
- **Config**: `ui-preferences.ts` `mermaidDisplay` — one of `on` / `ascii` /
  `off`, default `on`, persisted in `<dataDir>/ui-preferences.json`. One field,
  not a mode plus a charset flag: the two were collapsed because every real
  combination a user could reach was one of these three
- **Known limit**: box-drawing glyphs are East-Asian-Ambiguous, so a terminal
  that renders them double-width skews every frame — that is what
  `/mermaid ascii` is for, and it needs a real-terminal check, not a test
- **Rejected after measuring**: PNG rendering (SVG scaled to a pixel budget from
  the terminal's column budget, so it has no width problem at all). Quality is
  fine (verified: Chinese labels render, 23% non-background pixels) but the cost
  is a native rasterizer per platform, bundled fonts, a subprocess with real
  timeouts, and a protocol surface limited to kitty/iTerm2/Ghostty/WezTerm. The
  character path stays. Also rejected: label wrapping, since the drawing library
  the TUI uses has neither wrapping nor width-aware layout
  (measured: `<br/>` has no effect and long labels are truncated) — it would mean
  writing a layout engine

### Image Generation (`/image`, `/config image`)

Draw or edit an image through one built-in skill and one tool. Unlike `/dream`,
the skill is model-invocable: an intent (做图 / 做海报 / 生图 / 生成图片 /
图生图 / 改图) reaches it, and `profile/default/system.md` carries a permanent
"Image generation capability" note that introduces the feature as a suggestion —
the model keeps judgment (ambiguous requests may still use the built-in diagram
rendering).

- **Config**: `/config image` is a hidden `/config` argument (never listed in
  autocomplete), implemented by `handleImageConfig` in
  `apps/scream-code/src/tui/commands/auth.ts`. Flow: provider preset picker
  (OpenAI official / Volcengine Ark / custom entry) → masked API-key dialog
  (the value never enters the model context) → model → optional image-edit
  URL/model overrides (custom entry only; Enter keeps defaults). The wizard
  stores FULL endpoint URLs (`url`, optional `edit_url`) and requests use them
  verbatim — nothing is appended or completed. When `edit_url` is absent and
  the main URL ends in `/images/generations`, the tool derives the sibling
  `/images/edits` endpoint; otherwise an edit request asks for `edit_url`.
  Writes `<screamHome>/image-config.json` (0600) and probes model listing
  non-blocking. Re-running while configured shows the current model/provider/URL
  first (status line + first-dialog hint) so an overwrite never happens by
  surprise.
- **Skill**: `packages/agent-core/src/skill/builtin/image.{md,ts}` — trigger
  words, the user's prompt passed through as written (only size / mode are
  the model's to decide), mode selection (new / edit / continue), unconfigured
  → guide `/config image` then continue the original request without making
  the user repeat it.
- **Prompt fidelity** (`tools/builtin/image/prompt-fidelity.ts`): the skill's
  "pass it through" is enforced by the tool, not left to the model.
  `resolveExecution` returns an error result (no approval, nothing sent) when
  the prompt, matched against the conversation in 4-token runs (a CJK
  character or a run of other letters/digits is a token — a run stops at CJK;
  case, width and punctuation ignored), adds over max(6 chars, 15%) of text
  not found in the sources; the added stretches are quoted. Sources: the
  user's own messages, the *arguments* of a slash-invoked skill (never the
  skill text), cron prompts, compaction summaries, tool results except
  ImageGenerate's own (its refusals quote the added text), and assistant text
  from before the current user prompt — the current reply is not a source, so
  writing a spec out first does not launder it. Reminders, hook output,
  notifications and model-invoked skills are not sources.
  `rewriteRequested: true` (only when the user asked for a rewrite) skips the
  check. After a 5xx / 408 / 429 / network failure, a changed prompt under the
  same user prompt is refused (shortening is rewriting too) until the user
  writes again. Tools built without `promptSources` skip both checks.
- **Tool**: `packages/agent-core/src/tools/builtin/image/image-generate.ts` —
  `ImageGenerate`, main-agent-only (mounted in `agent/tool/index.ts`,
  whitelisted in `profile/default/agent.yaml`, cataloged in `WRITE_TOOLS`,
  never auto-approved). Stream-first SSE with sync fallback when the gateway
  rejects `stream`/`partial_images`; `size` has a one-shot retry that flips
  the size mode (explicit ↔ omitted, omitted-rejected → `1024x1024`) so strict
  services still produce an image. Unified response extraction
  (b64_json/url/nested), session state in `<screamHome>/image-sessions/`
  (0600, name-sanitized against traversal), output to
  `outputs/image/<session>/turn-NNN.png`. Input paths pass
  `resolvePathAccessPath` (Read's policy: sensitive files rejected before
  approval and before any bytes leave the machine); the turn's abort signal
  cancels in-flight requests and a pre-write check prevents post-cancel side
  effects.
- **Routing note**: config state is deliberately NOT injected per prompt
  render — the tool's unconfigured error is the authoritative answer (static
  rule + runtime enforcement).
- **Tests**: `agent-core/test/tools/image-generate.test.ts` (config gating,
  stream fallback, SSE tail, sensitive-path block, verbatim URL, edit-channel
  overrides), `test/skill/builtin-image.test.ts`,
  `test/profile/default-agent-profiles.test.ts` (capability-note assertions).

### Scheduled Tasks (`/cron`)

Scheduled tasks were a model-only capability for a long time: `CronCreate` / `CronList` / `CronDelete` are registered for the agent and the scheduler plus on-disk store behind them are complete, but there was **no user-facing surface at all** — a task became visible only as the message it injected when it fired, and neither the list, the next fire time nor a delete path existed for the user. `/cron` closes that gap.

- **Entry**: `/cron` (alias: `crontab`) — `src/tui/commands/cron.ts` `handleCronCommand`. Bare `/cron` or `list` opens the picker panel (`ChoicePickerComponent`); `add` jumps straight to the wizard; `rm <id>` deletes without a panel. Rows show the expression as the label and `schedule · next fire · once/repeating · expired · prompt preview` as the description, `d` deletes behind a confirm panel, and an empty list renders one create row so the panel is never a dead end
- **Create wizard**: schedule presets → type the task → once/repeating. Presets are `*/5 * * * *`, hourly, daily 09:00, daily 18:00, weekdays 09:00, plus a raw-expression step. Nothing is validated in the TUI: the core's message is shown verbatim, so there is one wording for one rule
- **RPC chain**: `rpc/core-api.ts` (`AgentAPI`: `listCronTasks` / `createCronTask` / `removeCronTasks` + the `CronTaskInfo` DTO) → `agent/index.ts` `rpcMethods` (implemented where the manager lives, beside the `requireCron` guard) → `session/rpc.ts` and `rpc/core-impl.ts` forwarders → node-sdk `rpc.ts` + `session.ts` → TUI. The methods are **agent-scoped, not session-scoped**: `Agent.cron` is `null` for sub agents, which throws `cron.unavailable` (mirrors the `skills === null` guard in `activateSkill`)
- **One set of rules**: `tools/cron/schedule.ts` holds every create gate (`validateCronSchedule` for killswitch / parse / 5-year window / session cap / byte budget / one-shot rollover, `scheduleCronTask` for the re-check plus insert), and both callers go through it — `CronCreateTool` maps a failure onto `{isError, output}`, the RPC path throws `cron.invalid` carrying the same string. `test/tools/cron/schedule.test.ts` asserts the two paths reject with the *identical* sentence; that assertion is what keeps the model's rules and the user's rules from drifting apart
- **`/cron` on the phone**: `line/cron-commands.ts` speaks the same session RPC the TUI uses (`listCronTasks` / `createCronTask` / `removeCronTasks`), so a task created in a chat belongs to that chat's session and the relay below delivers its fires back to the same chat. There is no "run now" RPC, so the command surface is list/add/rm only.
- **Scheduled tasks reach the chat**: `CronManager.handleFire` emits `cron.fired` and steers the agent, so a fired turn has no `message.context` — nothing could reply to it. `SessionDriver.attachCronForwarder()` subscribes once per live session and hands fires to `CronRelay`, which announces the fire (`buildCronReminderChip` copy), collects the final text with `LineTurnCollector` (now in `line/turn-collector.ts`), and sends through `setProactiveSender()`. Delivery targets come from what each platform cached on inbound: Lark `chatBySession` + `sendToChat`, WeChat `latestTargets`/`contextTokens` + `sendText`; both return `ProactiveDelivery` (`sent` / `no-target` / `failed`) and never throw. Three rules: a fire arriving while a user turn runs is dropped (steer merged it into that reply); one forward per session at a time; a fired turn that ends with no text is reported to the chat (`buildCronFailureNotice`, `status.cron_empty`) instead of ending in silence. The collector's guard drops a turn that never reports its end after 15 minutes so a stuck task cannot block later fires. WeChat cannot push after a restart until the user messages again — that is the platform's `context_token` model, not a bug.
- **IM interrupt**: `/stop` calls `driver.stopActiveTurn(sessionKey)`, which bumps a per-chat stop epoch (queued turns captured before the bump drop themselves silently — "stop" must cover the messages just sent, not only the one executing) and resolves a stop promise raced inside `runTurn`, which then `session.cancel()`s — the aborted turn returns `{ silent: true }` so the chat does not get the same sentence twice (the router already replied). It is deliberately **not** busy-gated; every other state-changing command is. `/stop` arms a 10 s escalation (`armStopEscalation`): if the turn still has not settled, `forceCloseSession()` closes the live session *without deleting it* — closing the RPC is what unblocks a hung `cancel()`, and the next message resumes the same session id (what killing the agent process achieves). `/cancel` reuses that machinery: stop, reset, and fall back to close-then-reset when the reset cannot proceed within the same window. All of this state is per chat (`activeTurns`, `stopEscalations`, the stop epoch): one chat's turn must never hide, interrupt, or disarm another's.
- **Queued receipt**: a message that lands behind a running turn triggers `LineTurnJob.onQueued(position)`; the daemon sends `queuedNotice(position)` right away. Silence for minutes reads as a dead bot.
- **Voice capability is probed once at startup** (`line/voice-support.ts`, `driver.probeVoice()`), reported in `/status`, and never throws — `unknown` means "try anyway". A sent voice item logs `voice submitted without delivery receipt`: the gateway's `ret: 0` is **not** a delivery confirmation.
- **Shutdown grace is 60 s** (announced on stderr) so a restart no longer cuts a turn mid-tool; the resolved `workDir` is printed at startup, and a config without `workDir` warns instead of silently inheriting the launch directory.
- **No approval gate on the command path**: the wizard and the delete confirmation are the user's own consent. The tool's literal approval rule stays as-is for model-initiated creates
- **Fire surfaces twice**: the lasting record is the transcript block (`CronMessageComponent`, `kind: 'cron'`), and the live signal is a status-row chip built by `tui/utils/cron-chip.ts` (`buildCronReminderChip`) and pushed through `host.showReminderActivity(text, tone)` from `handleCronFired`. Copy: `⏰ 定时任务已触发：{preview}` / `（合并 {n} 次）` / `⏰ 一次性提醒已触发：…`, with `⚠️ 定时任务已过期，仍触发：…` + warning colour for a stale task; precedence stale → coalesced → one-shot → plain; the prompt is sanitized (`previewText`) and capped at 40 code points because it is model-authored text written into a terminal row. Own slot, 10 s TTL, drawn left of the collaboration ticker (see the status-bar contract)
- **Store is untouched**: `<sessionDir>/agents/main/cron/<8hex>.json`, reloaded on resume. The panel persists nothing of its own
- **Tests**: `packages/agent-core/test/tools/cron/schedule.test.ts` (gates + the two-path coupling), `packages/node-sdk/test/session-cron.test.ts` (full chain, create → list → remove plus the verbatim rejection, and `scheduledTasks: false` across create/resume), `apps/scream-code/test/tui/commands/cron.test.ts` (panel, confirm, wizard, guards), `packages/agent-core/test/tools/cron/when.test.ts` + `cron-create-clock.test.ts` (in/at, local clock, DST edges, approval delays, the off switch), `apps/scream-code/test/line/session-driver-resume.test.ts` (restart wake-up, including one against the real core's on-disk layout)



### Plugin Center (`/plugin`) & Code Extensions (`/extension`)

Manages installed plugins and browses installable plugin packages; `/extension` manages code plugins (dynamic-import runtime). `/skill` is the hidden compat alias of `/plugin` (routeable but not shown in completion/help).

- **Entry**: `/plugin` (aliases: `skills`, `plugins`; hiddenAlias: `skill`), `/extension` (aliases: `extensions`)
- **TUI**: `src/tui/commands/skill-center.ts` — picker panel: `Enter` activate, `i` install-and-inject, `d` uninstall
- **Extension runtime**: `packages/agent-core/src/plugin/runtime/extension.ts` — `discover()` (by manifest `entryPoint`), `load()` (cached dynamic import through a `file://` URL; a per-entry generation appends `?scream-reload=N` after deactivate or a failed load/activate), `activate()` (register manifest hooks first, then call `module.activate(ExtensionContext)`; roll back and invalidate the cached module on failure), `deactivate()` (unwinds hooks/subscriptions/tools and invalidates the cached module, so an edited entry is re-imported); `ExtensionContext` = `{ services, events, config, pluginId }`
- **Event bus**: `packages/agent-core/src/agent/events.ts` — `EventSubscriptionBus.subscribe(type|'*')` / `dispatch()` (handler errors are swallowed, never break the main loop); manifest hooks register in bulk via `session/hooks/engine.ts:registerAll`
- **/extension subcommands**: `src/tui/commands/extension.ts` — `activate|deactivate|reload|status [pluginId]`; bare `/extension` = status; `reload` = deactivate + activate in the client, so an edited plugin is re-imported without a process restart; goes through `session.activatePlugin` / `deactivatePlugin` / `pluginExtensionStatus`
- **Self-authored plugins**: `ManagePlugin {action:"register_generated"}` accepts a manifest with `entryPoint` (the path must start with `./` and stays confined to the plugin directory via realpath — `plugin/manifest.ts:resolvePluginPathField`); registration never imports the module, only `activate` runs it. The authoring contract lives in `docs/plugins.md` and is linked from the system prompt's Product Documentation table + Suggesting Capabilities
- **Activation text unified to plugin**: `skillact.activated` = "▶ Activated plugin: …" (i18n en/zh)
- **Plugin display name**: plugin-package skills show `displayName` instead of the raw plugin id
- **Uninstall impact**: plugin skills can only be uninstalled as a whole package (the SDK throws `removeSkill` for plugin skills); the confirm dialog spells out that the entire package (N skills) will be removed. Manual skills still go through `removeSkill`
- **AGENTS.md excluded from skill scanning**: `packages/agent-core/src/skill/scanner.ts` adds `agents.md` to `DOCUMENTATION_MARKDOWN_LOWER`
- **Marketplace fallback**: `src/tui/commands/skill-marketplace.ts` provides the built-in installable plugin package list
- **Loading overlay**: `SkillCenterLoadingComponent` shows a spinner while loading installed skills and marketplace data
- **Core install/remove**: `packages/agent-core/src/session/index.ts` — `Session.removeSkill` (manual install unit), `Session.injectSkillRoots` (loads new plugin skills without restarting the session)
- **Registry helpers**: `packages/agent-core/src/skill/registry.ts` — `SkillRegistry.ejectPlugin` / `removeSkillPath`
- **RPC chain**: `packages/agent-core/src/rpc/core-api.ts` → `core-impl.ts` → `session/rpc.ts` → node-sdk → TUI, adding `removeSkill` / `injectPlugin`
- **Tests**: `apps/scream-code/test/tui/commands/skill-center.test.ts`, `packages/agent-core/test/skill/install-paths.test.ts`


---

## TUI Runtime Behaviors (apps/scream-code)

### Tool Card Rendering (Bash / Grep)

- **Bash**: `src/tui/components/messages/shell-execution.ts` — collapsed card always shows the command (`highlightLines(command,'bash',colors)` syntax highlight + dim `$ ` prefix), collapsed limit `SHELL_COMMAND_COLLAPSED_LINES=3` lines, ctrl+o (block expansion) reveals the full command; grouped rows show only the recap (`see the Activity Block section`)
- **Grep**: `tool-renderers/glance-lines.ts` `GlanceLinesComponent` — `truncateToWidth(line, width, '…')` hard-truncates without wrapping; `tool-renderers/summary.ts` `grepGlance` — structured `display.search_results`, `GLANCE_SAMPLES=3` samples, `path:line` column alignment, dim directory + default-color filename, amber line number, `+N more`

### Streaming Token Pacing

Decouples "arrival" from "display" — a shown-length cursor on the draft gains budget each frame by the measured arrival rate: fast models stay smooth, slow models don't freeze, bursts spread over several frames.

- **Controller**: `src/tui/controllers/streaming-ui.ts` `flush()`/`advanceAssistantShown()`/`finalizeAssistantStream` (forces a full flush at the end)
- **Constants**: `src/tui/constant/streaming.ts` — `SMOOTH_FRAME_MS=50`, `MIN_CHARS_PER_FRAME=1`, `MAX_CHARS_PER_FRAME=25`, `DEFAULT_ARRIVAL_TOK_PER_SEC=50`, plus catch-up constants `SMOOTH_CATCHUP_THRESHOLD=250`, `SMOOTH_CATCHUP_DIVISOR=8`, `SMOOTH_CATCHUP_MAX_PER_FRAME=300`; thinking/tool still flush at `STREAMING_UI_FLUSH_MS=50`
- **Char budget**: the frame budget is a token budget (`measured tok/s × SMOOTH_FRAME_MS`) converted back to characters by `charsForTokenBudget()` in `src/tui/utils/speed-tracker.ts`, so Chinese and Latin pacing both follow the measured rate; `MAX_CHARS_PER_FRAME=25` bounds a burst while the display is keeping up — once the pending backlog exceeds `SMOOTH_CATCHUP_THRESHOLD=250` characters the frame budget grows to `ceil(backlog / SMOOTH_CATCHUP_DIVISOR)`, capped at `SMOOTH_CATCHUP_MAX_PER_FRAME=300`, so a provider faster than ~500 chars/s converges within ~8 frames instead of accumulating backlog until `finalizeAssistantStream`
- **Speed**: `src/tui/utils/speed-tracker.ts` — `SPEED_WINDOW_MS=3000`, `SPEED_MAX=200`, `estimateTokens()` (CJK ≈ 1 token/char, Latin ≈ 4 chars/token), `getSharedSpeedTracker()`; observation point `streaming-ui.ts` `recordSpeedObservation`

### Activity Block (per-turn reasoning + tool calls)

One turn's reasoning and its tool calls collapse into a single block — every tool except `AskUserQuestion` (its answered card) and `ExitPlanMode` (the plan box); `Read`, image reads and subagents are rows like any other. Collapsed (the default state) it is fourteen rows (`/blockrows` picks 5/8/10/14/20; a stored value no longer offered falls back to the default): the header (step/tool counts, `+added -removed` with a zero side left out, the live `toks/s` slot while the turn runs — a settled block drops it) and the newest steps. Expanded (Ctrl+O) it is a tree: per-tool body `ACTIVITY_GROUP_TOOL_EXPANDED_LINES=10` (`/blockrows` 5–30), whole-block ceiling `ACTIVITY_GROUP_EXPANDED_LINES=60` with a `… N more steps` row, reasoning excerpt `ACTIVITY_GROUP_THINKING_EXCERPT_LINES=10`. A running block anchors its expanded window on the newest steps and counts the older ones above them (`… N earlier steps folded`); settling flips the window back to the first step. In both states the tree runs down every step's body and closes on the very last row of the block (`└`).

- **Component**: `src/tui/components/messages/activity-group.ts` — borrows the real `ToolCallComponent`s (never mounts them; `getToolComponents()` exposes them to lookups by subagent id), 200ms throttle, rebuilds rows on width/invalidate changes, spins only while the turn is streaming
- **Folded budget**: rows are spent from the newest step back; the newest four steps keep their own rows first, then change previews and a running subagent's live line get what is left (the newest edit keeps a preview even with one row left)
- **Change view** (`components/messages/file-change.ts`): one renderer for an Edit / Write in both states — `number sign text`, removed lines on `diffRemovedBg`, added on `diffAddedBg` (no bands below 256 colours), code syntax-highlighted (`highlightLines`, cached), the words of an isolated one-line replacement on `diffRemovedWordBg` / `diffAddedWordBg` in bold (paired on the full row list so both states mark the same words; skipped when most of the line changed). Folded: changed lines only, up to `/blockrows` "changed lines per edit" (default 12; 0, 4, 8, 12; 0 = off) plus `… N more`. Expanded: the same rows plus the unchanged lines around them and `… N unchanged lines …` between changes, then any result lines past the summary (stale-read warning, LSP report); the card's own diff, the repeated path/counts and "ok" are not shown. Rows come from the tool's `file_diff` display (`preview` with `add` / `delete` / `context` / `gap` rows, `previewTotal`; agent-core `fileDiffDetails`, up to 40 changed rows): added text, Edit's old_string text, and an unchanged line's text only when it appears in what the call carried (new_string / content) — so a Write overwrite or a line-range Edit keeps deleted lines as a count ("删除 N 行"). The display is kept on the tool result `ContextMessage` (`display`, stripped by the projector, never sent to the model), so a resumed session redraws the change with its line numbers; a record from before that falls back to the Edit's own strings without numbers (in both states), a Write shows none. Edit / Write chips use the reported counts too. A shell command's `file_changes` (see Edit Reliability) renders through the same view, each file's rows under a row naming it, after the command's own preview when expanded.
- **Image reads**: one row while folded (chip `png · 1280×720 · 312 KB`); expanded, the thumbnail sits under the row inside the tree on terminals that draw images (kitty / iTerm2 lines pass through `RawLine` untouched), nothing extra elsewhere
- **Subagents**: an `Agent` call is a row; its status follows the subagent's phase (a run handed to the background keeps its running mark), a running one shows its latest activity (`toolcall.in_use` / `toolcall.used`) on a line under the row, expanded shows the card's sub-tool list; parallel subagents are rows side by side (WolfPack's per-subagent cards too)
- **Staying newest**: while a turn runs the block is the newest thing on screen. Notices the work raises become rows of the open block — `attachNote` (background command done, model-activated skill via `absorbEntry`, output-limit cut, storm breaker, every `showStatus` / `showNotice` line), `attachNotice` (background tasks), approvals (under their call, or at the end for a subagent's call). Conversation-level inserts close it first through `sealBeforeInsert` in `TranscriptController.appendEntry` (a steered message, a cron prompt, a hook result) and at the direct mounts (an answered question, compaction); the work after them opens a fresh block below
- **Sealing**: a block is created lazily by its first reasoning/tool content and sealed as soon as visible assistant text appears, at a plan card, and at the inserts above, so each stretch of work stays next to what it produced
- **Wiring**: `streaming-ui.ts` (`ensureActivityGroup` / `endActivityGroup` / `registerActivityGroupEntry` / `sealBeforeInsert` / `attachNote`), turn boundaries from `session-event-handler.ts`, `session-replay.ts` (passes the saved `display` to results), `transcript-controller.ts` (`appendEntry`, `clearAndRedraw`), `scream-tui.ts` (`beginSessionRequest`, `failSessionRequest`)
- **Row labels**: grouped rows recap the action (`verb name · short arguments · chip`) — Bash keeps its last unquoted command segment, path tools keep `…/last/two`, pattern tools keep the pattern; the card itself stays unchanged
- **Ctrl+O**: a mode — it sets every expandable piece of the current turn (up to the last user message, skill activation, cron notice or folded history) and new blocks come up in the mode last set

### Fenced Code Panels

Fenced code renders as a theme-aware background panel instead of ```` ``` ```` border rows: `codeBlockBorder: () => null`, `codeBlockIndent: ' '`, and `codeBlockLine` in `theme/pi-tui-theme.ts` (palette colour `mdCodeBlockBg`), backed by the optional `codeBlockLine` hook in `@liutod-scream/pi-tui` ≥ 0.85.2.

### Reply Body Colours (markdown)

The reply's plain prose carries **no colour at all** — `AssistantMessageComponent` builds `Markdown` without a `defaultTextStyle`, so body text follows the terminal's own foreground. Only structure and semantics are tinted, and the tinting lives in `createMarkdownTheme` (`theme/pi-tui-theme.ts`) + the palette (`theme/colors.ts`):

- **emphasis** (`**text**`) → `mdBold`, always with SGR bold. Violet in both palettes: dark `#C9A0FF` (bright, 7.9:1), light `#6C2B8C` (deep, 8.9:1). Brightness carries the mode; the meaning stays one hue.
- **block quotes** → `mdQuote` for both the text and the `│` border. Pink in both palettes: dark `#FF6B9D` (6.2:1), light `#C2185B` (5.9:1).
- The two hues are the **same in both palettes** (violet = emphasis, pink = aside); only brightness is tuned per mode, and emphasis stays the heavier mark (brighter on dark, deeper on light). `test/tui/theme/markdown-theme.test.ts` locks that hierarchy and the heading rule below.
- **`bold` is not a weight primitive**: pi-tui renders a heading as `heading(bold(text))`, so a coloured `bold` repaints the whole heading. `heading` therefore strips SGR before applying `mdHeading`, and `tableHeader` stays `chalk.bold`. Any new place that needs bold *without* the emphasis hue must use `chalk.bold`, never the theme's `bold`. Inline code inside a heading loses its green — accepted, a heading reads as one unit.
- headings `mdHeading` (amber, bold), inline code `primary` (green), links `mdLink` (cyan) + `textMuted` URL tail, list markers `roleAssistant`.
- bold / italic / strikethrough / underline / table headers outside `bold` stay SGR-only — but note markdown bold now *does* carry `mdBold`.
- the cli-highlight `quote` token inside a fence is **not** `mdQuote`: both highlight themes map it to a neutral (`muted`), so syntax previews never pick up the block-quote hue.

### Cache Hit Rate Footer & Usage Accounting

Footer persistently shows the cache hit rate and token usage (session accumulation + model badge glow).

- **Footer**: `src/tui/components/chrome/footer.ts` — **one row at every terminal size** (`DOCK_FOOTER_ROWS` = 1), fitted **item by item** through `fitRow` (`utils/fit-row.ts`): each item carries styled `variants` (longest first) plus a `rank` (priority of shrinking to the next variant, or one per step) and optional `dropRank` / `keep`; under pressure the highest-ranked step goes first (tie: the later item), items shrink, then drop whole — nothing is ever cut in the middle, and the row is always exactly `width` columns. **Left, how Scream runs**: model name (bold; **glows while a turn runs** — green while the model works, blue while a tool runs, steady with motion off; `styleModelName`; removed by mistake in the bottom-area rework and restored), the **mode pills `计划/融合 → RLM → 群狼`, only while that mode is on** (own colour + bold, no marker glyph or emoji; the plan/fusion slot is as wide as the wider of the two), `目标 {time} · {turns}轮` (only while a goal is active; shortens to `目标 {turns}轮` → `目标`), the running counters (`后台任务 xN · 后台Agent xN · 前台Agent xN`, collapsed to `运行中 N`, hidden at zero), cache hit rate `缓存 92%` (only after the first input tokens; green ≥ 90%; one variant, because a bare `92%` says nothing), balance (only for a provider whose balance can be read — official DeepSeek `api.deepseek.com`, official Kimi `api.moonshot.cn`, TodAPI `todapi.work` / `api.todapi.lol` in USD from `GET /v1/usage` `remaining`, matched by exact hostname in `agent-core/src/session/provider-balance.ts`; **a balance belongs to the model it was read for**: `ScreamTUI.setAppState` drops it and looks the new model up whenever `model` changes, unless the patch carries `providerBalance` itself), `git +{added} -{deleted}` (only when the tree has changes; from the cache behind `LifecycleController.getGitDiffStats`). **Right, what needs attention**: the **notice slot** (`setNoticeProvider`, read live; it shrinks to 48 → 34 → 22 → 14 columns, then goes), the MCP pill (see below), jobs that need the person, `◆ Line: 飞书|微信` **only while the daemon runs** (a configured but stopped channel is a normal state and says nothing; the dot carries the channel colour; shortens to `Line`), and the **context gauge at the edge** as `ctx  {bar} {percent}` (thin rule: the used share `━` and the whole-number percentage in the usage colour — plain text, then warning, then error — the rest a `border`-coloured `─` track, the label dim; floored with at least one lit cell for non-zero usage, `<1%` below one percent) — a transient hint (Ctrl+C confirmation) takes the gauge's place while active. **Two kinds of item**: the model, the mode pills, the goal, running work, MCP trouble, waiting jobs and the context percentage are `keep` (they only shorten); cache, balance, git, the channel and the notice appear while there is room. Order of giving way: git → channel → balance → cache → the gauge's bar 10 → 6 → none cells → running counters collapse → the notice shrinks, then goes → the model name is cut to 7 columns → the gauge drops its `ctx` label → the name is cut to 5; while the Ctrl+C hint is up it is `keep` and the model name becomes droppable. **No key hints**: the idle keys repeat the tips above the editor, and `Esc 中断` sits on the status row next to the phase it interrupts (the reference project also keeps its footer to one row of mode, tasks and one notification). Only the model name's glow animates; the clock repaints at `GLOW_TICK_MS` (30 fps) while a turn runs with motion on, otherwise once a second (`CLOCK_TICK_MS`) while a turn runs or a goal is active. New footer text lives in the `footer.*` i18n keys (both locales).
- **TUI accumulation**: `src/tui/controllers/session-event-handler.ts` `handleStepCompleted` accumulates `turn.step.completed` usage into `appState.sessionUsage` (compaction produces no such event, so it is excluded)
- **Agent-side persistence**: `packages/agent-core/src/agent/usage/index.ts` — `turnTotal` field, `record(scope:'turn')` accumulation, `records/index.ts` keeps `usageScope` on restore/replay; `session-manager.ts` `syncRuntimeState` seeds with `status.usage.turnTotal`
- **Cache-write separate accounting**: `packages/ltod/src/providers/openai-common.ts` — pulls `prompt_tokens_details.cache_write_tokens` into `inputCacheCreation`; the three buckets are disjoint (input/cacheRead/cacheWrite)

### Startup Empty-Session Pruning

On startup, prunes working-directory empty sessions that never received a user message and were never named (best-effort, does not block startup).

- **Location**: `src/tui/managers/session-manager.ts` — `PRUNE_EMPTY_SESSION_GRACE_MS = 5*60*1000` grace window; `isPrunableEmptySession` (keeps archived / already-prompted / placeholder-title / within-grace sessions); `hasRealTitle` treats 'New Session' as unnamed; skips the session about to be used; every delete decision re-verifies the candidate with a live per-session read (the startup prefetch snapshot only enumerates candidates for the sweep)

### Model Refresh & Switch Confirmation

- **Refresh**: `src/tui/commands/config.ts` `handleModelCommand` → `refreshModelsForPicker` (`harness.getConfig({reload:true})` raced against a 2s timeout)
- **Status confirmation**: after `setModel`/`setThinking`, `session.getStatus()` re-reads `effectiveAlias`/`effectiveThinking` (the provider may route to a different variant)
- **Cache warning**: switching models with `contextTokens > 0` prompts "switching models invalidates the existing prompt cache - use /new to avoid extra token costs."

### Clipboard Copy

On selection release, writes the selected text to the system clipboard (`pbcopy` / `wl-copy` / `xclip` / PowerShell), replacing the OSC 52 that most terminals silently drop; has a degradation path on failure.


---

## Agent-Core Mechanisms

### Fusion Plan

`EnterPlanMode` supports a `mode: 'fusion'` argument. When the main agent enters fusion plan mode, it is prompted to call the `FusionPlan` built-in tool instead of writing the plan manually. `FusionPlanTool` spawns multiple `plan` subagents in parallel via `SessionSubagentHost`, each exploring the task from a different angle, then a synthesis subagent merges the outputs into a single consolidated plan. The synthesized plan is written to the session plan file with `strategy: 'fusion'`.

- **Angles**: correctness/edge cases, minimal invasiveness, and architecture/maintainability.
- **Worker count**: defaults to 3; configurable per invocation (`worker_count`, 1–3).
- **Timeout**: default 600 seconds per worker; configurable (`timeout_seconds`, 30–3600).
- **Recursion guard**: `FusionPlanTool` is only registered on the main agent. `plan` subagents have `spawns: [explore]` and cannot recursively invoke `FusionPlan`.
- **TUI toggle**: `Shift+Tab` cycles `off → plan → fusionplan → off`. The `fusionplan` state sets `strategy: 'fusion'` via `setPlanStrategy` RPC; the main agent then calls `FusionPlan` on the next turn.
- **Plan mode injection**: when `planMode.strategy === 'fusion'`, the `PlanModeInjector` injects independent fusion prompts telling the main agent to use `FusionPlan` instead of writing manually.

The LLM should choose `mode: 'fusion'` for ambiguous, large, or multi-approach tasks and `mode: 'normal'` (default) for straightforward or localized changes. See `packages/agent-core/src/tools/builtin/planning/enter-plan-mode.md` for the full decision guide.

Key files: `packages/agent-core/src/tools/builtin/planning/fusion-plan.ts`, `packages/agent-core/src/agent/injection/plan-mode.ts`, `packages/agent-core/src/tools/builtin/planning/enter-plan-mode.ts`, `packages/agent-core/src/profile/default/system.md`.

### Compaction Pipeline

Three-stage compaction pipeline coordinated at the `beforeStep` hook
in `packages/agent-core/src/agent/turn/index.ts`. Each step, before the LLM call:

```
Stage 1: Micro (zero LLM) → truncates old tool results to placeholders, always enabled, triggers at >= 50% usage
Stage 2: Full  (one LLM)   → LLM summarizes old messages, triggers at >= 85% of the window (or reserved-context rule)
Stage 3: Block (safety net) → blocks the turn until compaction completes, triggers at >= 90% of the window
```

- **Off mode**: `loop_control.compaction_mode = "off"` disables Stage 1 and the
  auto parts of Stage 2/3 entirely (`MicroCompaction.setEnabled(false)` gates
  the context read paths; `checkAutoCompaction`/`afterStep` no-op; the block
  threshold becomes a one-time wrap-up warning). Context overflow in off mode
  surfaces as an error instead of triggering `handleOverflowError`. Manual
  `/compact` still runs the full pipeline (its micro stage no-ops).

- **Predictive trigger**: estimates next-step token growth and proactively compacts before overflow, rather than waiting for it to happen.
- **Circuit breaker**: 3 consecutive compaction failures → auto-compaction disabled for the current turn, auto-resets next turn.
- **Timeout**: `block()` waits up to 120 seconds for compaction, cancels and notifies the user on timeout.
- **Reactive overflow recovery**: when the API returns a context overflow error, `handleOverflowError` starts a compaction and AWAITS it (via `block()`) before the turn retries — it never races the un-compacted context against the provider; runs once per turn.
- **Retry semantics**: retryable server errors (429/5xx) consume the 5-attempt budget with Retry-After-honoring backoff; context-overflow/truncation shrinks are local and FREE (never consume the server budget), falling back to half-split re-summarization at the minimum split.
- **Model-switch watermark**: `lowWaterMark` (post-compaction × 1.1) resets when the model alias changes, so a stale mark from a larger model cannot suppress compaction under a smaller one.
- **Stale-worker guard**: compaction workers are owner-tagged; a late-finishing stale worker cannot cancel a newer compaction, corrupt its circuit breaker, or misapply its result.

Key files: `packages/agent-core/src/agent/compaction/{micro,full,strategy}.ts`,
`packages/agent-core/src/loop/retry.ts`.

### Edit Reliability (keeping edits on Edit / Write)

Long sessions used to drift to editing files through the shell (54% of edits above 200k tokens in local sessions, 88% of them right after an Edit failure). Each piece below removes a reason for an Edit to fail or for the model to lose the text its next `old_string` must match.

- **Anchors** (`tools/builtin/file/edit.ts`): a string edit never fails on a stale anchor — `old_string` matching the current text is its own proof; a note appears only when someone other than the agent changed the file. The anchor matters only for line-range edits.
- **View history** (`tools/support/edit-snapshot-store.ts`): per file the newest 4 views (Read, Edit, Write, a command's change; 64 paths, 48 MB total), so `recallAnchor` finds the view behind an older anchor and line ranges are carried across the agent's own edits (refused only when those lines changed; the message then says it was its own edit). Such a carried range is an ordinary range edit: the LSP rollback gate applies only to remaps across someone else's change. A re-read of a view the agent wrote keeps it marked as the agent's own. `changedOnlyByOwnEdits` tells own changes from outside ones. Disk stamps (`confirm` / `stampOf`) keep the outside-change check to one stat per file.
- **Applied with errors**: an Edit / Write whose write landed but left LSP errors succeeds with `leftErrors` (so the block shows its diff); the turn's completion check still asks for the fix.
- **Results**: Edit ends with the edited lines numbered like Read (`withSnippet`, `tools/support/file-views.ts`); unparseable arguments say what to send next (`malformedArgsAdvice`).
- **Micro-compaction** keeps the newest Read of a file edited after it (3 reads, ≤6k tokens each, `findReadsInUse`); a cleared Read names its file.
- **Injectors** (`agent/injection/file-views.ts`): `RestoredFilesInjector` puts the most recently used files back after a full compaction (5 files, 5k tokens each, 50k total, ≤15% of the window), skipping files whose Read survived; `ChangedFilesInjector` reports files changed outside the agent's edits (user, formatter, command) as numbered changed lines before the next step and adopts them as the known view.
- **Shell edits** (`tools/support/shell-file-changes.ts`): Bash stamps the 32 most recent tracked files around each foreground command; changed ones get a `file_changes` display (rendered by the TUI change view, counted in the block header; changed lines kept for the first 6 files, counts for all), become the known view, and the output notes the change. Only a command that looks like a hand-written edit (`looksLikeHandEdit`: `sed -i`, `perl -i`, a Python / Node one-off, a heredoc, `tee`, an echo/printf redirect into a file) gets the note pointing at Edit / Write and `scripted: true`; git, formatters and generators changing files are the point of running them. Files the command created or the agent never opened are not seen.
- **Measured**: `collectFriction` counts `fileEdits.viaTools` / `viaShell` (only `scripted` shell changes); the weekly self-review's `<file-edits>` block shows the shell share and its trend.

### Context Projection & Edits

Raw history and "what the model sees" are two different things: every LLM-bound read path funnels through `ContextMemory.applyMessageEdits`, so a persisted edit never rewrites the raw record.

- **Message identity**: `ContextMessage.id` (`m<n>`) is assigned on first insert (`appendMessage` / `pushHistory` / compaction summary) and restored verbatim; legacy wires synthesize ids deterministically (history order, then the deferred queue). Ids are the address space of edits — never reuse or renumber them.
- **Edit record**: `context.edit_message { targetId, replacement|null }` (`null` = removed from the projection, an array = replaced content). Live writes validate strictly (target must exist and be editable); replay tolerates dangling targets (no-op). Later edits override earlier ones; the token gauge adjusts by the delta against the message's *current* projection.
- **Projection order**: micro-compaction window → `applyMessageEdits` → `project()`; applied in `messagesForLLM`, the `messages` getter, `tokenCountWithPending` and the compaction summarizer input. UI/export/trace/resume keep reading raw history.
- **Compaction**: the cut is projection-aware (`computeCompactCount` skips removed messages for both tokens and counts; `tokensBefore/tokensAfter` measured on the projected tail); `CompactionResult.firstKeptMessageId` re-anchors `applyCompaction` by identity (old records fall back to `compactedCount`).
- **Snapshot folding**: `context.edit_message` is a folded context type — `toJSONSnapshot` carries `messageEdits`, so file-level reclamation cannot lose edits.

- **Producer status**: the edit mechanics are groundwork — nothing writes
  `context.edit_message` automatically yet (replay and internal callers only);
  future context policies/rules attach here.

Key files: `packages/agent-core/src/agent/context/index.ts`,
`packages/agent-core/src/agent/records/{persistence,types}.ts`.

### Background Host

The host continues work that should not stop with the process running it, and lets a terminal take sessions back. Docs: `docs/host.md`.

- **Session locks** (`agent-core/src/utils/process-lock.ts`, `utils/session-lock.ts`): `ScreamCore` holds `session:<id>` for every session it has open; a second open (any process) fails with `session.in_use`, and `deleteSession` refuses a session another process holds. A holder answers an authorized `handover` request only when `setSessionHandoverHandler` says yes (the host does; a terminal never does).
- **Running-work register** (`agent-core/src/session/running-work.ts`): `<home>/host/running/<sessionId>.json`, written by `TurnFlow.turnWorker` when a main-agent turn starts and removed when it ends (kind `goal` / `bot` / `chat`). A record whose session lock nobody holds is work that stopped; `Session.handOff()` (`CoreAPI.handOffSession`) keeps a record through the close and marks it `handoff`.
- **Work resumer** (`apps/scream-code/src/host/work-resumer.ts`): the host sweeps the register every 30 s (and on a `sweep` request), opens stopped goal / bot / handed-off sessions, prompts once with `host.continue_prompt`, and closes them when the run ends. Plain conversations are never continued (their record only drives the TUI's "last turn was cut off" notice). Chat-channel sessions are continued through `LineSessionDriver.continueInterrupted`. On shutdown the host hands its in-flight work off first, so an OS shutdown (SIGTERM) does not wipe the records.
- **Resident service** (`host/service.ts`, `/service`, `scream service`): LaunchAgent / systemd user unit / logon task running `<home>/bin/scream-host.{sh,cmd}`, which pins node, the entry file, the home, PATH and the non-secret network/locale variables (`launcherEnv`: CA, proxy without credentials, `LANG`; never a key), passes its arguments on (`host "$@"`) and carries `scream-launcher-format N`. `refreshServiceLauncher()` (every TUI start, and `restartService`) **repairs, never re-points** (`planLauncherRefresh`): it rewrites only a missing/broken launcher (with the current install, never a `.ts` source entry) or an older format (around the runtime it already has). **Exit codes are a contract with the supervisor**: 0 = stay stopped, non-zero = restart in 10 s — never exit non-zero to retry; the one deliberate non-zero exit is `HOST_RESTART_EXIT_CODE` (75), answering `restart-if-idle` to come back on a new build (marked clean, so the crash guard ignores it). **Stale build** (`host/stale-build.ts`, from the TUI's jobs poll, at most every 5 min): when the running host's build is *older* (`hostBuildIsOlder`, semver; an unstamped host counts as older) than the TUI's, the TUI is not a source run, and a service host's launcher runs this TUI's entry (`serviceRunsEntry`), it sends `restart-if-idle`; it waits for a host with another pid (a service can be back before a poll sees the lock free), else starts one with `startBackground()`. The host's request handler reads only variables declared before it is registered (requests arrive during boot). A service-launched host behind a terminal's host waits for the lock (`waitForTheLock`, 5 s polls) and gives up on a stop request (`stop-requested.json`, written by `stopHost`); 3 unclean exits in 10 min (`host-starts.json`) → a `health` activity + notification and exit 0. **Environment check** (`host/check.ts`, `scream host check`): a no-extensions session (`createSession({ extensions: false })`: no MCP, no plugin session hooks) + one `generateText`, then deleted; run through the launcher with a service-like env by install, `/service` and `ensureServiceChecked()` on TUI start, it records `host/check.json` stamped with the launcher fingerprint. **`startBackground()` is the one way to start the host from a terminal**: through the supervisor (`kickstart` / `systemctl start` / `schtasks /Run`) when `serviceCanStartBackground()` (installed + a passing check for the current launcher), else `startHostDetached()` — trusting the service only after a check, because it lacks the terminal's environment. `KeepAwake` (`host/keep-awake.ts`) holds a sleep inhibitor while any session has a turn in flight, on mains power only. The `/service` panel adds the lid caveat (`service.keep_awake_note`) **only where a lid exists**: `machineHasBattery()` (macOS `pmset -g batt`, Linux sysfs) answers `true`/`false`, and `undefined` when there is no probe on the platform, in which case the line stays hidden. Copy rule: product text describes a condition, never a customer's hardware — no brand or model names (`MacBook`, `ThinkPad`, …) in any locale, because the product ships to everyone's machine, not just the one it was written on.
- **TUI**: exiting (`/exit` works mid-turn) with an active goal or a running turn asks to hand it over (`ScreamTUI.decideExitHandoff`); SIGTERM and SIGHUP (window closed, SSH dropped; also the Windows console closing) hand any work in progress — a goal or an unfinished turn — over without asking (`ScreamTUI.onHangup`, starting the host within 4 s). Opening a session the host holds offers take over / just watch (a `peek` snapshot) / back (`SessionManager.openSession`, `ScreamTUI.confirmTakeover`). With jobs on, the TUI starts the host itself (`tui/utils/jobs-status.ts`, at most every 5 min), so jobs run without `/service` until a restart.
- **Jobs** (`agent-core/src/jobs/store.ts`, `host/job-runner.ts`, `/jobs`, `JobCreate`/`JobList`/`JobDelete`): `<home>/host/jobs.json` under the `jobs-store` lock; a change refuses to run when the file cannot be read. Each run is a fresh `job-run-…` session (hidden from `/sessions` and `-C`, newest 30 kept), with the last run's notes; acting runs work in a git worktree (`host/worktree.ts`, branch `scream/<job>/<time>`). Missed runs: coalesced within 24 h, else skipped and noted. A run failing with a transient error (`isTransientFailure`: timeout, connection, rate limit, stream, 5xx — read from `turn.ended`'s `error`, which `runPromptToEnd` returns as `failure`) is kept as a `retrying` run and rerun 15 min later (`JobStore.recordRetry`, at most 2 per due time, no failure streak); UIs show it as `↻`, not ✗. While the host runs, a repeating `CronCreate` from a terminal session becomes a job (`CronCreateTool.redirectToJob`). Every host-driven run goes through `host/run-to-end.ts` (8 h deadline).
- **Inbox** (`agent-core/src/session/inbox.ts`, `host/inbox-processor.ts`): bot-mode refusals, questions and memories an unattended run wants to keep land in `<home>/host/inbox/`; decisions come from `/jobs`, the chat (`/approve`, or a plain 同意/拒绝/以后都同意) and are delivered by the host (one-shot grant for the exact `actionKey`; "always" by `alwaysActionKey`, which counts `scream/*` branches as one). Writes from a stale copy go through `patchInboxItem` (compare-and-set).
- **Activity & notices** (`host/activity.ts`, `host/desktop-notify.ts`): job runs, finished continued work and new inbox items are logged to `<home>/host/activity.jsonl`; the TUI shows "while you were away" at start, the footer shows `◆ N waiting` / `◆ jobs not running`, the session-status sidebar has one row for the next job run. System notifications (notify-send / Windows toast / `terminal-notifier` on macOS when installed) unless `desktopNotifications` is off. Never osascript: its banners belong to Script Editor and a click opens it. On a Mac without terminal-notifier the background shows none; there, over SSH, and on a Linux without a desktop or notify-send (`hostShowsDesktopNotifications`), an open TUI raises a terminal notification (OSC 9 or bell, `notifyTerminalOnce`) when the waiting count rises. With a chat channel, results of terminal-made jobs and finished handed-over work also go to the last chat.
- **Fallback model** (`loop/retry.ts` `ChatFallback`, set in `/model` with Tab — the row is tagged `备用` — and stored as `fallback` in `tui.toml` `[modelTiers]`, reaching the engine through the live model-tier bindings; `Agent.resolveFallbackLlm()` builds it on its own provider, thinking off when the model cannot think): a request switches to it **once** after `FALLBACK_AFTER_TRANSIENT_FAILURES` (3) transient failures in a row, on an auth error or a 404 model (`needsAnotherModel`), on a quota no other key covers, when the retry budget is spent, and on the single-attempt path too; never for a cancelled request, an overflow, or a fallback equal to the model in use. The switch emits `step.retrying` with `fallbackModel` (the TUI posts the `status.fallback_switched` footer notice), restarts the attempt budget, and the turn-shared `FallbackModelState` keeps **the rest of the turn** on it; the next turn starts on the session model. `afterStep` receives the answering `llm`, so usage is billed to the fallback alias.
- **Outage wait** (`loop/retry.ts` `outageWaitMs`, set by `TurnFlow` from `TURN_DEFAULTS.outageWaitMs` = 30 min for `runningWorkKind() !== 'chat'`: an active goal or bot mode): once the attempt budget is spent on an error `isTransientFailure` accepts (not quota-exhausted, not stream-format), the request is retried at 30 s → doubling → 5 min until 30 min after its first failure, inside the same turn — so the TUI stays in its retry state (`turn.step.retrying` with `outageUntil` → `reconnectUntil`, "连不上模型" labels), Esc cancels, and a host's `runPromptToEnd` keeps waiting. Interactive turns are unchanged. A goal turn that still fails pauses the goal as before.
- **Session reminders** (`host/reminders.ts`, `tui/utils/terminal-reminders.ts`): one `Reminder` shape (`done` / `waiting` / `failed` / `health`; title, workDir, elapsed, what, how to answer) and one `formatReminder` for every chat message about a session — never the conversation, never starts or progress (`host.msg.continued_*` are gone). The host sends through `ReminderOutbox` (10 s gathering per chat, dedup by key, `onUndelivered` → a `health` activity entry + notification at most every 6 h; `sendToChat` returns the `ProactiveDelivery`). The chat's `reminders` setting (`off` / `background` / `away`, default `away`; read through `ReminderSettings`, 30 s cache) gates them: resumer results, terminal-made jobs' results (`fallbackChat`) and inbox pushes to the owner chat; a chat session's own items and a chat-made job's results always go. A terminal's session reminders: `state.reminders.note()` at turn end (failed; completed once idle after 5 s) and at approval/question; sent only after `terminalState.unfocusedAt` is ≥ 3 min old and nothing changed (`stillHolds`), via the `remind` control request (`remindHost`). Inbox notices name their session (`titleFor`, a job run's job title). The TUI raises terminal notifications for failed/health activity entries when the host cannot show system notifications (`announceNewTrouble`). The brief and the self-review are no longer offered by `/service`; a report job with nothing to report (`nothingToReport` / `briefHasNothingToReport`) is recorded without a session or a message.
- **Self-evolution** (`host/self-review.ts`, `agent-core/src/evolution/`): the weekly self-review job gets tool-friction numbers only (`collectFriction`, no conversation content) and works in `<home>/skills`; skills and memories are versioned in `<home>/evolution` (git) with per-change rollback (`/skills` → Change history, `/memory history`).

### Service Manifest & Extension Contracts

- **Manifest**: plugin packages carry `scream.plugin.json` (incl. `entryPoint`; the other accepted locations are listed in `parseManifest`), parsed/validated by `packages/agent-core/src/plugin/manifest.ts`
- **Registration model**: manifest hooks register in bulk via `session/hooks/engine.ts:registerAll`, shared with the `/extension` runtime

### Output-Truncation Recovery

After a long output is truncated, it auto-"continues" — resuming generation from the last truncated text block (keeping its format prefix) instead of making the model re-imagine the whole text.

- **Location**: `packages/agent-core/src/loop/` (finishReason=truncated branch) — records the truncation point; the next-round prompt injects "continue from [kept fragment]" to avoid repeating the first half
- **Relation**: distinct from compaction-overflow truncation (`TruncatedError` → shrink retry): the former is model-output truncation, the latter is input-over-limit

### Invalid Tool-Call Repeat Breaker

Interrupts the loop when the same tool call fails repeatedly (the same `toolCallId` throws the same error N consecutive times), preventing the model from retrying forever on a broken tool.

- **Location**: `packages/agent-core/src/loop/` (tool-execution failure aggregation) — counts per `toolCallId`; past the threshold it converts to an error event and skips the tool, protecting turn progress
- **Fallback**: the model may still re-issue the tool call in later rounds (no global circuit breaker — only stuck loops are cut)

### Approval Rejection Guidance

After an approval is rejected, the model receives explicit guidance: which action was rejected, why it may have been rejected (permission/cost/risk), and alternative directions — so the model is not confused by the rejection and does not resubmit blindly.

- **Location**: permission-layer rejection paths (`packages/agent-core/src/` permission/approval related) — injects the guidance text into the next step on rejection

### Anti-Drift Prompt Guidance

The system prompt carries an "anti-drift" discipline section (context management / verification / anti-drift) that keeps the LLM from diverging from the original request in long sessions — paired with the Verification Protocol's convergence gate below as a second line of defense. The CONTRACT also carries a cost-discipline clause: be economical by default — among paths that reach the same verified result, take the cheaper one — never at the cost of the deliverable.

### Memory System

The agent has a memory system provided by the `@scream-code/memory` package. Positioned as "task experience records" — structured logs of what was tried, what worked, and what failed. Each record also carries 3-5 semantic `tags` and a `projectDir`. Legacy entries without a `projectDir` or `tags` remain visible and usable.

- **Storage**: SQLite database at `<screamHomeDir>/memory/memos.sqlite` (legacy JSONL at `<screamHomeDir>/memory/entries.jsonl` is migrated and kept as `.bak`). Schema includes `project_dir`, `tags`, `note`, `distilled`, `origin`, `distilled_from` and `distilled_at`.
- **Fields**: `userNeed` (the user's goal), `approach` (what was done), `outcome` (the result), `whatFailed` (dead ends), `whatWorked` (key successful actions), `projectDir` (project directory), `tags` (semantic tags), `note` (optional AI-readable supplement), `distilled` (the latest one-sentence conclusion written by /dream; empty until the memo is distilled), `origin` (`'session'` = extracted experience, `'dream'` = /dream rule, `'user'` = conclusion rewritten by the user via `/memory` or `MemoryEdit`), `distilledAt` (epoch ms when the conclusion was generated or last rewritten), `distilledFrom` (snapshot of the memos folded into the conclusion: `{id, title, at}[]`, title clipped to 80 chars, max 100 items, carried across generations).
- **Extraction triggers**:
  - Compaction: `extractAndStoreMemos()` in `packages/agent-core/src/agent/compaction/full.ts` — scans compaction summary for `memory-memo` blocks.
  - Session exit: `extractMemoriesOnExit()` in `packages/agent-core/src/agent/index.ts` — samples the last 50 messages × 300 chars (recalled `<memories>` blocks left out) and calls the LLM. `Session.close()` runs it unless the host passes `extractMemories: false`, which the TUI, the line daemon and report-only jobs do; an acting job's run puts the memories in the "waiting for you" inbox instead of the store.
  - Idle timer: disabled (`LifecycleController.onTurnCompleted` is a no-op).
  - Manual write: `MemoryWrite` tool in `packages/agent-core/src/tools/builtin/memory/memory-write.ts` — the model can save a structured memo immediately when the user explicitly asks, e.g. "save this to memory", "save to memo", or "summarize and save". These entries are tagged with `extractionSource: 'manual'`.
- **Scoring** (`MemoryLookup`): keyword Jaccard similarity (45%) + recency decay 90 days (25%) + usage boost from `recallCount` (15%, +0.1 per recall, capped at 0.3) + project affinity (10%) + tag overlap with the current project's tag cloud (5%), blended 60/40 with vector similarity when the model is loaded. The keyword set covers `userNeed`, `approach`, `whatFailed`, `whatWorked`, `distilled` and `note`. Vectors come from the local `bge-small-zh-v1.5` model (ONNX/WASM, `packages/memory/src/embeddings.ts`).
- **Recall bookkeeping**: `recall_count` / `last_recalled_at` (`MemoryMemo.recallCount` / `lastRecalledAt`) count every memo brought back, automatically or by a lookup (`store.markRecalled`). They are not content: `update()` never writes them, and the change history (`evolution/history.ts`) leaves them out, so a recall is never recorded as a memory change. The weekly self-review reads them through `collectMemoryUse` (`<memory-use>`: added, recalled this week, never recalled for 30 days).

#### Recall (the read side)

Design rule: **remember, don't nag** — a memory is brought back only when it clearly bears on the request, and it is a hint, never a fact.

- **Automatic**: `MemoryRecallInjector` (`packages/agent-core/src/agent/injection/memory-recall.ts`) runs once per new user-authored prompt (a steer counts), main agent only, and appends a `<memories>` reminder after the prompt (the cached prefix is untouched) and emits `memory.recalled` (`{ count, memoIds }`), which the TUI turns into one dim line under the prompt (`memory.recalled_one` / `_many`); `/memory` shows each memo's recall count. `recallMemos` (`packages/memory/src/recall.ts`) decides: vectors only (keyword scores do not separate related from unrelated requests), similarity ≥ 0.68 and ≥ 0.08 above the median of all memos for the query, near-copies dropped (≥ 0.92 to a memo already kept — not one per session: one long session's memos are mostly different tasks), at most 3, memos of the asking session / already shown / compaction fallbacks / in-progress snapshots without a rule left out, another project's memos only at ≥ 0.72. The thresholds were calibrated on real prompts (see the module comment); on 1,241 real prompts recall fired for 6.5% of them, ~1.6 memos each, a block of ~750 characters (at most ~1,600).
- **The model is never downloaded for it**: `Agent.ensureMemoryEngine()` loads the cached model only when this project has memos with vectors (a loaded model costs ~440 MB of memory), waiting at most 2 s for a first load. Without the model nothing is recalled automatically.
- **Explicit**: `MemoryLookup` (always declared to the main agent) — when the user points at earlier work or an error looks familiar. Input: `query`, optional `limit` (default 5, max 20), `min_score` (default 0.2), `scope` (`'global'` default, `'project'`).
- **Saving**: `MemoryWrite` (always declared) when the user asks to remember something; standing instructions belong in `/like`. `MemoryEdit`, `MemoryConsolidatePlan` and `MemoryConsolidateApply` stay in the `memory` portal group.
- **No feedback loop**: compaction is told not to re-record `<memories>` blocks, exit extraction leaves them out of its sample, and `MemoryWrite` strips them.
- **Overview**: `MemoryOverviewInjector` (`memory-overview.ts`) adds, with the first user prompt of a conversation, how many memos exist (and how many count for this project) plus the top 8 tags, telling the model to call `MemoryLookup` first when a request touches them — broad questions never pass the recall gate. Once per conversation (found in history again after a resume).
- **Project matching** is by path (`isSameProjectDir`): same folder, one inside the other, or a memo made in the home folder / with no folder counts for the project. `ensureMemoryEngine` loads the model when any memo has a vector.
- **Manual injection**: users can still browse and inject existing memos via the `/memory` TUI picker (`apps/scream-code/src/tui/managers/dialog-manager.ts`).

#### Editing Memories

The `MemoryEdit` tool lets the model correct or delete a single memo by id. Use it when the user says a memory is wrong, outdated, or should be removed. For updates, only the provided fields are changed; omitted fields are preserved. `tags` can be updated to add or remove labels; `note` and `distilled` (最新归纳) can also be corrected. Users can rewrite the 最新归纳 in place too: the `/memory` detail view (`e` → edit → Enter) saves through `store.update` and flips `origin` to `'user'` with a fresh `distilledAt`; clearing the text drops back to `origin='session'`.

Key files: `packages/agent-core/src/tools/builtin/memory/memory-lookup.ts`,
`packages/agent-core/src/tools/builtin/memory/memory-write.ts`,
`packages/agent-core/src/tools/builtin/memory/memory-edit.ts`,
`packages/memory/src/scoring.ts`,
`packages/memory/src/store.ts`.

#### Knowledge Library

A local reference library — distinct from memory. Where memory is "sticky notes
on the fridge" (personal task experience), knowledge is "a bookshelf of
reference docs" (structured material the user ingests). The agent should reach
for `MemoryLookup` when recalling *how it handled something before*, and
`KnowledgeLookup` when the user asks *what a concept means* or explicitly asks
to search the knowledge base.

- **Storage**: SQLite database at `<screamHomeDir>/knowledge/knowledge.db`.
  Schema: `knowledge_sources` (one per ingested file) → `knowledge_documents` →
  `knowledge_chunks` (with embedding) → `knowledge_events` (LLM-fused event per
  chunk, with title + content embeddings) → `knowledge_entities` (with embedding)
  → `knowledge_event_entities` (bipartite edges with relation embeddings). Vectors
  are stored as raw Float32 BLOBs — legacy JSON text is migrated once at
  `user_version` 2 while `blobToVector` keeps accepting both formats forever
  (a half-migrated library stays correct) — and ranked via JS cosine similarity
  (same pattern as memory). FTS5 indexes chunks/events/entities for keyword
  fallback, scored by bm25 (`score = -bm25`, larger is better).
- **Ingest** (`/knowledge` → ingest): `.md/.markdown/.txt` are read as UTF-8;
  `.pdf/.docx/.xlsx` are lazily converted to Markdown by the bundled `markit`
  engine (`packages/knowledge/src/markit` — imported on the first binary ingest,
  never at startup). Text then goes through heading_strict chunking →
  embed chunks → LLM extract 1 fused event + N entities per chunk → embed event
  title/content + entity names + relation text → store. Text files are
  fingerprinted by `sha256(text)`, binary documents by `sha256(bytes)`, so an
  unchanged file is skipped before any conversion or LLM call. All writes run in
  a single SQLite transaction; a mid-ingest failure rolls back every partial row.
- **Search** (`KnowledgeLookup` tool and `/knowledge` → search): multi-hop
  retrieval in two gears. Fast (default for the tool unless `deep=true`, and
  for the TUI search): vectorize query → local entity-vector recall → seed
  events (entity-linked + title-vector matched) → BFS expand 1 hop via
  event-entity edges → coarse rank by content embedding → return deduped
  chunks with scores and provenance — **zero LLM calls** (`skipLlm`). Deep
  (TUI `deep search` menu item, or `KnowledgeLookup({deep:true})`): adds LLM
  query-entity extraction before seeding and an LLM rerank after coarse
  ranking — more precise, pays two network round-trips. Both gears fall back
  to direct chunk vector search when no seed events match, and to FTS5
  (bm25-scored) when embeddings are unavailable.
- **Tool**: `KnowledgeLookup` in `packages/agent-core/src/tools/builtin/knowledge/knowledge-lookup.ts`
  — registered only on the main agent. Searches via `multiSearchWithTrace`
  (fast path by default, `deep=true` for the LLM gears), warms the embedding
  model from the local cache only when it is already on disk (never a surprise
  mid-query download), and prepends an actionable hint when the vector model
  is unavailable. Returns markdown-formatted ranked chunks plus the trace.
- **TUI command**: `/knowledge` (`apps/scream-code/src/tui/commands/knowledge.ts`)
  — interactive menu: download model / ingest / list / search / deep search /
  delete / re-embed / stats / web graph. Store access goes through
  `sharedKnowledgeStore(getDataDir())` — the same process-wide handle and
  embedding engine the agent uses (see below); the search spinner label shows
  elapsed milliseconds.
- **Agent integration**: `Agent.knowledgeStore` comes from
  `sharedKnowledgeStore(screamHomeDir)` (`packages/knowledge/src/shared-store.ts`)
  — one process-wide store + embedding engine per homeDir, shared with the TUI
  command; `knowledgeStoreReady` awaits that shared build during session
  create/resume and logs init failures instead of throwing. Embedding status
  shown in the TUI menu is derived from live facts (download in flight /
  `engine.available` / last manual failure), not a mirrored flag. LLM access
  for extraction/rerank/entity-recall goes through `Agent.generateText(systemPrompt, userPrompt)`
  — a method that calls the configured LLM with a custom system prompt and
  single user message, bypassing conversation history and tools; only the deep
  search gear calls it, the fast path never does.

Key files: `packages/knowledge/src/store.ts`, `packages/knowledge/src/shared-store.ts`,
`packages/knowledge/src/ingest.ts`, `packages/knowledge/src/search.ts`,
`packages/knowledge/src/extractor.ts`, `packages/knowledge/src/chunking.ts`,
`packages/agent-core/src/tools/builtin/knowledge/knowledge-lookup.ts`,
`apps/scream-code/src/tui/commands/knowledge.ts` (plus `knowledge-store.ts`
and `knowledge-web.ts` / `knowledge-web-template.ts`).

#### Session Memory

`SessionMemory` tracks every tool execution in the current session (tool name,
argument summary, success/failure). After compaction, a summary is injected as a
`<system-reminder>` so the model retains awareness of recent actions even after
detailed conversation history is stripped.

Key file: `packages/agent-core/src/agent/session-memory.ts`.

#### Dream Consolidation (`/dream`)

Memory is one store with one entity: **memos** in `memos.sqlite` (`/memory` browses
them). `/dream` exists to make memories **more reusable, not fewer**: it merges
what is genuinely duplicated, distils existing memories into a one-sentence rule,
and induces new rules from repeated themes. **It never removes a memory for being
old** — "the task is finished" is a memo's normal outcome, not a reason to drop it.
The one destructive move is an explicitly listed merge, and it is undoable.

Three moves, three different shapes — do not conflate them:

| Move | Input | Output | Sources |
|---|---|---|---|
| merge | 2–5 near-identical memos | one fuller memo | replaced (recorded in `memory_merges`, undoable) |
| distil | one memo | the same memo + `distilled` | untouched (origin preserved) |
| induce | 3–6 related memos | a NEW rule memo (`origin='dream'`) | untouched |

1. **Plan** — `MemoryConsolidatePlan` runs `buildConsolidationPlan`. Duplicates
   are found with **cosine similarity over the stored vectors** (the measure
   recall uses), threshold `MERGE_SIMILARITY = 0.86`; each group ships a `merged`
   draft with `distilled: ''`. `nearMisses` (0.80–0.86) give the model judgement
   material, `distillCandidates` list memories that should gain a rule,
   `inductionClusters` group memos by shared tag. Every list is capped, and the
   summaries are clipped, so the plan stays ~13 KB on a 113-memo library — it used
   to serialize to 254 KB (~85k tokens), which no model can echo back through a
   tool call. Planning is read-only.
2. **Incremental** — each pass stamps `dreamed_at` on every memo it considered
   (`store.markDreamed`), so a second `/dream` right after the first finds nothing.
   That emptiness is the correctness signal, and it is what keeps the work set
   bounded as the library grows.
3. **Apply** — `MemoryConsolidateApply` takes **ids plus the new text**, never the
   whole plan: `merges[]` (`memoIds` 2–5 + `merged`), `distillations[]`
   (`memoId` + `distilled`), `inductions[]` (`sourceMemoIds` 3–6 + `rule`). A merge
   snapshots its sources into `memory_merges` and `store.revertMerge(mergeId)`
   restores them. Induction is additive by construction.
4. **Rule quality** — `checkRuleSentence` rejects an empty/oversized rule, a bare
   fragment, bookkeeping prose ("合并 N 条…") and anything without a trigger or an
   action (`当…/遇到…/先…/避免…`, `when/if/before/prefer/avoid`). A rejected entry
   lands in `skipped` with a reason and the rest of the pass still applies.
5. **Protection** — a memo that already carries a rule is never overwritten
   without `allowSupersede`. Merges never mix in a ruled memo.

**Recall depends on this.** `buildEmbeddingText` (`packages/memory/src/embeddings.ts`)
leads with `distilled`, then `userNeed`, `approach`, `whatWorked`, and
`whatFailed` (unless `'none'`); `recall.ts` skips an in-progress memo that has no
rule, so distilling is what makes such a memory reachable at all. Order is
priority — the embedding model truncates, and a rule placed last would be cut off.
`EMBEDDING_TEXT_VERSION` bumps whenever that text shape changes;
`backfillMissingEmbeddings` re-embeds rows stamped with an older version, so an
existing library picks the change up without a manual rebuild.

Includes automatic reminders: when >= 24 hours and >= 5 sessions have passed since
the last dream, a suggestion is injected on the first step of the turn.

`/dream` operates globally across all projects' memories. Legacy entries
without a `projectDir` are still considered so existing data is not lost.

- **Tracker**: `packages/memory/src/dream.ts` — `DreamTracker`, persisted to
  `<screamHomeDir>/dream-lock.json` through a temp-file + rename swap (a failed
  write keeps the previous state and is retried on the next session).
  `Agent` resolves the home with `resolveScreamHome(screamHomeDir)`
  (`packages/agent-core/src/config/path.ts`) before constructing it, so
  `SCREAM_CODE_HOME` moves the file and an omitted home directory still lands
  under `~/.scream-code` instead of the process working directory.
- **Store**: `packages/memory/src/store.ts` — `MemoryMemoStore`, persisted to
  `<screamHomeDir>/memory/memos.sqlite` (legacy `entries.jsonl` files are
  imported once and left in place).
- **Consolidator**: `packages/memory/src/consolidator.ts` —
  `buildConsolidationPlan` / `applyConsolidation`.
- **Tools**: `packages/agent-core/src/tools/builtin/memory/memory-consolidate.ts` —
  `MemoryConsolidatePlan` / `MemoryConsolidateApply`.
- **Skill**: `packages/agent-core/src/skill/builtin/dream.ts` + `dream.md`.

Key files: `packages/memory/src/{dream,consolidator}.ts`,
`packages/agent-core/src/tools/builtin/memory/memory-consolidate.ts`,
`packages/agent-core/src/skill/builtin/dream.md`.

### LSP Integration (read-only except rename)

The agent can query language servers for code intelligence via the `LSP` tool. This is useful before refactors, renames, or when diagnosing type errors. Every operation is read-only except `rename` with `apply: true`, which writes to disk.

- **Operations**:
  - `references` — find all usages of a symbol.
  - `definition` — jump to where a symbol is defined.
  - `diagnostics` — get type errors and warnings for a file.
  - `rename` — rename a symbol across all references; writes files only with `apply: true`.
- **Input**: `path` (required), `operation` (required), plus `line`/`character` for references/definition. `line` is 1-based; `character` is 0-based.
- **Behavior**: the tool opens the file in the language server, executes the request, and returns a formatted markdown list. It modifies files only for `rename` with `apply: true`; read-only capability mode refuses that write and keeps the preview form available.
- **Supported languages**: TypeScript/JavaScript (`typescript-language-server`), Python (`pyright-langserver`), Rust (`rust-analyzer`), Go (`gopls`). Unsupported file types return a friendly error.
- **Registration**: `ToolManager.initializeBuiltinTools()` constructs an `LspRegistry` and registers `LspTool` for the main agent.

Key files: `packages/agent-core/src/tools/builtin/lsp-tool.ts`,
`packages/agent-core/src/lsp/client.ts`,
`packages/agent-core/src/lsp/registry.ts`.

### Tool Priority and BashTool Interception

The agent MUST prefer specialized built-in tools over shell equivalents. `BashTool` recoverably blocks commands that duplicate built-in functionality, returning a `Blocked: <message>\n\nOriginal command: <command>` error so the caller can retry with the suggested tool. Interception only fires when the suggested tool is enabled (via `availableTools`), so a disabled tool never produces a "use Read instead" dead end. Only the leading token is matched — `ls; cat foo` or `ls | grep foo` pass through, letting prompt guidance handle compound commands. Interception covers `cat`/`head`/`tail`/`less`/`more`, `grep`/`rg`/`ag`/`ack`, `sed -i`/`perl -i`/`awk -i inplace`, and `echo ... > file`. Use `Read`, `Grep`/`LSP`, `Edit`, and `Write` instead. Bash is reserved for builds/tests, package managers, git, dev servers, and executing compiled programs.

Key files: `packages/agent-core/src/tools/builtin/shell/bash.ts`, `packages/agent-core/src/agent/tool/index.ts`, `packages/agent-core/src/profile/default/system.md`.

### Subagent Standardization

The `Agent` tool accepts optional `target`, `change`, and `acceptance` fields. When provided, they are composed into the required Target / Change / Acceptance structure and appended to the subagent prompt. This helps the parent agent include acceptance criteria without forgetting them. They can also be written directly into the `prompt` field.

Key files: `packages/agent-core/src/tools/builtin/collaboration/agent.ts`, `packages/agent-core/src/tools/builtin/collaboration/agent.md`.

The bundled `writer` profile is the document-lifecycle specialist, not a Markdown-only report generator. It handles research, drafting, rewriting, editing, proofreading, translation, summarization, template completion, and production or revision of requested document artifacts. When a file is requested it should create or edit the actual artifact, preserve supplied templates and unrelated formatting, and verify the finished output before handing exact paths back to the parent agent.

Key files: `packages/agent-core/src/profile/default/writer.yaml`, `packages/agent-core/src/profile/default/agent.yaml`, `packages/agent-core/src/profile/default/system.md`.

The bundled `worker` profile is the office/document automation specialist, distinct from code work (coder) and content writing (writer). It performs format conversion (docx/pdf/md/html/images/media), batch file processing, file organization, and document transformation. Its operating rules: never overwrite originals (output goes to an `output/` directory or a `_converted` suffix), parse the task scope before bulk work and list missing information instead of guessing, sample one file before batches larger than 3, deliver a plain-language reviewable checklist (what/command/products/how to verify/failures), and clean up partial products on failure so the task can be retried safely.

Key files: `packages/agent-core/src/profile/default/worker.yaml`, `packages/agent-core/src/profile/default/agent.yaml`, `packages/agent-core/src/profile/default/system.md`.

The bundled `oracle` profile is the large-scope reviewer of code that already exists — the system-scale counterpart of the diff-scoped `reviewer`. It answers four questions: is the architecture reasonable, is there tech debt (how are the hard parts handled), will long-term changes stay hard to maintain, is there useless or redundant code. A symptom or ugly area the caller points at is a scoped pass over the same four questions, not a fifth category. Each issue goes through `ReportArchFinding` with a mandatory concrete `fix` and one of seven replacement tags (`dead` / `dup` / `wrong-layer` / `over-build` / `under-build` / `debt` / `portable`); findings aggregate to the parent through the `[arch_findings]` block, which carries `problem` and `fix` alongside the title and location. It lists findings and does not apply them unless the caller explicitly asks. `ReportArchFinding` is deliberately separate from `ReportFinding`: review findings are anchored to a patch, while codebase findings are often module- or repo-level and cannot honour required line ranges without forcing the model to invent them.

Key files: `packages/agent-core/src/profile/default/oracle.yaml`, `packages/agent-core/src/tools/builtin/collaboration/report-arch-finding.ts`, `packages/agent-core/src/tools/builtin/collaboration/report-arch-finding.md`, `packages/agent-core/src/profile/roster.ts`.

The bundled `designer` profile owns the visual layer: how a product looks and feels across web/app UI and terminal UI (TUI). It is a producer, not an advisor — it derives a visual direction, writes code-grade design specs (tokens, component states, motion parameters) and applies them to styles, themes, and presentational code. One job, three entry points: Direction (new surface or redesign), Spec & Apply (write the specs into the codebase), Audit (report only unless asked to fix). Its method: pick the utility vs brand-experience track first, derive the register from evidence across five dials (Energy / Finish / Density / Weight / Playfulness), translate vague words (premium, elegant, 高级感…) into observable values instead of accepting them as justification, keep specs code-grade, reject the generated look (gradient heroes, glassmorphism, placeholder art) with a "would someone believe AI made this" meta-check, and match hero ambition to what the product earns. The TUI section carries the terminal vocabulary: width budgets, CJK double-width handling, SGR colour discipline, block hierarchy, density, and state legibility. Boundaries: it never touches behaviour/logic (coder), never runs gates (verify), never reviews diffs for correctness (reviewer) or architecture (oracle); it may spawn `explore` to map unfamiliar UI code.

Key files: `packages/agent-core/src/profile/default/designer.yaml`, `packages/agent-core/src/profile/default/agent.yaml`, `packages/agent-core/src/profile/roster.ts`.

**Per-agent prompt gating.** Subagent prompts are the main prompt minus the sections the child cannot act on: `resolve.ts` computes two template booleans — `CAN_SPAWN` (root profile, or a non-empty `spawns`) and `IS_MAIN` — and `system.md` gates the lead-only sections (delegation preamble + condition→delegate table, the `ReadGroup` line, WolfPack, the send-half of Subagent Collaboration, the verify/reviewer spawn instructions, Fusion Plan, Memory Memos and Knowledge Library incl. search priority) on `IS_MAIN`, while the spawn-capable sections (Available Subagents, When to Parallelize, the `Agent` usage paragraph, child requests) follow `CAN_SPAWN`. The spawning subagents (plan/reviewer/oracle/designer) also carry `SendSubagentMessage`. The main agent renders identically; a non-spawning child drops ≈11k characters per request. `test/profile/prompt-tool-consistency.test.ts` guards the related drift: every profile tool name must exist in the tool registry, every prompt may only name tools its agent can call (the reviewed allowances are documented in that test), and every tool named by a runtime injection source must be enabled for the main agent.

### Script Execution Mode (RunScript) & Nested Tool Calls

The main agent ships with `RunScript` **enabled by default**: one JavaScript program per call, executed in a QuickJS sandbox (`@earendil-works/pi-codemode`) whose only capability is calling the other tools. The nested calls never enter the transcript — only the script's own output does, which is what makes batch work (30 files, 20 pages, filter-then-report) one round trip instead of thirty.

- **Activation**: registered for all agents, listed only in the main agent's `profile/default/agent.yaml` tools; `/script` toggles per session (state replays via `tools.set_active_tools`; `RunScript` is an execute tool → approval like Bash).
- **Description**: `decorateScriptOffering` (`agent/tool/index.ts`) rebuilds it per step against the offered set — 12,000-char budget, full declarations or names + one-liners (measured ≈950 tokens/request at the default tool count). It copies the class instance via `Object.create(prototype)`; spreading the instance would drop `resolveExecution`.
- **Nested pipeline**: `executeNestedToolCall` + `ExecutableToolContext.runNestedToolCall` with a `nested: true` step — same validation/approval/finalize, **no** events, block ordinals or dedup ledger (a nested call in the ledger deadlocks the parent when the model issued the same call in the same step). Re-entrancy guard filters the caller out of the tool list; ids are `<callerId>/<n>`.
- **Results**: nested results resolve to the tool's text and failures reject (scripts can try/catch — mirrored from the reference runner). Output over budget keeps half the budget per side and spills the full text to a temp file; `nestedCalls` rides the parent's `tool.result` event (record caps degrade the record, never the call).
- **Store**: `store()`/`load()` land in the tool store key `scriptStore`, committed only when the script succeeds.
- **Packaging**: `neverBundle`d in `apps/scream-code/tsdown.config.ts` (worker + wasm resolve from the package dir, like mupdf) and declared as a dependency in both `packages/agent-core` and `apps/scream-code` (pnpm strict resolution).
- **Tests**: `test/tools/script.test.ts` (isolation, approval incl. denial, dedup regression, record degradation, store persistence, toggle + resume), `test/tools/script-sandbox.test.ts` (package smoke).

### AGENTS.md Prompt Budget

`prepareSystemPromptContext()` (`packages/agent-core/src/profile/context.ts`) merges every discovered `AGENTS.md` into `SCREAM_AGENTS_MD`, and the whole merge is capped at `AGENTS_MD_MAX_BYTES` (32 KiB) — everything else would be paid on every request (the repo guide at 148 KB is ~37k tokens by itself).

- **Precedence vs budget**: files render shallow → deep; the budget is allocated deep → shallow, so a deeper file overrides its ancestors in the prompt.
- **Per-file floor**: `AGENTS_MD_MIN_BYTES` (2 KiB) is reserved for every file before deeper files take the remainder. Without it one oversized project guide zeroed every user-level file, and the user's `<scream home>/AGENTS.md` conventions disappeared from the prompt with no trace.
- **Never silent**: a cut file ends with `[... N bytes truncated; read <path> for the rest]`, so the model knows to open it; a file that cannot fit at all gets an omission marker. Silent truncation left the model believing it had read the whole guide, TOC included.
- **Cost**: `truncateUtf8` is one encode plus a UTF-8 boundary walk, never a per-character re-measure — it runs on every agent start and every subagent spawn.
- **Tests**: `test/profile/context.test.ts` (floor, marker, budget ceiling, multi-byte boundary, quadratic regression).

### Self Assets Map & InspectOwnAssets

The base system prompt carries a **Self Assets** section that tells the main agent where its own persistent configuration and data live, and what it must never touch. The accompanying `InspectOwnAssets` tool lets the agent actually inspect those assets — read-only, no write path.

- **Self Assets injection**: `buildSelfMap()` (`packages/agent-core/src/profile/self-map.ts`) renders the map (config.toml / tui.toml / user-prefs.md / mcp.json / AGENTS.md / skills / plugins / memory / knowledge, plus core-code and runtime-artifact boundaries). It is injected as the `SCREAM_SELF_ASSETS` template variable in `buildTemplateVars` (`profile/resolve.ts`) and rendered in the `# Self Assets` section of `profile/default/system.md`. Every path, the user-level AGENTS.md and skills included, resolves against the scream home (`resolveScreamHome()`, so `SCREAM_CODE_HOME` moves all of it); only the generic `~/.agents/` convention stays in the OS home. `buildSelfMap` must stay pure and synchronous (no async path lookups — `resolveSkillInstallPaths` is async and cannot be used there).
- **InspectOwnAssets tool**: `packages/agent-core/src/tools/builtin/state/inspect-own-assets.ts` (+ `.md` description). Registered in `ToolManager.initializeBuiltinTools()` **main-agent only** (`this.agent.type === 'main'`), listed in `profile/default/agent.yaml` under the main agent's `tools`, and added to the auto-approve whitelist in `agent/permission/policies/default-tool-approve.ts` (read-only, like Read/Grep/Glob). Subagent profiles define their own tool lists, so the tool is not exposed to subagents. It supports `scope` = `all | skills | mcp | config | memory | knowledge`; reports existence/size/frontmatter status (dir skills: `---` + `name:` within the first 25 lines, bounded 32 KiB read; flat skills: always ok, name from filename; skips dot-entries, node_modules and the 14 documentation filenames), mcp.json parse status + server count (1 MiB oversize guard), plugin-managed skills under `<screamHome>/plugins/managed/<id>/SKILL.md`, and git-root-anchored project skills via `resolveSkillInstallPaths`. Strictly read-only; declares `ToolAccesses.readTree`/`readFile` conservatively.
- **Tests**: `test/tools/inspect-own-assets.test.ts` (unit, temp dir tree) and `test/tools/inspect-own-assets.e2e.test.ts` (real agent: registration, `useProfile(DEFAULT_AGENT_PROFILES['agent'])` wiring into model-visible `loopTools`, execution).

Key files: `packages/agent-core/src/profile/self-map.ts`, `packages/agent-core/src/profile/resolve.ts`, `packages/agent-core/src/profile/default/system.md`, `packages/agent-core/src/tools/builtin/state/inspect-own-assets.ts`, `packages/agent-core/src/agent/tool/index.ts`, `packages/agent-core/src/profile/default/agent.yaml`.

### Goal / Todo State

`TodoList` items support an optional `phase` field. Items sharing the same phase are rendered together, while preserving input order within each phase. The phase is preserved across state round-trips.

The canonical public DTO is `TodoItem` in `packages/agent-core/src/todo.ts`. Successful Todo writes and clears persist the complete list and emit a `todo.updated` full snapshot; query mode is read-only and emits nothing. `AgentAPI.getTodos()` exposes a defensive snapshot through Session RPC and the node SDK. Record replay restores the tool store without surfacing live events. The TUI consumes `todo.updated` for live updates and uses restored core state for initial hydration rather than parsing TodoList tool calls or results.

Every Goal mutation that changes its visible state—including lifecycle, objective, budget, token/turn accounting, and notes—emits `goal.updated` with the complete current snapshot. Goal restore remains silent and retains the existing resume/terminal normalization semantics.

Key files: `packages/agent-core/src/todo.ts`, `packages/agent-core/src/agent/goal/index.ts`, `packages/agent-core/src/tools/builtin/state/todo-list.ts`, `packages/agent-core/src/tools/builtin/state/todo-list.md`, `apps/scream-code/src/tui/controllers/session-event-handler.ts`, `apps/scream-code/src/utils/goal-refiner.ts`.

### Verification Protocol and Convergence Gate

The turn loop requires exactly one verification pass per code change. `WorkingSet` tracks files touched by `Write`/`Edit` and read by `Read`. `suggestVerificationCommands()` maps the project kind to appropriate build/test/lint commands.

For simple or single-file fixes, the model should run the obvious verification command directly
(e.g. `npx -p typescript tsc --noEmit --strict file.ts`, `python3 -m py_compile file.py`). For
complex projects or when the correct command is unclear, the model may spawn the `verify`
subagent instead.

Once a verification command passes, the model must deliver rather than run additional build/test/lint commands to "double-check" the same change.

`WorkingSet` also records recent successful verification commands with their full output and turn ID. When a Bash verification command is requested again within 60 seconds and no unverified file has been touched since the prior run, `TurnFlow.prepareToolExecution()` returns the cached result without re-executing the shell. The model should not request the same verification command repeatedly, and should not substitute a different command to satisfy the same verification urge.

`TurnFlow` continues a turn after the model stops only for one of three tagged categories. Every `return { continue: true }` in `shouldContinueAfterStop` carries an `// allow: <category>` tag on the line above it, and `packages/agent-core/test/agent/turn-stop-gate.test.ts` reads the source to enforce the tag and the allowed set:

- `correction` — a required tool failed, a verification command failed, the step produced no content, or the response was truncated by the output limit.
- `external-input` — a buffered steer is waiting, or the Stop hook blocked the stop.
- `quality-floor` — the turn produced meaningful work (file changes or a passed verification) but the final response is too brief or only acknowledges completion.

Internal state maintenance — TodoList bookkeeping, goal progress, summary polish — is deliberately **not** a category. The stop gate runs only after the final answer has already streamed to the user, so such a continuation shows up as a whole extra block after the answer: user-visible noise that pushes the answer up and burns tokens. Those reminders are injected before the answer in `beforeStep` instead (the step-1 goal reminder and the pre-answer reconcile nudge); see 「续轮输出纪律」 in `packages/agent-core/docs/turn-pipeline.md`.

The gate fires up to three times per turn for the hard checks; the brief-final-response check is allowed one remedial step. Empty or failed verification triggers a retry rather than allowing the model to claim completion.

Key files: `packages/agent-core/src/agent/turn/index.ts`, `packages/agent-core/src/agent/working-set.ts`, `packages/agent-core/src/profile/default/system.md`.

### Cron / Scheduled Tasks

Session-scoped scheduled tasks: the agent can schedule a prompt to be re-injected into the current session, once or on a cron cadence. `CronCreate` / `CronList` / `CronDelete` are in the default profile — there is no opt-in flag.

- **Registry**: `packages/agent-core/src/tools/cron/` — cron expression parser (`cron-expr.ts`), the create rules shared by every caller (`schedule.ts`), scheduler (`scheduler.ts`), persistence (`persist.ts`, `session-store.ts`), and tool definitions (`cron-create.ts`, `cron-list.ts`, `cron-delete.ts`).
- **Manager**: `packages/agent-core/src/agent/cron/manager.ts` — polls for due jobs, fires them via the agent turn loop, persists results. `Agent.cron` is `null` for sub agents, which is why the RPC methods are agent-scoped.
- **Jitter**: `packages/agent-core/src/tools/cron/jitter.ts` — adds random jitter to cron schedules to avoid thundering herds.
- **Lifetime**: tasks belong to the session that created them (`<sessionDir>/agents/main/cron/<8hex>.json`) and are reloaded on resume; they do not carry over into a new session, and recurring ones expire after 7 days.
- **Killswitch**: `SCREAM_DISABLE_CRON=1` refuses new tasks.
- **The agent schedules on its own**: the main prompt's "Scheduling Follow-ups" section (`IS_MAIN` only — subagents have no scheduler) tells the model when to create tasks itself: a later check instead of `sleep`-waiting on CI / deploys / reviews, a reminder at a time the user named, a recurring job the user agreed to; with rules (report each task, prefer one-shot, delete moot ones, no stacked checks). The command index names scheduling as the one exception to "the user runs these commands", and the capability table points at `/cron` only for managing tasks by hand. The cron group stays deferred (≈2.6k tokens per request if declared); its portal entry carries a `useWhen` hint and the prompt says how to enable it.
- **Bot mode schedules too**: `bot` is unattended by design and the user owns its risk, so `CronCreate` / `CronList` / `CronDelete` are on the bot allowlist (one-off and recurring, from any turn), and so is `DiscoverTools` — without it no allowlisted tool that lives in a deferred group (cron, `MemoryLookup`, `KnowledgeLookup`, `CreateGoal`) was reachable in bot mode. `AskUserQuestion` is denied in bot mode with a decide-yourself message (safest reasonable option, note the assumption, skip and report only what truly needs the user): nobody is there to answer, and the terminal UI's question dialog would hold the run indefinitely. The bot enter reminder says the same and tells the agent to schedule its own follow-ups instead of stopping where work only has to wait.
- **The model's clock**: cron fields are local time, and the system prompt's `{{ SCREAM_NOW }}` is rendered local with offset and zone (`profile/resolve.ts`, `utils/local-time.ts`) — but it is stamped when the session opens and never advances. So one-off reminders go through `CronCreate`'s `in` (`"2h"`) / `at` (`"14:30"`, `"tomorrow 09:00"`, `"2026-11-20 09:00"`), resolved by `tools/cron/when.ts` against the live local clock into a pinned `M H DoM Mon *` cron; each result is checked against `computeNextCronRun` and refused when it is not the intended instant (the repeated hour at the end of daylight saving). `in` is re-resolved and `at` re-checked at execute time, and `scheduleCronTask` re-runs the one-shot rollover guard, so a slow manual approval cannot store a reminder for next year. `CronCreate` / `CronList` results and refusals end with `now:` / `timeZone:`, `nextFireAt` is local, and fire envelopes carry `firedAt`. `in` / `at` tasks are stored with `exact: true`, which exempts them from the one-shot `:00`/`:30` pull-forward jitter (`oneShotJitteredNextCronRunMs`) — a stated 15:00 fires at 15:00. A blank `cron` / `in` / `at` counts as not given (some models send `""` for every optional field).
- **Hosts that exit with the run**: `scheduledTasks: false` (SDK `createSession` / `resumeSession`, core `CreateSessionPayload` / `ResumeSessionPayload`, `Session` → main `Agent` → `CronManager({ firing: false })`) refuses new tasks with `CRON_UNAVAILABLE_MESSAGE` and never starts the scheduler, so a resumed session's tasks are not spent inside a one-off run. `scream -p` sets it on all three of its session opens (`PROMPT_SCHEDULED_TASKS`); `uiMode` cannot carry this because the IM daemon is also `print` and its sessions do schedule. The switch is per open, not stored: send it again on every resume. `startScheduledTasks` (AgentAPI → SDK `Session.startScheduledTasks()`, `CronManager.enableFiring`) turns a held session on: the core does not replay events and an overdue task fires on the first tick after the reload, so a host that must see every fire opens held, subscribes, then starts. Both hosts do: the TUI resumes (`--session`, `--continue`, `/sessions`) and forks (`/fork`, `ForkSessionPayload.scheduledTasks`) held and calls `SessionManager.startScheduledTasks` once the subscription is live and the history replay is on screen (`switchToSession`, `finishStartup`); new sessions are never held.
- **IM daemon restart**: chat sessions open on their next message, so `LineSessionDriver.resumeScheduledSessions(prefixes)` (called by `line/daemon.ts` after the platforms are up and the proactive sender is wired) opens every chat session of a running platform (all sessions, by id prefix — the message path also finds a chat's session by id in any work directory) whose main agent has a task file, with `repair: false` — a failed background open is logged and skipped, never repaired (the message path's repair deletes the session directory). Every chat session (boot or message) is opened with `scheduledTasks: false` and started in `createSessionFor` only after the forwarder subscribed and the channel prompt was applied (in a `finally`, so a failed prompt cannot hold the tasks for good). A cached session whose channel prompt never landed retries it on its next use (`withChannelPrompt`); a session that has it takes the synchronous fast path. Results still find their chat: feishu persists session → chat id (`FeishuPlatform.loadChats`, `line/feishu/chats.json`, loaded before the WS connects) and weixin recovers the peer by hashing the peers in its persisted token cache (`WeixinPlatform.targetFor`).
- **User surface**: `/cron` — see "Scheduled Tasks (`/cron`)" above. It shares `schedule.ts` with the tool path, so the two can never disagree about what is schedulable.

Key files: `packages/agent-core/src/tools/cron/`, `packages/agent-core/src/agent/cron/`.

### WelcomeComponent Intro

- **Component**: `src/tui/components/chrome/welcome.ts`. Layout: mascot, the SCREAM wordmark (≥55 columns), the info line, and a second line — `上次会话：{title}（{time}） · 记忆 N 条 · 待处理 N 件` — centred and dim like the info line (the waiting part in the warning colour), left out only when all three are missing. Every row is exactly the panel width (pi-tui aborts on a wider one).
- **Intro** (`introFrame(ms)`, 2.4 s, 40 ms frames): wake (looking down the middle, brightening, then straight on) → three shouts (the original faces — centre, left, right — with a ray burst, a one-column wordmark shake and a hue step each) while the wordmark is swept in left to right → settle (colour home to primary, the info line typed from its final left edge). The second line appears after the info line is typed; its row stays blank until then. Then the mascot glances left and right every 6 s, at most 10 times. The mascot only uses its original faces.
- **Lifecycle**: `stopBreathing()` ends the intro and the glances for good; the first keystroke fires `onFirstInput` → `stopWelcomeBreathing()`. `firstInputFired` is never reset across session switches, so `renderWelcome()` (session switch, `/new`) starts the new component already stopped once the person has typed. Motion off (`motionEnabled()`): the resting frame, no timers.
- **Data**: `appState.recentSessions` (this folder's sessions at start, without empty shells, job runs and markup titles; the newest that is not the current one is the "last session", `lastSessionToResume`) and `appState.memoryCount` (read in the background at start) and `jobsWaiting`.
- **Ctrl+R** resumes that last session (`EditorKeyboardController`, `SessionManager.resumeSession`) only at the very start of the run — before the first input (`hasFirstInputFired`; deleting the text or `/new` does not reopen it) and with nothing in the transcript (`utils/resume-last.ts` `sessionToResume`); mid-chat the key does nothing and the editor ignores it; the welcome shows `Ctrl+R 继续` through the same predicate (`resumeAvailable`, passed by `TranscriptController.renderWelcome`), so the hint never offers a key that does nothing. Elsewhere the key goes to the editor; nothing else in Scream or pi-tui binds it.

---

## General Coding Requirements

- For optional object properties, pass `undefined` directly — do not use conditional spread.
- Optional object properties do not need to additionally allow `undefined` in the type.
- Internal methods with only a single parameter should not be turned into options objects just for stylistic uniformity.
- Except for a package's own `index.ts`, other `index.ts` files should prefer `export * from './module'`.
