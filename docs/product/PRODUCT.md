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
- Task visibility, completion, reopening and project history shipped through v1.4.0. Version 1.5.0 added read-only access to one public GitHub repository with explicit consent for each invocation.
- Version 1.5.1 fixed library metadata edits and passed acceptance with fresh and upgraded profiles. Catnip reached project completion on 2027-01-02 and entered maintenance-only mode. Maintenance covers compatibility, security, privacy and reliability fixes. Optional AI assistance (F16) remains future work without a target version.
- Non-goals include automatic code edits, commits, dependency installation, mandatory cloud accounts and background monitoring.

## Success criteria
A new user can install the package, discover a dormant project, identify a concrete next action and save a note for later without modifying project files. All core functionality works offline. Inactivity is not a measure of project quality.

See the [feature inventory](FEATURES.md) for acceptance criteria and the [testing strategy](../reference/TESTING.md) for release checks.
