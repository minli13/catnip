# Local data model

Catnip stores the registry and settings under the user's home directory in `.catnip/registry.json` and `.catnip/settings.json`. The saved projects root remains in `.catniprc.json`. Never write metadata into scanned repositories by default.

```json
{
  "schemaVersion": 1,
  "projects": [{
    "id": "uuid",
    "path": "/example/weather-app",
    "name": "weather-app",
    "lifecycle": "paused",
    "tags": ["web"],
    "favorite": false,
    "priority": "normal",
    "adoptedAt": "2026-12-16T00:00:00Z",
    "notes": [{"id":"uuid","createdAt":"2026-12-16T00:00:00Z","text":"API works","next":"Handle errors"}],
    "summary": null
  }]
}
```

Project lifecycle values are planned, in-progress, paused, completed and archived. Priorities are low, normal and high. A statistics refresh stores `scannedAt`, nullable `activityAt`, `activitySource`, `activityClass`, `taskCounts`, `warnings` and `partial`. Cached statistics reuse that activity class and calculate freshness at read time. Missing paths retain registry metadata. Adoption uses the canonical path and assigns a UUID.

The settings model includes `scanDepth`, `maxFileSize` and `ignorePatterns`. Task discovery currently uses its own traversal limits and the project root's Git ignore rules. Use saved task paths to narrow results.

Config defaults: activity boundaries 7/30/60 days, scan depth 1, max file size 1 MiB, ignore patterns, editor executable and argument array, color auto, animation auto. Color supports `auto` (follow terminal detection), `always` (force styling), and `never` (disable styling); `NO_COLOR`, `--no-color`, and `--plain` override the saved preference. Animation supports `auto` (follow terminal detection), `always` (request animation whenever interactive), and `never` (use a static progress frame); `--plain`, non-TTY output, and JSON mode disable animation. Validate before writes. Use atomic replacement and locking or conflict detection for concurrent writers; preserve corrupt data for recovery rather than resetting silently. Migrate schema explicitly; test round trips. Notes are plain text, not executable instructions. Registry and settings writes use Catnip-owned storage and never delete source projects.

The dashboard and `scratch` append notes to the current entry under the registry lock. Require one matching ID and the original path. Preserve intervening notes and metadata. Archive, restore and removal require the entire confirmed entry to remain unchanged.

Scratch notes stay in creation order. The note service resolves a full note ID within one project. For edits and confirmed note removal, it rechecks the project ID and path and compares the selected note with its original snapshot under the lock. Reject missing, ambiguous or changed targets. Other note changes and project metadata updates survive.

An edit preserves `id`, `createdAt`, omitted fields and position. A changed note gains an optional ISO timestamp `updatedAt`. Schema-v1 notes without it need no migration. An unchanged edit skips the write. Set `next` to `null` to clear it. Removing the last array entry reveals the preceding note, or leaves no latest note.

## Hidden tasks

An adopted schema-v1 project may have a `hiddenTasks` array. Each rule contains only `id`, project-relative `file`, `marker` and the positive `line` at hide time. The ID is the lowercase SHA-256 hex digest of a JSON array containing project ID, relative file, marker, trimmed description with whitespace runs collapsed to one space, and canonical assignee (fallback to reference or empty string). Line numbers are display hints. Current descriptions and lines come from unique live matches. Scans never rewrite rules.

Older entries need no migration. Removing the last rule drops the field. Registry locking and count invalidation follow saved path rules below. Den JSON omits the field. Invalid hidden rules trigger a scan warning and leave tasks visible. Restore a valid registry backup before editing visibility.

## Completed tasks

An adopted schema-v1 project may have a private `completedTasks` array. Each entry uses the hidden rule's `id`, `file`, `marker` and `line` fields plus `completedAt`, a UTC timestamp in JavaScript ISO format. IDs must be unique and disjoint from hidden IDs. No descriptions or source contents are stored. Den JSON omits the array.

Completion requires a fresh unique open match. Reopening removes the record by full ID even when its source is unavailable. Removing the last record drops the field. Both edits recheck the project, filters and both rule sets under the registry lock and invalidate the scan timestamp and count. Archiving preserves records. Forgetting removes them with the project.

Missing arrays need no migration. Invalid or conflicting completion records block lifecycle edits and exclude the project's count from statistics. Preserve the registry and restore a known-good backup before retrying.

For projects with completion records, a refresh sets the private flag `summary.completionAware` to `true`. Version 1.2.0 preserves the records but replaces the summary without this flag and counts completed matches as unfinished. Catnip omits such unmarked counts and requests `stats --refresh`. Current Den JSON omits the flag and the records. Version 1.2.0 Den JSON exposes completion metadata.

## Saved task paths

An adopted schema-v1 project may have `taskFilters` such as `{"include":[],"exclude":["docs/archive/**"]}`. Both arrays contain unique normalized project-relative patterns. Absence means no defaults. Existing registries need no rewrite. The final removal drops the optional field. Archiving retains rules, forgetting the entry removes them, and `den --json` omits this internal field.

Recheck ID, canonical path and previous rules under the registry lock before rule edits or refreshed summary writes. Rule edits invalidate `summary.taskCounts` and `summary.scannedAt` together while preserving other metadata. A stale scan cannot restore obsolete counts. Malformed rules block use and editing of those defaults. Preserve the original registry, restore a known-good copy or repair only the affected field offline after backing it up. Hunt and Rescue can temporarily bypass rules with `--all-tasks`.

Cached and refreshed statistics treat a partial flag or nonempty scan warnings as evidence of an incomplete scan. The timestamp determines freshness independently. A missing timestamp or unavailable count makes the total incomplete.

Cached statistics validate saved paths and hidden rules before counting a project. Malformed rules produce a project warning and exclude that count from the total. Preserve the scan timestamp and registry contents. Hidden rules reject absolute paths, parent traversal, blank markers and marker control characters.

JSON command results: `{schemaVersion, command, data, warnings, partial}`. Rescue keeps task references and normalized assignees in memory for dashboard use. Schema-v1 task items still serialize only `file`, `line`, `marker` and `text`. Fatal errors use stderr and nonzero exit code. No API keys in registry.
