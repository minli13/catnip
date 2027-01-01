# Testing strategy

Use Node.js's built-in test runner (`node:test`) and strict assertions (`node:assert/strict`) with temporary directories and deterministic injected clocks. Tests must not scan real home folders or rely on network access.

## F20.1 visit and snapshot contracts

Run `node --test tests/project-history.test.js`. Check explicit actions, cancellation, exports, scope changes, stale rules, incomplete discovery, duplicate IDs, deterministic ordering, size boundaries and invalid snapshots. A malformed manifest can make Rescue partial while task coverage remains complete. Verify serialized reports omit evidence and the fixture and registry remain unchanged.

## F20.2 history storage

Run `node --test tests/history.test.js tests/project-history.test.js`. Exercise pre-F17, F17 and F19 schema-v1 fixtures, Den output, missing directories, ten and eleven visits, maximum-size snapshots, both locks, a separate writer process, stale revisions, archive, forget, re-adoption and orphan cleanup. Check byte preservation after corrupt data and a simulated failed rename, then verify recovery.

## F20.3 snapshot comparison

Run `node --test tests/compare-snapshots.test.js tests/project-history.test.js tests/history.test.js`. Cover all pairs of missing, open, hidden and completed states, ambiguous fingerprints on either side, empty visits, changed identities with equal totals, stable repeated comparisons and unchanged inputs. Check that unusable scans, incompatible versions, different projects and non-increasing timestamps yield no counts. Exercise saved filter reordering, changed scope, temporary search, traversal limits and explicit lifecycle rules through discovery.

## F20.4 Rescue and history CLI

Run `node --test tests/history-cli.test.js`. Use a disposable profile and a fixed clock. Check direct and welcome-menu visits, interrupted requests, changed and temporary filters, missing directories, partial scans, export equivalence, busy or invalid storage, concurrent changes during scanning and confirmation, and both confirmation modes.

## F20.5 dashboard history

Run `node --test tests/history-dashboard.test.js tests/tui-controller.test.js tests/rescue-service.test.js`. Use a disposable profile, a fixed clock, delayed requests and Ink rendering at narrow and wide widths. Check passive navigation and refresh, explicit Rescue, cancellation, changed filters, stale revisions, clear during a scan, note edits, task selection, partial coverage and corrupt history. Confirm that warnings preserve advice and that the registry and source remain unchanged by visits.

## F20.6 release verification

Run both commands in the baseline below. The top-level glob also exercises `tests/rescue-service.test.js`, which the aggregate runner omits. Inspect `npm pack --dry-run --json` for all history modules and the absence of profiles, tests and private documents.

In a disposable profile, use earlier clients to adopt and add a note (1.1.0), filter and hide/restore (1.2.0), then complete (1.3.0). Record a baseline with the checkout. Run Den JSON and refreshed statistics with each older client and compare the history bytes. Reopen with the checkout, record eleven visits in total and verify that visits two through eleven remain. Inspect history for private source, query and note text. Check exports and filtered scans leave it unchanged. Exercise malformed JSON, future schema, backup restoration, listing with the source directory unavailable and confirmed clearing. Compare original source and settings bytes.

### Live writer past the lock timeout

Run `node --test tests/storage-lock.test.js`. The F20-R01 tests age lock metadata while the owning process is stopped at a synchronous write boundary. A separate process contends for the same profile. Also check abrupt owner exit, legacy recovery, denied probes, registry and settings contention, displacement before rename and loss of the outer registry lock. Never age or replace locks in a real profile.

For a wall-clock replay, use a disposable profile and two processes.

1. Seed one visit. In process A, start appending a second visit. Pause immediately before the temporary history file is renamed, with both locks held and the revision check complete.
2. After more than 30 seconds, have process B read the current revision and attempt a confirmed clear. Check the result and read the file again.
3. Resume A. A busy result from B is safe if the caller can retry. If B succeeded, history must remain empty and A must report a conflict. A stale writer must never remove a newer writer's locks or overwrite a successful clear.

For interactive verification, use a disposable terminal profile. Inspect the overview, press `r`, refresh with `R`, return with Esc and quit. Check the visit count, raw mode and return to the shell. Repeat with a delayed Rescue and cancel before it resolves. In separate invocations check the default and affirmative clear choices.

## Current repository baseline

Run `npm test` for the baseline and `node --test "tests/*.test.js"` for all top-level test files. Record skipped cases separately, especially platform-dependent filesystem tests. Use deterministic Git doubles and check real CLI behavior in a disposable fixture.

## Task visibility

Run `node --test tests/filters.test.js tests/tui-controller.test.js tests/services.test.js tests/cli.test.js`. Check saved and temporary paths, description search, assignee precedence, hidden IDs, duplicates, stale rules, cache invalidation and recovery with earlier schema-v1 entries. Compare visible tasks and advice across Hunt, Rescue, dashboard and refreshed statistics under equivalent filters.

In a disposable profile, hide and restore a unique task. Check that temporary filters preserve the registry and that project files stay unchanged. At wide and narrow terminal widths, open Tasks while Rescue loads, move the selection and check that a delayed report keeps the correct row selected. Include wrapped descriptions, warnings and an oversized hidden row. Verify confirmation, cancellation and terminal restoration.

## Task completion

Run `node --test --test-name-pattern F19 tests/task-lifecycle.test.js tests/filters.test.js tests/tui-controller.test.js`. In a disposable profile, adopt a fixture with 1.2.0 and use its Hunt ID to complete a task with the current CLI. Restart, verify the completed list and compare Hunt, Rescue, dashboard and refreshed counts. Check that source bytes and unrelated profile fields survive. Change the fixture to make the record stale and reopen by full ID.

Check downgrade behavior in the disposable profile only. Version 1.2.0 exposes completion records in Den JSON and ignores them when refreshing counts. The current CLI must omit those counts until refreshed, preserve the records and exclude private fields from Den JSON.

## Dashboard library management

Run `node --test tests/project-manager.test.js tests/registry.test.js tests/tui-controller.test.js`. Use a disposable schema-v1 registry with duplicate names, a missing directory and saved notes. Check cancellation, stale selections, concurrent edits and busy locks. Compare the remaining registry entries and project contents after removal.

For a keyboard check, use a disposable profile at wide and narrow widths. Press `a` to hide archived projects, open a project and press `m`. Archive it, switch to Archived only and restore it. Verify both confirmations start on Cancel. Return to All projects, open removal and check Keep project and Escape before confirming removal of a disposable entry. Verify the visible count and empty state.

## Scratch notes

Run `node --test tests/notes.test.js` against temporary schema-v1 registries. Exercise full IDs, flag conflicts, unchanged edits, clearing the next action, stale confirmations, concurrent changes, missing targets, busy locks, draft recovery and latest-note fallback. Check that `den` and `rescue` JSON exclude the internal edit timestamp.

For a narrow keyboard check, open a disposable note with `s` then `e`. Change both fields using Tab, press Escape and choose Continue editing. Save, check the latest reminder, then use `d` to verify Keep note before confirming removal of a disposable note.

## Design-system verification

Terminal-facing tests and manual checks must use [DESIGN_SYSTEM](DESIGN_SYSTEM.md) as the oracle. Cover `NO_COLOR`, `FORCE_COLOR`, `--no-color` and `--plain`; verify that state is not conveyed by color alone; exercise narrow terminal-cell widths with wide Unicode/graphemes, path wrapping/truncation and ASCII fallbacks; verify CR/tab control normalization and semantic Ink theme roles; confirm JSON/redirected output contains no styling, animation or cursor control; and verify mascot/progress cleanup on success, error and cancellation. Tests asserting redirected output must clear and restore display-policy environment variables and simulate/restore non-TTY stream flags so results do not depend on the terminal that launches the suite.

| Area | Required cases |
|---|---|
| Discovery | marker/no marker, nested roots, empty/missing path, permissions, symlink loop, exclusions |
| Activity | threshold boundaries, future/unknown dates, non-Git mtime, no commits, dirty tree, Git unavailable |
| Hunt | nested files, multiple markers, CRLF, binary/oversize, custom markers, Markdown checkboxes |
| Rescue | missing README, malformed manifest, no Git, partial scan, evidence-based recommendations |
| Registry | duplicate and canonicalized paths, ambiguous names, missing project, persistence, corrupt JSON, concurrent writes |
| CLI | help, unknown flags, exit codes, JSON purity, no-color, non-TTY, cancellation, and `stray` directory resolution priority |
| TUI | wide two-pane and narrow single-screen layouts, context-specific keyboard guidance, selection/back navigation, stale requests, empty/error states, terminal restoration; rescue uses structured results, renders its next-step guidance in Ink, and emits no CLI report text to stdout |
| Security | symlink escape, secret exclusions, shell metacharacters, ANSI injection, export overwrite |

Fixtures: active Git repo, dormant Git repo, non-Git project, dirty repo, empty directory, inaccessible path (mock where platform requires), mixed marker files. Use fixed dates; create Git fixtures with local test identity. Run CI on Windows, macOS and Linux with supported Node versions. Verify npm pack contents and install tarball in clean temp environment. Manual demo: stray -> hunt -> rescue -> adopt -> scratch -> den -> pounce. Test offline. Release requires all required tests passing and no known high-impact bugs.

`stray` tests verify explicit paths override saved configuration, valid saved directories are used when no path is supplied, interactive selection is attempted only when needed, cancellation leaves configuration unchanged, selected roots persist, and non-interactive resolution failures do not wait for input. Traversal tests also verify symlink exclusion and unchanged scanned files.
