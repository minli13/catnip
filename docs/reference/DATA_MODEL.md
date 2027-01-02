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

The [reserved scan settings](CLI_SPEC.md#reserved-scan-settings) retain their existing types and defaults for profile compatibility. `scanDepth` defaults to 1, `maxFileSize` to 1,048,576 bytes and `ignorePatterns` to an empty array. Task discovery uses separate traversal limits and ignore rules. Changing the stored values does not change task counts or history scope.

Other defaults include activity boundaries of 7/30/60 days, an unconfigured editor with an empty argument array, color auto, animation auto. Color supports `auto` (follow terminal detection), `always` (force styling), and `never` (disable styling); `NO_COLOR`, `--no-color`, and `--plain` override the saved preference. Animation supports `auto` (follow terminal detection), `always` (request animation whenever interactive), and `never` (use a static progress frame); `--plain`, non-TTY output, and JSON mode disable animation. Validate before writes. Use atomic replacement and locking or conflict detection for concurrent writers; preserve corrupt data for recovery rather than resetting silently. Migrate schema explicitly; test round trips. Notes are plain text, not executable instructions. Registry and settings writes use Catnip-owned storage and never delete source projects.

The dashboard and `scratch` append notes to the current entry under the registry lock. Require one matching ID and the original path. Preserve intervening notes and metadata. Archive, restore and removal require the entire confirmed entry to remain unchanged.

Scratch notes stay in creation order. The note service resolves a full note ID within one project. For edits and confirmed note removal, it rechecks the project ID and path and compares the selected note with its original snapshot under the lock. Reject missing, ambiguous or changed targets. Other note changes and project metadata updates survive.

An edit preserves `id`, `createdAt`, omitted fields and position. A changed note gains an optional ISO timestamp `updatedAt`. Schema-v1 notes without it need no migration. An unchanged edit skips the write. Set `next` to `null` to clear it. Removing the last array entry reveals the preceding note, or leaves no latest note.

## Project history evidence (F20.1)

Discovery builds evidence in memory. The CLI, welcome menu and dashboard share eligible Rescue visits. Existing schema-v1 registries, cached statistics and exports are unchanged.

Only a successful, current, explicit Rescue request from the CLI, welcome menu or dashboard for the same adopted project qualifies. Callers must check cancellation and request freshness before reporting success. JSON, Markdown, output files, passive overviews, refreshes, Hunt, statistics, history reads, editor launches and metadata or task edits never establish visits.

Task discovery supplies one coverage result. Unadopted projects, temporary path overrides, all-tasks mode, searches, assignees, custom markers and marker filters yield only an ineligibility reason (`unadopted` or `restricted`). Traversal, parsing or invalid lifecycle data yields `partial`. A stale saved record alone does not make discovery incomplete. Neither do unrelated activity or manifest warnings. More than 10,000 in-scope task occurrences yields `oversized` without truncation.

Version 1 snapshots contain only these fields.

| Field | Meaning |
| --- | --- |
| `version`, `discoveryVersion` | Both 1. Increment the discovery version when scanner semantics change. |
| `projectId`, `recordedAt` | Adopted project ID and caller-supplied UTC JavaScript ISO timestamp |
| `coverage` | Only `complete` qualifies |
| `scopeId` | SHA-256 of the JSON array of traversal digest, sorted saved includes and sorted saved excludes. The traversal digest covers the JSON array of maximum file size, depth, file count and root ignore text. Even a comment change can conservatively change scope. |
| `ids` | Sorted F17 fingerprint lists for open, hidden, completed and ambiguous live matches within saved paths. Resolve identity before narrowing the view. Only ambiguous IDs repeat, once per occurrence. |
| `counts` | Open includes ambiguous occurrences. Hidden and completed count unique live matches only. |

Missing and inactive records are absent from live evidence. Absence never establishes completion, reopening or restoration. Fingerprints remain private metadata. No source text, paths, notes, queries, raw warnings or Git details belong in a snapshot.

## Project history storage (F20.2)

The internal service reads `~/.catnip/history.json` offline. A missing file means empty history and reads create nothing. Schema version 1 contains a `projects` array. Each unique registry ID has an `id`, a random UUID `revision` and up to ten validated `snapshots` for that ID, oldest first. Only strictly newer timestamps can be appended. The eleventh accepted visit evicts only the oldest visit for that project. There is no age expiration. Ten snapshots of 10,000 fingerprints each take about 6.7 MB per project in compact JSON. The entire file is read and replaced on mutation.

Use the revision read before a scan or confirmation. A missing entry has revision `null`. The clear service removes snapshots and rotates the revision. Archive preserves history. Missing directories remain readable. Re-adoption assigns a new ID and starts empty.

Registry, settings and history use local owner-specific locks. After 30 seconds a contender checks the recorded PID with signal zero. Only a missing process (`ESRCH`) permits reclaiming a recognized owner marker. A live or reused PID, denied probe or unknown format keeps storage busy. Empty directories left during cleanup and legacy empty lock files remain recoverable after the grace period. Older clients cannot identify their writers, so close them before switching versions. This protocol assumes one local host and a shared PID namespace. No profile migration is required.

Forgetting commits the registry first. If cleanup is interrupted, the old ID cannot be accessed through the new project. The next successful append or clear removes orphaned IDs, including removals made by older clients. Older profiles require no migration. Back up registry and history together before restoring an earlier profile, since IDs absent from a restored registry are treated as orphans.

If storage is busy, retry after the writer finishes. On a revision conflict, reload before scanning or confirming again. Invalid JSON, unsupported versions, malformed snapshots or duplicate entries block history operations and preserve the file. Stop writers, back up the original and restore a compatible known-good history file. Existing library reads and ordinary Rescue remain available.

## Snapshot comparison (F20.3)

`compareSnapshots(previous, current)` compares adjacent visits for one project. Supply the latest recorded snapshot or `null` as the baseline. Supply a validated candidate snapshot or the discovery coverage reason for the current scan. Check the current scan first so an incomplete first scan cannot appear to establish a baseline.

Only `compared` includes counts. Both snapshots must be valid, share the project ID and scope digest, and have strictly increasing timestamps. Other statuses carry no counts.

| Status | Meaning |
| --- | --- |
| `no-baseline` | Eligible current visit with no previous snapshot |
| `partial`, `restricted`, `oversized`, `unadopted` | Discovery cannot supply comparable evidence |
| `scope-changed` | Saved paths or traversal scope changed. Do not search past the latest visit for a former scope. |
| `unsupported-version`, `unsupported-discovery`, `invalid-snapshot` | Unknown format, unsupported discovery semantics or malformed evidence |
| `different-project`, `out-of-order` | Project mismatch or equal or reversed timestamps |

Each distinct fingerprint contributes once. Ambiguity on either side takes precedence and contributes to `uncertain`, even when the duplicate count stays the same. Other fingerprints remain comparable.

| Previous / current | Missing | Open | Hidden | Completed |
| --- | --- | --- | --- | --- |
| Missing | No observation | newlyObserved | newlyObserved | newlyObserved |
| Open | noLongerDetected | unchanged | hidden | completed |
| Hidden | noLongerDetected | restored | unchanged | completed |
| Completed | noLongerDetected | reopened | hidden | unchanged |

These are net observations. A hidden-to-completed match requires a live explicit completion at the second visit. It does not add a speculative restoration. A newly observed completed match has no known completion interval. Edits and renames that change identity appear as separate observations. A zero-change result requires zero uncertain matches as well as zero changes.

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
