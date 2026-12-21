# Catnip — Product vision

> Every project deserves another life.

Catnip helps developers rediscover forgotten local projects, understand where they stopped, and resume work without reconstructing context manually. It is a local-first Node.js CLI and personal project manager, with an optional terminal dashboard.

## Audience and workflow
Students, hobbyists and developers with multiple repositories. Discover with `stray`, investigate with `hunt`, understand with `rescue`, register with `adopt`, organize with `den`, leave context with `scratch`, and resume with `pounce`.

`stray` resolves its target directory from an explicit path, then a valid saved directory, then interactive selection. It never silently assumes the current working directory.

## Scope
- Foundation: reliable read-only scanning, task discovery and recovery reports.
- CLI release: polished output, interactive menu, persistent library, notes, settings and statistics.
- Interactive dashboard: optional TUI for users who prefer a terminal interface (Phase 5 complete).
- Later: optional AI and GitHub integration, subject to separate scope and privacy review.
- Non-goals: automatic code edits, commits, dependency installation, cloud accounts or background monitoring.

## Success criteria
A new user can install the package, discover a dormant project, identify a concrete next action and save a note for later without modifying project files. All core functionality works offline. Inactivity is not a measure of project quality.

See [ROADMAP](ROADMAP.md) for release gates and [FEATURES](FEATURES.md) for acceptance criteria.
