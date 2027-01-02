# Feature requirements

Use the [product vision](PRODUCT.md) for scope and the [CLI reference](../reference/CLI_SPEC.md) for current commands. The completed v1.5.1 scope covers F01–F15 and F17–F21. F16 remains outside maintenance-only work.

| ID | Feature | Acceptance criteria | Status |
|---|---|---|---|
| F01 | Discovery | Validate root; recognize project markers (.git, package.json, pyproject.toml, Cargo.toml, go.mod); report activity source; sort oldest first; configurable threshold | Released at launch |
| F02 | Safe traversal | Respect exclusions, skip symlinks by default, binary and oversized files; warn and continue on inaccessible children | Released at launch |
| F03 | Task hunt | Return relative path, 1-based line, marker and text; support nested files and multiple matches; no dependency directories | Released at launch |
| F04 | Basic rescue | Combine activity, Git status and task results; provide evidence-based next steps; handle non-Git projects | Released at launch |
| F05 | Brand and prompts | ASCII banner, state mascots, accessible colors, cancellation, noninteractive fallback; implementation follows [DESIGN_SYSTEM](../reference/DESIGN_SYSTEM.md) | Released at launch |
| F06 | Enhanced hunt | Custom markers, BUG/NOTE/OPTIMIZE/XXX, unchecked Markdown tasks, filtering and grouping | Released at launch |
| F07 | Project intelligence | Detect languages/frameworks from manifests; read README and scripts as data; report tests/docs presence and recent commits | Released at launch |
| F08 | Reports | JSON output with schema version; Markdown rescue export; no implicit file overwrite | Released at launch |
| F09 | Registry | Adopt canonical paths, reject duplicates, list/filter projects, edit tags/status/favorite/priority, forget without deleting source | Released at launch |
| F10 | Scratch | Append timestamped notes and next actions; show latest in rescue; list saved notes | Released at launch |
| F11 | Resume | Open registered project in configured editor on explicit request; never execute project scripts | Released at launch |
| F12 | Stats | Count registered projects by activity and lifecycle; report task totals with scan freshness; no invented historical metrics | Released at launch |
| F13 | Settings | Validate and store preferences for the editor and display. Preserve [reserved scan settings](../reference/CLI_SPEC.md#reserved-scan-settings) without applying them to task traversal. | Released at launch |
| F14 | TUI | Keyboard navigation, search, detail/task/note panels, refresh and error states; responsive layout and terminal styling follow [DESIGN_SYSTEM](../reference/DESIGN_SYSTEM.md) | Released at launch |
| F15 | Release | Clean install, cross-platform CI, documented commands and npm package smoke test | Released at launch |
| F16 | Optional AI | Explicit opt-in, preview selected inputs, redact secrets, label generated advice; offline core unchanged | Future implementation, unscheduled |
| F17 | [Task visibility](../reference/CLI_SPEC.md#individual-task-visibility) | Include or exclude paths, search text and local assignees, persist hide rules and restore hidden tasks. Keep counts and recommendations consistent across views. Hiding a task leaves its source untouched. | Released in v1.2.0 |
| F18 | [Interactive recovery](../reference/CLI_SPEC.md#welcome-menu) | Explain missing or invalid paths with the appropriate mascot. Offer retry, back and exit without changing direct CLI behavior. | Released in v1.1.0 |
| F19 | Task completion | Explicitly complete and reopen tasks locally, preserve source files and distinguish completion from hiding across views. | Released in [v1.3.0](https://github.com/minli13/catnip/releases/tag/v1.3.0) |
| F20 | Project history | Compare bounded local snapshots and explain gaps without inferring completion from absence. | Released in v1.4.0. |
| F21 | [Read-only GitHub](../reference/CLI_SPEC.md#public-github-repositories) | Show open issues and pull requests from one explicitly selected public repository with per-run consent. Preserve offline operation. | Released in v1.5.0. |

## Library metadata fix in v1.5.1

F09 edits preserve omitted fields. Explicit tags replace the entire list. Empty edits and conflicting favorite flags leave the registry unchanged. Previously lost tags require manual restoration.

## Extensions released in v1.1.0

| ID | Scope | Acceptance criteria |
| --- | --- | --- |
| F09 | [Library management](../reference/TUI_SPEC.md#dashboard-implementation-contract) | Expose archive and removal in the dashboard. Preserve metadata on archive. Require explicit consent for removal and protect project files on every path. |
| F10 | [Scratch management](../reference/TUI_SPEC.md#scratch-note-safety) | Edit or delete a selected note in the CLI and dashboard. Preserve creation time, confirm deletion and refresh the latest note in rescue and the dashboard. |

Activity defaults: active 0–7 days; idle 8–30; sleeping 31–60; dormant 61+. Unknown dates remain unknown. Lifecycle status is independently assigned by the user. A project is not automatically marked abandoned or complete.
