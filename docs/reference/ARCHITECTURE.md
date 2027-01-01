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

For F20.1, internal callers can request `history: true` during discovery. Rescue attaches the evidence as a non-enumerable report property. Capture task coverage before lifecycle match diagnostics and report-wide warnings. The pure functions in `lib/project-history.js` build evidence, gate visits and validate snapshots without reading a clock or writing files. Shared report generation never establishes a visit.

`lib/history.js` checks the adopted ID, stored canonical path, saved filters and task state under the registry lock before taking the history lock. It checks the expected per-project revision inside that second lock. `lib/history-store.js` validates the whole document, flushes the staged history, checks the outer registry marker and renames the history marker into place. Failed history renames never copy over the destination. After registry removal commits, cleanup takes only the history lock. A cleanup failure is reported separately from removal success.

`lib/storage.js` publishes a populated sibling `.lock` directory by rename. Its only file is named with the process ID and a fresh UUID. Synchronous writers use that file as their staging file and never recreate a missing marker. A displaced writer loses its rename source. Release and recovery target the observed marker and remove only empty directories, so a successor's marker survives. Registry, settings and history use this protocol. The separate projects-root configuration lock is unchanged.

`lib/compare-snapshots.js` is a pure, pairwise comparison service. It validates snapshots using the F20.1 contract, indexes fingerprints by state and returns only a status and, when comparable, aggregate counts. It has no clock, storage, scanning or rendering dependencies. Callers select the baseline and handle persistence separately.

For F20.4, `commands/rescue.js` captures the adopted entry and history revision through the pre-scan callback. After presenting the human-readable report it checks interruption, builds the candidate, compares it with the latest visit and appends under revision control. Only a successful append prints a recorded comparison. JSON and Markdown bypass this flow. `commands/history.js` renders retained visits without scanning and passes the revision read before confirmation to the clear operation.

For F20.5 the dashboard reads the revision before explicit Rescue and requests private evidence from the shared report service. The controller checks request freshness, project identity and report validity before synchronously appending through the history service. The original report supplies evidence even when a note edit replaces its display copy. Only display text and notices are added to project details. `lib/history-summary.js` provides comparison wording for Ink and CLI output.

## Testing architecture

Run `npm test` using Node's built-in test runner and strict assertions. Exercise services independently of rendering and use temporary profiles for writes. See the [testing strategy](TESTING.md).

## Data flow
CLI/TUI -> application services -> core analyzers and storage -> typed-by-schema result objects -> renderer. Core modules never print or prompt. Inject filesystem, clock and Git runner where practical. TUI and CLI share application services, not command actions or renderers: rescue computation returns a structured report, and the CLI and TUI render that report independently. A TUI action must never call a CLI action that writes report text directly to stdout.

Discovery validates paths, identifies markers, applies ignore rules, then computes activity. Git projects use latest commit timestamp for baseline activity; separately report working-tree changes and meaningful file mtime when available. Non-Git projects use newest eligible file mtime. Missing Git history or dates are explicitly unknown unless a documented fallback succeeds. Use bounded concurrency and cancellation. Expensive task scans are opt-in during discovery; rescue scans a single project. Cache only derived summaries with timestamps; refresh explicitly.

For `stray`, directory resolution is configuration-aware: use an explicit path first, then a valid saved directory, then interactive selection. Never silently default to the current working directory. When interactive input is unavailable, return a descriptive error instead of waiting or choosing another directory.

Git subprocesses use argument arrays, no shell, timeout and bounded output. Recommendations derive from observed facts; never execute scripts. Storage writes are isolated from scanned projects. See DATA_MODEL and SECURITY.
