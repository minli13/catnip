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

## Find your way back

Start with a folder that contains several projects. Replace the paths below with your own.

```bash
catnip stray ./projects --days 31
catnip hunt ./projects/coffee-shop
catnip rescue ./projects/coffee-shop
```

The first command lists projects inactive for at least 31 days. Use `--days 0` to include recent projects, as in the demo. Then `hunt` points you to unfinished tasks by file and line, and `rescue` suggests where to start.

If you omit the folder, `stray` uses a valid saved directory or asks you to choose one in an interactive terminal. It never silently scans the current directory.

| Command | What it does |
| --- | --- |
| `stray` | Find projects by time since last activity |
| `hunt` | Find TODOs, FIXMEs, and unchecked Markdown tasks |
| `rescue` | Summarize a project and suggest a next step |
| `adopt` | Add a project to your local library |
| `den` | List and filter your projects |
| `scratch` | Save or read notes and next actions |
| `pounce` | Open a project in your configured editor |
| `stats` | See activity and task counts across your library |
| `config` | Manage settings and editor preferences |
| `ui` | Open the interactive dashboard |

## Your projects, in one place

Add a project to your library, then open the dashboard.

```bash
catnip adopt ./projects/coffee-shop
catnip ui
```

Use **↑** and **↓** to browse projects. Press **Enter** for details, then **h** for tasks or **r** for a rescue report. **Esc** goes back and **q** quits.

![The dashboard switches from weather-app to coffee-shop, opens its task list, and shows a rescue report with the latest note.](https://raw.githubusercontent.com/minli13/catnip/main/demos/assets/dashboard.gif)

## Remember where you left off

Before you close your editor, leave a note about what works and what to try next.

```bash
catnip scratch coffee-shop --note "Cart totals work" --next "Test discounts"
catnip den
catnip scratch coffee-shop --list
```

![Catnip registers coffee-shop, saves a note, lists the library, and recalls the next action to test discounts.](https://raw.githubusercontent.com/minli13/catnip/main/demos/assets/project-manager.gif)

Use a unique project name or the ID shown by `catnip den`. If two projects share a name, use the ID.

To reopen the project, configure your editor once. Replace `code` with your editor’s command.

```bash
catnip config set editor code
catnip pounce coffee-shop
```

## How Catnip handles your files

- Scans work offline. Catnip reads project files without editing them or running project scripts.
- Your library, settings, and notes live in Catnip’s local user data, outside the projects you scan.
- `pounce` opens your configured editor only when you ask.

[CLI reference](docs/reference/CLI_SPEC.md) · [Security](docs/reference/SECURITY.md) · [Contributing](https://github.com/minli13/catnip/blob/main/CONTRIBUTING.md) · [MIT license](LICENSE)
