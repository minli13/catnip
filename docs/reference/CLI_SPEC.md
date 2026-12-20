# CLI contract (proposed)

Preserve existing command behavior where compatible; inspect actual flags before changing them. Brackets denote optional arguments.

| Command | Behavior / proposed options |
|---|---|
| `catnip` | Interactive welcome menu on TTY; help otherwise |
| `catnip stray [directory]` | Resolve directory as explicit path, then saved configuration, then interactive selection; no implicit cwd fallback; `--days 31`, `--all`, `--language`, `--depth`, `--json` |
| `catnip hunt [project]` | Default cwd; repeated `--marker` values add markers, `--filter-marker` filters results, and `--group-by file|marker` groups output |
| `catnip rescue [project]` | Default cwd; `--json`, `--export markdown`, `--output <path>`; existing output paths are never overwritten implicitly |
| `catnip adopt <path>` | Register project; optional `--name` |
| `catnip den` | List registry; `--status`, `--tag`, `--favorite`, `--json` |
| `catnip den edit <id>` | Edit metadata interactively or with explicit flags |
| `catnip den forget <id>` | Remove registry entry only; confirm or explicit `--yes` |
| `catnip scratch <id>` | Add note interactively; `--note`, `--next`; `--list` to read notes |
| `catnip pounce <id>` | Open configured editor |
| `catnip stats` | Registry overview; `--json`, `--refresh` |
| `catnip config` | Show settings; `get <key>`, `set <key> <value>`, `reset <key>` |
| `catnip ui` | Launch full TUI (phase 5) |
| `catnip doctor` | Optional diagnostic command |

Project arguments resolve existing paths first, then unique registry IDs/names; ambiguous names require ID. For `stray`, directory resolution follows [the Stray directory-resolution specification](../features/STRAY.md): an explicit path takes precedence, then a valid saved directory, then interactive selection. It must not implicitly fall back to the current working directory. In non-interactive mode, failure to resolve a directory is a descriptive nonzero error. `--days` filters minimum inactivity; `--all` includes active and unknown projects. Default scan depth is one child level. Do not scan nested repositories twice.

Global flags: `--help`, `--version`, `--no-color`, `--plain`, `--quiet`. On an interactive terminal, `--plain` keeps prompts available but disables styling and animation; non-TTY mode still uses static fallback output. JSON emits only structured data on stdout; warnings/progress go to stderr. Markdown export prints to stdout unless explicit output path; refuse existing destination by default. No prompts or animation in non-TTY/JSON mode. Exit codes: 0 success (including empty results), 1 fatal runtime error, 2 invalid arguments, 130 cancellation. Partial scans return warnings and a partial flag. Never silently claim completeness.

## Output and design rules

Human-readable terminal output follows [DESIGN_SYSTEM](DESIGN_SYSTEM.md): use the shared palette and mascot states, keep body text readable in terminal default foreground, never communicate meaning by color alone, support `NO_COLOR`, `--no-color` and `--plain`, wrap or truncate to the available width, and avoid cursor control when output is redirected. JSON and other machine-readable modes contain no styling, animation or decorative output.

Example target workflow:
```sh
catnip stray ~/projects --days 31
catnip adopt ./weather-app
catnip hunt ./weather-app --marker FIXME
catnip rescue ./weather-app --export markdown
catnip scratch weather-app --note "API works" --next "Add error handling"
catnip pounce weather-app
```
