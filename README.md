<div align="center">

# 🐱 Catnip

**Every project deserves another life.**

Catnip is a local-first CLI that helps you rediscover projects, find unfinished work, and remember where you left off.

[![npm version](https://img.shields.io/npm/v/@minli13/catnip?color=846AA7)](https://www.npmjs.com/package/@minli13/catnip)
[![Node.js 22.12.0 or newer](https://img.shields.io/badge/Node.js-%3E%3D22.12.0-5C7F48)](https://nodejs.org/)
[![MIT license](https://img.shields.io/badge/license-MIT-897342)](LICENSE)

</div>

![Catnip finds three projects, locates a TODO in checkout.js, and suggests validating discount codes before payment.](https://raw.githubusercontent.com/minli13/catnip/main/demos/assets/discovery.gif)

## Install

With Node.js 22.12.0 or newer, install Catnip globally and check the available commands.

```bash
npm install --global @minli13/catnip
catnip --help
```

Catnip v1.5.1 passed CI on Windows, macOS and Ubuntu with Node.js 22.12.0 and 24.x. See the [release history](https://github.com/minli13/catnip/releases) for fixes and upgrade notes.

## Find your way back

Start with a folder that contains several projects. Replace the paths below with your own.

```bash
catnip stray ./projects --days 31
catnip hunt ./projects/coffee-shop
catnip rescue ./projects/coffee-shop
```

The first command lists projects inactive for at least 31 days. Use `--days 0` to include recent projects, as in the demo. Then `hunt` points you to unfinished tasks by file and line, and `rescue` suggests where to start.

If you omit the folder, `stray` uses a valid saved directory or asks you to choose one in an interactive terminal. It never silently scans the current directory.

Run `catnip` without arguments to use the welcome menu. Choose a discovered project to hunt for tasks or open a rescue report. You can switch between the two without retyping the path, or correct an unavailable path and try again.

| Command | What it does |
| --- | --- |
| `stray` | Find projects by time since last activity |
| `hunt` | Find TODOs, FIXMEs, and unchecked Markdown tasks |
| `filters` | Manage saved task paths for an adopted project |
| `tasks` | Hide, restore, complete or reopen tasks and review saved lists in an adopted project |
| `rescue` | Summarize a project and suggest a next step |
| `history` | Review or clear an adopted project's recorded visits |
| `adopt` | Add a project to your local library |
| `den` | List and filter your projects |
| `scratch` | Add, list, edit or remove notes and next actions |
| `pounce` | Open a project in your configured editor |
| `stats` | See activity and task counts across your library |
| `config` | Manage settings and editor preferences |
| `ui` | Open the interactive dashboard |

### See what changed since your last visit

Run Rescue on an adopted project from the command line, welcome menu or dashboard. The first complete task scan sets a baseline. Later visits show changes since the previous recorded scan.

```bash
catnip rescue ./projects/coffee-shop
catnip history coffee-shop
catnip history coffee-shop --clear
```

Use the project's ID or unique name for `history`. You can review the ten most recent visits even if the project folder is unavailable. Clearing asks for confirmation and keeps your notes, saved task states and project files. In scripts, use `--clear --yes` to confirm.

A missing marker appears as “no longer detected.” Only explicit completion counts as completed. Duplicate task IDs appear as uncertain. Temporary filters, incomplete task scans and JSON or Markdown exports leave the baseline alone. Changing saved paths starts a new baseline on the next eligible visit.

Catnip keeps timestamps, counts and private fingerprints in `~/.catnip/history.json`. Task descriptions and source contents stay out of history.

### Search task descriptions

Use one phrase to find matching tasks or get a next step from Rescue.

```bash
catnip hunt . --search "cart totals"
catnip rescue . --include "src/**" --search "discount"
```

Search ignores case and treats punctuation literally. It checks task descriptions within the current filters. Omit `--search` to remove the query.

### Find tasks assigned to someone

```bash
catnip hunt . --assignee mandy
catnip rescue . --assignee "@mandy" --search "discount"
```

Catnip recognizes `TODO(mandy)`, `TODO(@mandy)`, `FIXME @mandy`, `TODO: @mandy` and unchecked Markdown tasks like `- [ ] @mandy Check discounts`. Matching ignores case and requires the whole handle. Later mentions such as `TODO: ask @mandy` don't count. Everything runs locally.

### Focus on specific files

Use temporary path filters with `hunt` or `rescue`. Quote patterns so your shell passes them to Catnip.

```bash
catnip hunt . --include "src/cart/**" --include "tests/cart/**"
catnip rescue . --exclude "docs/archive/**"
```

Exclusions win when patterns overlap. Temporary paths replace saved paths for one scan. Use `--all-tasks` without path flags to bypass saved paths. Hidden tasks stay hidden and other filters still apply. Neither option changes library statistics.

**Scan settings.** Catnip stores `scanDepth`, `maxFileSize` and `ignorePatterns` for compatibility. Changing these values has no effect on task scans. Use the path filters above for one run or [save default paths](#save-default-task-paths) for an adopted project. See [scan limits](docs/reference/CLI_SPEC.md#reserved-scan-settings) for details.

## Your projects, in one place

Add a project to your library, then open the dashboard.

```bash
catnip adopt ./projects/coffee-shop
catnip ui
```

Use **↑** and **↓** to browse projects. Press **Enter** for details, then **h** for tasks or **r** for a rescue report. **Esc** goes back and **q** quits.

The overview shows the last recorded visit and its comparison. Press **r** from the overview to record a new eligible visit. Browsing projects and pressing **R** to refresh leave history unchanged. Press **Esc** while Rescue is loading to cancel the visit. If a visit cannot be saved, Rescue explains why and still shows your next step.

![The dashboard switches from weather-app to coffee-shop, opens its task list, and shows a rescue report with the latest note.](https://raw.githubusercontent.com/minli13/catnip/main/demos/assets/dashboard.gif)

### Save default task paths

Use an adopted project's ID or unique name. For example, exclude archived docs from future task results, check the rule, then remove it when you need those docs again.

```bash
catnip filters add coffee-shop --exclude "docs/archive/**"
catnip filters list coffee-shop
catnip filters remove coffee-shop --exclude "docs/archive/**"
```

Saved paths apply to Hunt, Rescue, the dashboard and refreshed statistics. Run `catnip stats --refresh` after changing rules to update cached totals. Only the CLI manages saved paths.

### Hide and restore a task

Copy the full ID from Hunt and replace `TASK_ID` below. Use the adopted project's ID or unique name for `tasks`.

```bash
catnip hunt ./projects/coffee-shop --show-ids
catnip tasks hide coffee-shop TASK_ID
catnip hunt ./projects/coffee-shop --show-hidden
catnip tasks hidden coffee-shop
catnip tasks restore coffee-shop TASK_ID
catnip stats --refresh
```

Hiding leaves the task unfinished and the source untouched. Hunt, Rescue, dashboard and refreshed totals omit hidden tasks even with `--all-tasks`. The preview shows matching hidden tasks separately. The hidden list includes stale rules so you can restore them even after a file disappears.

Moving lines preserves a unique match. If the file is renamed, the marker, description or assignee changes, or a duplicate appears, Catnip warns and leaves the affected tasks visible. Whitespace differences in descriptions are ignored.

In dashboard Tasks, select with **↑** or **↓** and press **d** to hide. Press **v** to switch lists and **r** in the hidden list to restore. Confirm with **Enter** or cancel with **Esc**.

### Complete and reopen a task locally

Copy the full ID from Hunt. Replace `TASK_ID` with that ID to record a completion without editing the source. The last command undoes it.

```sh
catnip hunt ./projects/coffee-shop --show-ids
catnip tasks complete coffee-shop TASK_ID
catnip hunt ./projects/coffee-shop --show-completed
catnip tasks completed coffee-shop
catnip tasks reopen coffee-shop TASK_ID
```

Restore a hidden task before completing it. The completed list shows all saved IDs and completion times, even outside saved paths. You can reopen a task by ID if its file disappears or the match becomes ambiguous. For custom markers, repeat the same `--marker` options on Hunt, complete and completed.

Hunt, Rescue, dashboard task lists and refreshed statistics exclude unique completed matches, even with `--all-tasks`. Use `--show-completed` in Hunt to preview matches under your current filters. The summary counts completions across the project, so the preview can be smaller. Run `catnip stats --refresh` after completing or reopening a task to update cached totals.

In dashboard Tasks, select with **↑** or **↓** and press **m** to mark a task complete. Press **l** (lowercase L) to review all completions for the project, then **r** to reopen the selected task. **Enter** confirms and **Esc** cancels. Press **l** or **Esc** from the list to return to your filtered tasks.

If you switch back to Catnip 1.2.0, its `den --json` output includes completion IDs, file locations, markers and timestamps. Avoid sharing that output. After returning to a version that supports completion, run `catnip stats --refresh` to rebuild counts.

### Filter dashboard tasks

Press **@** in Tasks, type one handle and press **Enter**. Press **u** to clear the assignee while keeping your paths and search.

In Tasks, press **/** to search descriptions, **Enter** to apply or **Esc** to cancel. Press **x** to clear the search and keep your path filters. Each project keeps its own query until you quit.

Open a project and press **h**, then **f**. Type a path such as `docs/archive/**` and press **Tab** to switch from include to exclude. Use **↓** to add another pattern, **↑** to revisit a row and **Backspace** to erase. Empty rows are ignored.

Press **Enter** to apply or **Esc** to cancel. The overview, Tasks and Rescue share the temporary filters for that project until you quit. In Tasks, press **a** to search all eligible paths or **c** to restore saved paths. Both keep the current search.

### Manage your library

Upgrade to [v1.5.1](https://github.com/minli13/catnip/releases/tag/v1.5.1) or later before using `catnip den edit`. Earlier versions could clear tags during unrelated edits. The fix preserves omitted fields. To restore missing tags, supply the full list in one edit, for example `catnip den edit demo --tag web --tag api`.

Press **m** in project details to archive a project or restore it to a status you choose. Archiving keeps your notes and settings. In the library, press **a** to cycle through all projects, hide archived projects, or show only archived projects. Each session starts with all projects visible.

**Remove from library** permanently removes the project's Catnip notes and saved metadata. Your project files stay on disk. The confirmation defaults to **Keep project**. Press **Esc** to go back without removing anything.

## Remember where you left off

Before you close your editor, leave a note about what works and what to try next.

```bash
catnip scratch coffee-shop --note "Cart totals work" --next "Test discounts"
catnip den
catnip scratch coffee-shop --list
```

![Catnip registers coffee-shop, saves a note, lists the library, and recalls the next action to test discounts.](https://raw.githubusercontent.com/minli13/catnip/main/demos/assets/project-manager.gif)

Use a unique project name or the ID shown by `catnip den`. If two projects share a name, use the ID.

### Edit or remove a note

Press **s** from the dashboard overview or Rescue. Select a note with **↑** or **↓**, then press **e** to edit or **d** to review removal. Use **n** for a new note. **Tab** switches fields, **Enter** saves, and **Esc** goes back. Empty the next action to clear it.

For the CLI, copy the full note ID from the first command and replace `NOTE_ID` below.

```bash
catnip scratch coffee-shop --list --show-ids
catnip scratch coffee-shop --edit NOTE_ID --note "Cart totals verified"
catnip scratch coffee-shop --edit NOTE_ID --clear-next
catnip scratch coffee-shop --remove NOTE_ID
```

Removal is permanent and defaults to **Keep note**. Editing an older note keeps it in its original position. If a note changes elsewhere while you edit, the dashboard keeps your draft in memory until you save, discard or exit.

To reopen the project, configure your editor once. Replace `code` with your editor’s command.

```bash
catnip config set editor code
catnip pounce coffee-shop
```

## Check a public GitHub repository

Available starting with Catnip v1.5.0. GitHub access is optional and requires your permission each time.

Run `catnip github owner/repository` from any directory to see up to ten recently updated open issues and ten open pull requests. Check the repository name and destination before you type `yes`. Press Enter to decline.

**What GitHub sees.** After you authorize a run, Catnip makes up to four anonymous requests. GitHub sees your IP address and the name you entered, even if you mistyped it or the repository is private. Catnip sends no credentials or local project data and keeps no result cache. Redirecting the output can save a copy.

For scripts, `catnip github owner/repository --json --yes` authorizes one run without prompting. Exit code `1` can still include verified items. Check both sections before treating an empty list as complete. See the [GitHub command reference](docs/reference/CLI_SPEC.md#public-github-repositories) for statuses, errors and exit codes.

## How Catnip handles your files

- Scans work offline. Catnip reads project files without editing them or running project scripts.
- Your library, settings, and notes live in Catnip’s local user data, outside the projects you scan.
- `pounce` opens your configured editor only when you ask.

## Project status

**Catnip is complete and in maintenance-only mode.** [v1.5.1](https://github.com/minli13/catnip/releases/tag/v1.5.1) is the stable release. Maintenance covers compatibility, security, privacy and reliability fixes. Optional AI assistance (F16) remains future work with no scheduled release.

[CLI reference](docs/reference/CLI_SPEC.md) · [Security](docs/reference/SECURITY.md) · [Contributing](https://github.com/minli13/catnip/blob/main/CONTRIBUTING.md) · [MIT license](LICENSE)
