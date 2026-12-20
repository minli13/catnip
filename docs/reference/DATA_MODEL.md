# Local data model

Use an OS-appropriate per-user application data directory. Catnip stores versioned registry and settings JSON separately from the existing configuration path for compatibility; no database is needed until measured demand. Never write metadata into scanned repositories by default.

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

Lifecycle enum: planned, in-progress, paused, completed, archived. Priority: low, normal, high. Summary cache includes scannedAt, activityAt (nullable), activitySource, languages, taskCounts, warnings, partial. Activity class derived at read time. Missing paths retain registry metadata and show unavailable. Canonicalize paths using realpath; handle platform case semantics; duplicate IDs never reused.

Config defaults: activity boundaries 7/30/60 days, scan depth 1, max file size 1 MiB, ignore patterns, editor executable and argument array, color auto, animation auto. Color supports `auto` (follow terminal detection), `always` (force styling), and `never` (disable styling); `NO_COLOR`, `--no-color`, and `--plain` override the saved preference. Animation supports `auto` (follow terminal detection), `always` (request animation whenever interactive), and `never` (use a static progress frame); `--plain`, non-TTY output, and JSON mode disable animation. Validate before writes. Use atomic replacement and locking or conflict detection for concurrent writers; preserve corrupt data for recovery rather than resetting silently. Migrate schema explicitly; test round trips. Notes are plain text, not executable instructions. Registry and settings writes use Catnip-owned storage and never delete source projects.

JSON command results: `{schemaVersion, command, data, warnings, partial}`. Fatal errors use stderr and nonzero exit code. No API keys in registry.
