# Catnip — find your way back to a project

```text
 /\_/\      C A T N I P
( o.o )     Every project deserves another life.
 > ^ <
```

Catnip is a local-first CLI for rediscovering projects you have set aside and finding a clear next step. It helps you find inactive projects, scan for unfinished tasks, review project context, and keep notes for your next session.

## Install

Catnip is not yet published to npm. To install the current version from GitHub, install Node.js with npm, then run:

```bash
node --version
git clone https://github.com/minli13/catnip.git
cd catnip
npm install --global .
```

Catnip requires Node.js `>=22.12.0`.

Check that the command is available:

```bash
catnip --help
```

## Get started

Find inactive projects under a projects folder, scan a project for TODOs and related markers, then get a recovery summary:

```bash
catnip stray ./projects --days 31
catnip hunt ./projects/weather-app
catnip rescue ./projects/weather-app
```

`stray` accepts a directory to scan. If you omit it, Catnip uses a valid saved projects directory or asks you to choose one when interactive input is available; it never silently assumes the current directory. `--days 31` filters for projects inactive for at least 31 days.

## Keep project context

Register a project to keep it in your local Catnip library. Use the ID shown in `den` for notes and editor actions:

```bash
catnip adopt ./projects/weather-app
catnip den
catnip scratch PROJECT_ID --note "The API connection works" --next "Add error handling"
catnip pounce PROJECT_ID
```

Replace `PROJECT_ID` with the project ID from `catnip den`. You can also see library statistics with `catnip stats`, manage preferences with `catnip config`, or open the interactive dashboard with `catnip ui`.

## How Catnip handles your files

Project scans are read-only and work offline. Catnip does not run project scripts or edit scanned files. Your library, settings, and notes are stored in Catnip's user data, not inside the projects you scan. `pounce` opens a project in your configured editor only when you ask it to.

For command details, see the [CLI reference](docs/reference/CLI_SPEC.md); for project-scanning safeguards, see [Security](docs/reference/SECURITY.md).
