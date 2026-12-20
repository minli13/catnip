# Feature requirements

All requirements below are targets, not claims of implementation. See ROADMAP for recorded baseline.

| ID | Feature | Acceptance criteria | Phase |
|---|---|---|---|
| F01 | Discovery | Validate root; recognize project markers (.git, package.json, pyproject.toml, Cargo.toml, go.mod); report activity source; sort oldest first; configurable threshold | 1 |
| F02 | Safe traversal | Respect exclusions, skip symlinks by default, binary and oversized files; warn and continue on inaccessible children | 1 |
| F03 | Task hunt | Return relative path, 1-based line, marker and text; support nested files and multiple matches; no dependency directories | 1 |
| F04 | Basic rescue | Combine activity, Git status and task results; provide evidence-based next steps; handle non-Git projects | 1 |
| F05 | Brand and prompts | ASCII banner, state mascots, accessible colors, cancellation, noninteractive fallback; implementation follows [DESIGN_SYSTEM](../reference/DESIGN_SYSTEM.md) | 2 |
| F06 | Enhanced hunt | Custom markers, BUG/NOTE/OPTIMIZE/XXX, unchecked Markdown tasks, filtering and grouping | 3 |
| F07 | Project intelligence | Detect languages/frameworks from manifests; read README and scripts as data; report tests/docs presence and recent commits | 3 |
| F08 | Reports | JSON output with schema version; Markdown rescue export; no implicit file overwrite | 3 |
| F09 | Registry | Adopt canonical paths, reject duplicates, list/filter projects, edit tags/status/favorite/priority, forget without deleting source | 4 |
| F10 | Scratch | Append timestamped notes and next actions; show latest in rescue; allow explicit deletion | 4 |
| F11 | Resume | Open registered project in configured editor on explicit request; never execute project scripts | 4 |
| F12 | Stats | Count registered projects by activity and lifecycle; report task totals with scan freshness; no invented historical metrics | 4 |
| F13 | Settings | Validate thresholds, exclusions, editor and theme; persist local preferences | 4 |
| F14 | TUI | Keyboard navigation, search, detail/task/note panels, refresh and error states; responsive layout and terminal styling follow [DESIGN_SYSTEM](../reference/DESIGN_SYSTEM.md) | 5 |
| F15 | Release | Clean install, cross-platform CI, documented commands and npm package smoke test | 6 |
| F16 | Optional AI | Explicit opt-in, preview selected inputs, redact secrets, label generated advice; offline core unchanged | 7 |
| F17 | Task completion and filtering | Explicitly complete or reopen discovered tasks, persist task/file hide rules in Catnip-owned storage, and filter hidden files/tasks from hunt, rescue and TUI views without modifying scanned projects | Future |

Activity defaults: active 0–7 days; idle 8–30; sleeping 31–60; dormant 61+. Unknown dates remain unknown. Lifecycle status is independently assigned by the user. A project is not automatically marked abandoned or complete.
