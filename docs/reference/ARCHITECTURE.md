# Architecture

Catnip uses JavaScript ES modules on Node.js 22.12.0 or newer. Commander handles CLI parsing, Clack presents the welcome menu, and Ink and React render the dashboard. Follow the [design system](DESIGN_SYSTEM.md) for terminal output.

```text
bin/catnip.js       executable entry point
commands/           command actions and CLI output
lib/cli.js          command registration and options
lib/                discovery, reports, registry, settings and storage
lib/ui/             dashboard controller, screens, prompts and theme
tests/              Node test suites and fixtures
```

## Task discovery

Hunt, Rescue and refreshed statistics share `lib/todos.js`. Traversal and parsing produce the eligible records. For adopted projects, resolve hidden and completed identities across those records before applying marker and path filters, then assignee and description search. The dashboard uses Rescue reports and holds per-project overrides in memory. Only explicit actions change saved task state.

`lib/task-paths.js` matches patterns. `lib/project-filters.js` validates saved paths, checks the project snapshot under the registry lock and invalidates counts. `lib/task-visibility.js` validates rules and applies matches from `lib/task-lifecycle.js`. `lib/task-completion.js` manages completion, listing and reopening. See the [data model](DATA_MODEL.md) for compatibility and recovery.

## Testing architecture

Run `npm test` using Node's built-in test runner and strict assertions. Exercise services independently of rendering and use temporary profiles for writes. See the [testing strategy](TESTING.md).

## Data flow
CLI/TUI -> application services -> core analyzers and storage -> typed-by-schema result objects -> renderer. Core modules never print or prompt. Inject filesystem, clock and Git runner where practical. TUI and CLI share application services, not command actions or renderers: rescue computation returns a structured report, and the CLI and TUI render that report independently. A TUI action must never call a CLI action that writes report text directly to stdout.

Discovery validates paths, identifies markers, applies ignore rules, then computes activity. Git projects use latest commit timestamp for baseline activity; separately report working-tree changes and meaningful file mtime when available. Non-Git projects use newest eligible file mtime. Missing Git history or dates are explicitly unknown unless a documented fallback succeeds. Use bounded concurrency and cancellation. Expensive task scans are opt-in during discovery; rescue scans a single project. Cache only derived summaries with timestamps; refresh explicitly.

For `stray`, directory resolution is configuration-aware: use an explicit path first, then a valid saved directory, then interactive selection. Never silently default to the current working directory. When interactive input is unavailable, return a descriptive error instead of waiting or choosing another directory.

Git subprocesses use argument arrays, no shell, timeout and bounded output. Recommendations derive from observed facts; never execute scripts. Storage writes are isolated from scanned projects. See DATA_MODEL and SECURITY.
