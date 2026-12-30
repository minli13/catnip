# Catnip CLI reference

Run `catnip --help` for the command list or `catnip <command> --help` for options. Square brackets indicate optional arguments.

| Command | Behavior and options |
|---|---|
| `catnip` | Open the interactive menu or show help otherwise. Successful scans offer related actions. Escape backs out of a nested prompt. Choose Exit to finish successfully or Ctrl+C to cancel. |
| `catnip stray [directory]` | Find projects in a parent folder. Filter with `--days <days>`, sort with `--rank` or `--unrank`, or use `catnip stray --reset` to clear the saved root. |
| `catnip hunt [directory]` | Scan the given directory or current directory. Repeat `--marker <marker>` to add markers or `--filter-marker <marker>` to filter. Group with `--group-by file` or `--group-by marker`. |
| `catnip rescue [project]` | Summarize a directory (default current directory). Use `--json` or `--export markdown`. Add `--output <path>` to write Markdown to a new file. |
| `catnip adopt <path>` | Register a project with an optional `--name <name>`. |
| `catnip den` | List projects. Filter with `--status`, `--tag`, `--favorite` or `--priority`. Use `--json` for structured output. |
| `catnip den edit <id>` | Update metadata with `--name`, `--lifecycle`, `--priority`, repeated `--tag`, `--favorite` or `--unfavorite`. |
| `catnip den forget <id>` | Remove the library entry, notes and saved metadata only. The prompt shows name, path and note count and defaults to keeping the project. Cancellation or a changed entry prevents removal. Non-interactive use requires `--yes`. |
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
