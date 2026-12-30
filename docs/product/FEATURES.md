# Feature requirements

See the [changelog](../../CHANGELOG.local.md) for launch history. Verify individual criteria against code and tests. See the [roadmap](ROADMAP.md) for priorities and the [backlog](BACKLOG.md) for proposals.

| ID | Feature | Acceptance criteria | Status |
|---|---|---|---|
| F01 | Discovery | Validate root; recognize project markers (.git, package.json, pyproject.toml, Cargo.toml, go.mod); report activity source; sort oldest first; configurable threshold | Launch |
| F02 | Safe traversal | Respect exclusions, skip symlinks by default, binary and oversized files; warn and continue on inaccessible children | Launch |
| F03 | Task hunt | Return relative path, 1-based line, marker and text; support nested files and multiple matches; no dependency directories | Launch |
| F04 | Basic rescue | Combine activity, Git status and task results; provide evidence-based next steps; handle non-Git projects | Launch |
| F05 | Brand and prompts | ASCII banner, state mascots, accessible colors, cancellation, noninteractive fallback; implementation follows [DESIGN_SYSTEM](../reference/DESIGN_SYSTEM.md) | Launch |
| F06 | Enhanced hunt | Custom markers, BUG/NOTE/OPTIMIZE/XXX, unchecked Markdown tasks, filtering and grouping | Launch |
| F07 | Project intelligence | Detect languages/frameworks from manifests; read README and scripts as data; report tests/docs presence and recent commits | Launch |
| F08 | Reports | JSON output with schema version; Markdown rescue export; no implicit file overwrite | Launch |
| F09 | Registry | Adopt canonical paths, reject duplicates, list/filter projects, edit tags/status/favorite/priority, forget without deleting source | Launch |
| F10 | Scratch | Append timestamped notes and next actions; show latest in rescue; list saved notes | Launch |
| F11 | Resume | Open registered project in configured editor on explicit request; never execute project scripts | Launch |
| F12 | Stats | Count registered projects by activity and lifecycle; report task totals with scan freshness; no invented historical metrics | Launch |
| F13 | Settings | Validate thresholds, exclusions, editor and theme; persist local preferences | Launch |
| F14 | TUI | Keyboard navigation, search, detail/task/note panels, refresh and error states; responsive layout and terminal styling follow [DESIGN_SYSTEM](../reference/DESIGN_SYSTEM.md) | Launch |
| F15 | Release | Clean install, cross-platform CI, documented commands and npm package smoke test | Launch |
| F16 | Optional AI | Explicit opt-in, preview selected inputs, redact secrets, label generated advice; offline core unchanged | Proposed |
| F17 | [Task visibility](../features/F17-task-visibility.md) | Include or exclude paths, search text and local assignees, persist hide rules and restore hidden tasks. Keep counts and recommendations consistent across views. Plan completion and reopening separately without editing scanned projects. | Proposed |
| F18 | [Interactive recovery](../features/F18-interactive-recovery.md) | Explain missing or invalid paths with the appropriate mascot. Offer retry, back and exit without changing direct CLI behavior. | v1.1.0 candidate |

## v1.1.0 candidate extensions to launch features

| ID | Scope | Acceptance criteria |
| --- | --- | --- |
| F09 | [Library management](../features/F09-project-removal.md) | Expose archive and removal in the dashboard. Preserve metadata on archive. Require explicit consent for removal and protect project files on every path. |
| F10 | [Scratch management](../features/F10-scratch-management.md) | Edit or delete a selected note in the CLI and dashboard. Preserve creation time, confirm deletion and refresh the latest note in rescue and the dashboard. |

Activity defaults: active 0–7 days; idle 8–30; sleeping 31–60; dormant 61+. Unknown dates remain unknown. Lifecycle status is independently assigned by the user. A project is not automatically marked abandoned or complete.
