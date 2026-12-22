# Catnip CLI reference

Run `catnip --help` for the command list or `catnip <command> --help` for options. Square brackets indicate optional arguments.

| Command | Behavior and options |
|---|---|
| `catnip` | Open the welcome menu in an interactive terminal or show help otherwise. |
| `catnip stray [directory]` | Find projects in a parent folder. Filter with `--days <days>`, sort with `--rank` or `--unrank`, or use `catnip stray --reset` to clear the saved root. |
| `catnip hunt [directory]` | Scan the given directory or current directory. Repeat `--marker <marker>` to add markers or `--filter-marker <marker>` to filter. Group with `--group-by file` or `--group-by marker`. |
| `catnip rescue [project]` | Summarize a directory (default current directory). Use `--json` or `--export markdown`. Add `--output <path>` to write Markdown to a new file. |
| `catnip adopt <path>` | Register a project with an optional `--name <name>`. |
| `catnip den` | List projects. Filter with `--status`, `--tag`, `--favorite` or `--priority`. Use `--json` for structured output. |
| `catnip den edit <id>` | Update metadata with `--name`, `--lifecycle`, `--priority`, repeated `--tag`, `--favorite` or `--unfavorite`. |
| `catnip den forget <id>` | Remove the library entry only. The prompt defaults to keeping the project. Cancelling preserves notes and metadata. Non-interactive use requires `--yes`. |
| `catnip scratch <id>` | Save `--note <text>` with optional `--next <text>`, or read notes with `--list`. |
| `catnip pounce <id>` | Open the project in your configured editor. |
| `catnip stats` | View library statistics. Use `--refresh` to update scans or `--json` for structured output. |
| `catnip config` | Show settings with optional `--json`. Use `get <key>`, `set <key> <value>` or `reset <key>` to manage individual settings. |
| `catnip ui` | Open the interactive dashboard. |

For `<id>`, use the ID from `catnip den` or a unique project name. Duplicate names require an ID.

`stray` uses the explicit directory first, then a valid saved root, then interactive selection. Without a usable root or interactive input, it reports an error. It never silently assumes the current directory. Use `--days 31` for at least 31 days of inactivity. Any age filter, including `--days 0`, excludes projects with unknown activity dates.

Global options include `--help`, `--version`, `--no-color` and `--plain`. To verify the installed npm version, run `npm list --global @minli13/catnip --depth=0`. The published 1.0.1 build reports 1.0.0 through `catnip --version`. The updated CLI reads its package version directly.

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
