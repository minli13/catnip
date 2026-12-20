# Architecture

Use Node.js LTS (pin supported version after dependency audit), JavaScript ES modules, Commander, Chalk, @clack/prompts, Ora, Ink, and React. During Phase 1, use Node.js's built-in `node:test` runner and `node:assert/strict` assertion library. Phase 2 keeps progress behind a small adapter so interactive progress remains replaceable and static in non-interactive terminals. Phase 5 keeps TUI state and services independent from Ink rendering. All terminal visual design, tokens, mascot states, width behavior, color handling and plain-mode behavior must follow [DESIGN_SYSTEM](DESIGN_SYSTEM.md). Proposed additions: Figlet or static banner, ignore, Zod, Conf. Add dependencies only when required and verify Node compatibility.

```text
bin/catnip.js
src/
  commands/        # parse arguments, call services, format result
  core/            # scanner, git, tasks, analyzer, recommendations
  services/        # project, registry, report orchestration
  storage/         # local persistence and migrations
  config/          # defaults and validation
  ui/              # renderers, theme, mascots, prompts, TUI screens (see DESIGN_SYSTEM)
  utils/           # paths, dates, errors
 tests/            # unit, integration, fixtures
```

Adapt to existing repository; do not move working modules solely to match this tree.

## Testing architecture

Phase 1 uses Node.js's built-in test runner (`node:test`) and strict assertions (`node:assert/strict`) as the primary testing framework. Tests must run through `npm test` without requiring additional development dependencies.

Core business logic must be testable independently of CLI and TUI rendering. File-operation tests use isolated temporary directories and must not modify actual user files or persistent configuration. Tests cover successful execution, edge cases, and failure conditions.

Vitest may be introduced in a later phase for advanced mocking, coverage, or interface testing, but migration is optional and must not block Phase 1 completion.

## Data flow
CLI/TUI -> application services -> core analyzers and storage -> typed-by-schema result objects -> renderer. Core modules never print or prompt. Inject filesystem, clock and Git runner where practical. TUI and CLI share application services, not command actions or renderers: rescue computation returns a structured report, and the CLI and TUI render that report independently. A TUI action must never call a CLI action that writes report text directly to stdout.

Discovery validates paths, identifies markers, applies ignore rules, then computes activity. Git projects use latest commit timestamp for baseline activity; separately report working-tree changes and meaningful file mtime when available. Non-Git projects use newest eligible file mtime. Missing Git history or dates are explicitly unknown unless a documented fallback succeeds. Use bounded concurrency and cancellation. Expensive task scans are opt-in during discovery; rescue scans a single project. Cache only derived summaries with timestamps; refresh explicitly.

For `stray`, directory resolution is configuration-aware: use an explicit path first, then a valid saved directory, then interactive selection. Never silently default to the current working directory. When interactive input is unavailable, return a descriptive error instead of waiting or choosing another directory.

Git subprocesses use argument arrays, no shell, timeout and bounded output. Recommendations derive from observed facts; never execute scripts. Storage writes are isolated from scanned projects. See DATA_MODEL and SECURITY.
