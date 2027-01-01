# Catnip CLI reference

Run `catnip --help` for the command list or `catnip <command> --help` for options. Square brackets indicate optional arguments.

| Command | Behavior and options |
|---|---|
| `catnip` | Open the interactive menu or show help otherwise. Successful scans offer related actions. Escape backs out of a nested prompt. Choose Exit to finish successfully or Ctrl+C to cancel. |
| `catnip stray [directory]` | Find projects in a parent folder. Filter with `--days <days>`, sort with `--rank` or `--unrank`, or use `catnip stray --reset` to clear the saved root. |
| `catnip hunt [directory]` | Scan the given directory or current directory. Repeat `--marker <marker>` to add markers or `--filter-marker <marker>` to filter. Group with `--group-by file` or `--group-by marker`. Adopted projects support [`--show-ids` and `--show-hidden`](#individual-task-visibility) and [`--show-completed`](#local-task-completion). |
| `catnip tasks hide <project> <task-id>` | Rescan and hide a unique task by full Hunt ID. |
| `catnip tasks hidden <project>` | List all hide rules with IDs and current matches, independent of path filters. |
| `catnip tasks restore <project> <task-id>` | Remove a rule by full ID even when the source is unavailable. |
| `catnip tasks complete <project> <task-id>` | Rescan and complete a unique open task locally by full Hunt ID. Restore hidden tasks first. |
| `catnip tasks completed <project>` | List all saved completions, including stale, ambiguous and inactive matches. |
| `catnip tasks reopen <project> <task-id>` | Remove a completion by full ID without scanning. Existing path filters still apply. |
| `catnip filters list <id>` | Show the adopted project's saved task paths. |
| `catnip filters add <id>` | Save one or more `--include <glob>` or `--exclude <glob>` rules. |
| `catnip filters remove <id>` | Remove one or more exact rules using the same flags and patterns. |
| `catnip rescue [project]` | Summarize a directory (default current directory). Use `--json` or `--export markdown`. Add `--output <path>` to write Markdown to a new file. |
| `catnip history <project>` | List local visits by adopted ID or unique name. Use `--clear` to remove visits for that project and `--yes` to confirm without prompting. |
| `catnip adopt <path>` | Register a project with an optional `--name <name>`. |
| `catnip den` | List projects. Filter with `--status`, `--tag`, `--favorite` or `--priority`. Use `--json` for structured output. |
| `catnip den edit <id>` | Update metadata with `--name`, `--lifecycle`, `--priority`, repeated `--tag`, `--favorite` or `--unfavorite`. |
| `catnip den forget <id>` | Remove the library entry, notes and saved metadata only. The prompt shows name, path and note count and defaults to keeping the project. Cancellation or a changed entry prevents removal. Non-interactive use requires `--yes`. If local history cleanup fails after removal, stderr warns that cleanup is pending. |
| `catnip scratch <id>` | Save nonblank `--note <text>` with optional `--next <text>`, or read notes with `--list`. Add `--show-ids` to list full note IDs. |
| `catnip scratch <id> --edit <note-id>` | Change `--note <text>`, `--next <text>` or both. Use `--clear-next` instead of `--next` to clear the action. Omitted fields, creation time and order are preserved. |
| `catnip scratch <id> --remove <note-id>` | Permanently remove one note and its next action. The prompt defaults to Keep note. Non-interactive removal requires `--yes`, which bypasses the prompt. |
| `catnip pounce <id>` | Open the project in your configured editor. |
| `catnip stats` | View library statistics. Use `--refresh` to update scans or `--json` for structured output. |
| `catnip config` | Show settings with optional `--json`. Use `get <key>`, `set <key> <value>` or `reset <key>` to manage individual settings. |
| `catnip ui` | Open the interactive dashboard. |

For `<id>`, use the ID from `catnip den` or a unique project name. Duplicate names require an ID.

Scratch commands accept one mode at a time. Specify `--edit` or `--remove` only once, even when repeating the same ID. Copy the full note ID without brackets from `--list --show-ids` for the selected project. Blank text, repeated or missing targets, conflicting flags and stale writes fail with exit code 2. Cancellation leaves the note intact. Each edit or removal checks the note again under the registry lock against the version read by that invocation. An earlier listing does not reserve a version.

`stray` uses the explicit directory first, then a valid saved root, then interactive selection. Without a usable root or interactive input, it reports an error. It never silently assumes the current directory. Use `--days 31` for at least 31 days of inactivity. Any age filter, including `--days 0`, excludes projects with unknown activity dates.

Global options include `--help`, `--version`, `--no-color` and `--plain`. To verify the installed npm version, run `npm list --global @minli13/catnip --depth=0`. The published 1.0.1 build reports 1.0.0 through `catnip --version`. The updated CLI reads its package version directly.

## Project history

Human-readable Rescue from the CLI or welcome menu records one visit after a successful adopted-project task scan. The first visit establishes a baseline. Later comparisons report newly observed and missing tasks, completion, reopening, hiding, restoration and uncertain identities. A disappearance cannot establish completion. A saved scope change starts a new baseline. Timestamps are UTC.

Temporary paths, `--all-tasks`, assignee or search filters, incomplete task coverage and scans over 10,000 in-scope occurrences skip recording. Unrelated inspection warnings alone do not prevent recording. Unadopted projects, interrupted requests, exports and passive reports never record visits. The dashboard shares this history. Only explicit Rescue (`r` from the overview) can record a visit there. CLI history failures warn on stderr and preserve the Rescue report and its exit status.

`history` lists up to ten visits newest first, including open, hidden and completed totals within the saved scope and comparisons with the preceding retained visit. It needs no scan, source directory or network connection. Clearing defaults to keeping history. Cancellation leaves the file intact. Non-interactive clearing requires `--clear --yes`. Using `--yes` alone, invalid targets, stale confirmation and storage errors return exit code 2. Clearing removes only that project's snapshots. The next eligible Rescue starts fresh.

## Local assignees

Use `--assignee <handle>` once with `hunt` or `rescue`. For example, `catnip hunt . --assignee "@mandy" --filter-marker TODO` limits TODOs to one assignee. The leading ASCII `@` is optional. Handles match exactly without regard to case. Use letters, numbers or underscores, with optional internal dots or hyphens separating groups. Invalid or repeated values fail with exit code 2.

Catnip checks the marker's parenthesized reference first, as in `TODO(mandy)` or `TODO(@mandy)`. Without a reference, it checks for a leading handle followed by whitespace, a colon, a comma or the end of the description. Examples include `FIXME @mandy: fix totals`, `TODO: @mandy check tax` and `- [ ] @mandy check receipts`. A later mention does not assign a task. A parenthesized reference takes precedence even if the description begins with another handle. Catnip uses no network or Git identity lookup.

Marker and path filters apply first, followed by the assignee and then text search. `--all-tasks` bypasses only path rules. Rescue JSON adds `data.tasks.assignee` with the lowercase `handle` without `@` and the eligible `total` before assignee matching. The task count, items and advice reflect all active filters. Omit `--assignee` to clear it. Saved rules and statistics stay unchanged.

## Task description search

`hunt` and `rescue` accept one `--search <text>` per invocation. Quote phrases with spaces. Matching uses a case-insensitive literal substring of the parsed description. File paths, marker labels and line numbers are outside the search. Wildcards and regular expressions have no special meaning. Blank queries, control characters and repeated queries fail with exit code 2.

Search narrows the results of path and marker filtering before grouping, counting and recommending a task. For example, `catnip hunt . --filter-marker TODO --search "cart totals"` finds matching TODO descriptions. `catnip rescue . --all-tasks --search "discount"` searches across all eligible paths. Omit `--search` to clear it. Search leaves saved rules and statistics unchanged.

When searching, Rescue JSON adds `data.tasks.search` with the original `query` and the eligible task `total` before text matching. The existing `count` and `items` contain only matches.

## Individual task visibility

Use an adopted project's ID or unique name with `tasks`. Run `hunt <directory> --show-ids` for full IDs or `--show-hidden` to preview matching hidden tasks separately. Both require adoption. Repeat `--marker` on Hunt, hide and hidden for custom markers. Unscanned markers remain inactive. Invalid targets and rejected edits exit with code 2.

Catnip checks uniqueness before narrowing the view. A unique match survives line shifts and description whitespace changes. An edited identity, rename or duplicate leaves tasks visible with a warning until the match becomes unique again or the rule is removed. Restoring preserves path filters. `--all-tasks` bypasses saved paths only.

Hidden tasks are unfinished and excluded from visible totals and recommendations. Rescue JSON includes `data.tasks.hiddenCount` when there are matches across the project. After hide or restore, run `stats --refresh` to rebuild cached counts.

## Local task completion

Use an adopted project's ID or unique name. Repeat `--marker <marker>` on `complete` and `completed` for custom markers. Both ignore saved path filters. Rejected edits and invalid targets exit with code 2. Completion and reopening leave source files untouched and invalidate cached counts.

The read-only list shows full IDs, UTC completion times and locations. A unique match shows the current line and description. Other records show the saved location and status (`stale`, `ambiguous` or `inactive marker`). Reopen a record to clear it. Otherwise a returning unique match inherits the completion.

Hunt, Rescue recommendations and refreshed statistics exclude unique completed matches. Run `stats --refresh` to rebuild counts. Hunt's `--show-completed` requires adoption and shows a separate preview with full IDs. It respects path, marker, assignee and search filters and can be combined with `--show-hidden`. Neither preview changes unfinished totals.

Hunt and Rescue summaries count unique completed matches across the project before view filters. Rescue JSON includes `data.tasks.completedCount` only when positive. Completed records and their descriptions stay out of task items and recommendations. Stale and ambiguous records generate warnings and never hide live tasks.

## Temporary task filters

Both `hunt` and `rescue` accept repeatable `--include <glob>` and `--exclude <glob>` options. Quote each pattern. Paths match from the project root, case-sensitively, with either slash style. An initial `./` is optional. Within a segment, `*` matches zero or more characters and `?` matches one. A whole `**` segment matches zero or more segments. Other characters are literal. Blank patterns, absolute paths, empty or parent segments, control characters and embedded double stars fail with exit code 2.

For example, `catnip hunt . --include "src/**/*.js" --exclude "src/archive/**" --filter-marker TODO` finds TODOs in JavaScript files anywhere under `src` except its archive. Any include can match, then exclusions win. Omit the flags to clear them.

Filters affect task results and task-based advice for this invocation only. Scanning safeguards, project evidence and library statistics remain unchanged. Filtered Rescue JSON adds `data.tasks.pathFilters` with normalized `include` and `exclude` arrays and the unfiltered task `total`. The existing `count` and `items` describe visible tasks.

## Saved task filters

Use an adopted project ID or unique name. For example, run `catnip filters add coffee-shop --include "src/**" --exclude "src/archive/**"`. Rules use the same matching and normalization as temporary paths. Remove a rule by kind and normalized pattern. Invalid patterns, duplicate additions, missing removals and ambiguous names fail with exit code 2 without applying any part of the change.

Hunt and Rescue use the adopted project's defaults when scanning its root. Temporary paths replace the entire saved set for one command. Use `--all-tasks` without path flags to bypass saved paths while keeping scanning safeguards and any marker filters. Unadopted directories have no saved defaults. Filtered Rescue JSON sets `data.tasks.pathFilters.saved` to true when applying saved rules and sets `data.tasks.allTasks` to true for an explicit bypass.

Changing rules invalidates the project's cached task count. Cached statistics omit invalidated counts and report incomplete totals. Run `catnip stats --refresh` to recount using saved defaults. Temporary filters never change these counts.

## Incomplete scans

An unregistered directory needs no library entry. If the registry is unreadable or invalid, ordinary directory scans continue with a warning. Saved paths, hidden tasks and notes are unavailable even with `--all-tasks`. Rescue marks its JSON report partial and includes warnings in Markdown. Hunt options that require adoption fail until Catnip can identify the project.

On a readable project entry, malformed saved paths require correction or a temporary path override. Malformed hide rules leave tasks visible with a warning. Cached statistics omit a project's count if either rule set is invalid. Back up the registry and restore valid rules before refreshing.

Both cached and refreshed statistics report incomplete scans. Freshness describes the age of a scan. A fresh scan can still be partial. Known counts from partial scans contribute to the total, while projects without usable counts are omitted with a warning. Check `partial` and `warnings` in JSON before treating zero as a confirmed count.

## Welcome menu

Run `catnip` in a terminal and choose Find strays, Hunt tasks or Rescue a project. Select the current directory or enter a path. Find strays lists a valid saved projects folder first and asks before saving a different root. A confirmed folder is saved even when no projects are found.

Hunt and Rescue also let you choose an adopted project. The picker shows its lifecycle and the highlighted project's path. An empty or unreadable library still allows manual entry.

If you enter a file, choose Use parent directory to confirm the suggested folder. When Find strays detects a single project, you can rescue it, hunt for tasks, choose another directory, scan anyway or return to the main menu. Switching actions leaves the saved projects folder unchanged.

The welcome menu rejects paths containing symbolic links or Windows junctions. Blank paths stay in the input field. If a directory cannot be opened, choose Try again to edit the path, choose another directory, return to the main menu or exit. Escape from the input or recovery prompt returns to directory selection. Back returns to the main menu. The last successful directory selection for each action is available for editing during that session.

After Find strays, choose a discovered project to hunt or rescue, or scan another directory. Empty results omit the project choices. After Hunt or Rescue, switch to the other action on the same project without retyping its path, or choose another project. If a previously selected project becomes unavailable, the same recovery choices apply. Select Main menu or press Escape at the results prompt to start over. Exit ends the session. Direct commands keep their existing prompts.

## Output and design rules

Human-readable terminal output follows [DESIGN_SYSTEM](DESIGN_SYSTEM.md): use the shared palette and mascot states, keep body text readable in terminal default foreground, never communicate meaning by color alone, support `NO_COLOR`, `--no-color` and `--plain`, wrap or truncate to the available width, and avoid cursor control when output is redirected. JSON and other machine-readable modes contain no styling, animation or decorative output.

## Example workflow
```sh
catnip stray ./projects --days 31
catnip adopt ./projects/weather-app
catnip hunt ./projects/weather-app --marker FIXME
catnip rescue ./projects/weather-app --export markdown
catnip scratch weather-app --note "API works" --next "Add error handling"
catnip config set editor code
catnip pounce weather-app
```
