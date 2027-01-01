# Terminal interface

All TUI and prompt design uses [DESIGN_SYSTEM](DESIGN_SYSTEM.md) as the source of truth for tokens, mascot states, accessibility, color capability detection, plain mode, width handling and lifecycle cleanup.

The Clack welcome menu offers Find strays, Hunt tasks, Rescue a project and Exit. Use the arrow keys and Enter to choose an action. Escape backs out of nested prompts. Direct commands always remain available.

Phase 5: Ink dashboard via `catnip ui`. The implementation provides a wide two-pane library/overview dashboard, narrow single-screen navigation, library/detail/task/notes/settings/help/rescue views, keyboard actions, search, refresh, cancellation, stale-request protection, C0/C1 control sanitization, terminal-cell-aware grapheme wrapping, semantic Ink theme styling, async error handling, and non-TTY fallback. Rescue uses a shared structured report service and renders its guidance inside Ink. Native Windows console checks of the installed F20 working tree verified that `q` and Ctrl+C restore input mode and return directly to PowerShell.

## Dashboard implementation contract

The mockup below is the wide-screen reference. The following contract makes its hierarchy and behavior explicit for implementation.

### Dashboard layout contract

#### Wide layout (80 columns or wider)

- Keep the `CATNIP / PROJECT EXPLORER` header at the top.
- Use a two-pane dashboard: a project library/search pane on the left and a selected-project overview on the right. Let the panes share available width, keeping the project list compact enough to leave room for details.
- The project pane shows the selected row clearly, project name, lifecycle, and favorite indicator. Search and refresh hints belong with this pane.
- The overview shows the selected project's name, lifecycle/activity, path, Git branch/status, detected stack, README/tests/docs presence, and a concise unfinished-task summary with a few task examples.
- Place the latest scratch note and its next action in a distinct strip below the two panes. If there is no note, explain how to add one.
- A selection change updates the overview without requiring a second screen transition. `Enter` opens the focused project's full detail view.

#### Narrow layout (below 80 columns)

- Replace the side-by-side panes with one screen at a time; do not horizontally scroll the dashboard.
- The library screen contains the project list and search. Opening a project shows its overview, with details wrapping to terminal-cell width.
- Keep tasks, notes, settings, help, and rescue as focused screens with a visible title and context-appropriate footer.
- Preserve the selected project and prior screen when navigating back. `Esc` returns one level; from the project overview it returns to the library.
- Never truncate a path where the full value cannot be reached in project details.

#### Screen contract

| Screen | Required content | Primary navigation |
|---|---|---|
| Library | Search query, archive filter, visible/total count, selected project, lifecycle/favorite cues, empty or filtered-out guidance | `↑`/`↓` select, `/` search, `a` filter, `Enter` open, `R` refresh, `?` help |
| Project overview | Full path, activity/source, lifecycle, Git state, stack, README/tests/docs presence, task count/examples, latest scratch note/next action | `h` tasks, `r` rescue, `o` editor, `s` notes, `m` manage even during loading or after a scan error, `Esc` library |
| Manage project | Saved name, path, lifecycle, note count, tags and priority. Archive, restore or remove even if the folder is missing. | ↑/↓ select, Enter choose, `Esc` return to overview |
| Remove from library | Show name, path, note count and permanent loss of saved metadata. Project files stay on disk. Default to Keep project. Reject a changed entry and keep it visible on failure. Success returns to the library with the nearest remaining selection or adoption guidance when empty. Include any pending history cleanup warning in the removal notice. | ↑/↓ select, Enter choose, `Esc` keep project |
| Archive or restore | Restore offers planned, in-progress, paused or completed. Both actions show name, path, status change and note count. Cancel is selected first. Only lifecycle changes. Archived projects remain visible by default. | ↑/↓ select, Enter choose, `Esc` back one screen |
| Tasks | Visible tasks with marker, relative file, line and text. Show active paths, assignee and search. Distinguish no matches from no tasks. | ↑/↓ select, `d` hide, `v` toggle hidden, `r` restore in hidden list, `@` assignee, `u` clear assignee, `/` search, `x` clear search, `f` edit paths, `a` all paths, `c` restore paths, `Esc` back, `R` refresh |
| Notes | Project, selected position, creation times, edited/latest markers, note text and next actions | ↑/↓ select, `n` new, `e` edit, `d` remove, `R` refresh, `Esc` back |
| Note editor | Required text and optional next action. Edit starts with both fields prefilled. Empty the next action to clear it. | Tab or Shift+Tab switch fields, ←/→ or Home/End move, Backspace/Delete erase, Enter save, Esc cancel |
| Settings | Current settings and a pointer to `catnip config` for edits not supported in the TUI | `Esc` return |
| Help | Context-independent shortcuts and screen-specific actions | `Esc` return |
| Rescue result | Project activity, Git state, stack, task findings, latest note, warnings/partial status, and a prominent recommended next step | `Esc` returns to the originating project overview; footer lists available follow-up actions |

The rescue screen renders the structured report returned by the shared rescue service. It must not call a CLI action or renderer that writes report text directly to stdout.

#### Project history

Wide and narrow project overviews show the latest saved UTC visit time and comparison with the prior visit, or explain that no visits exist. These are saved results. Browsing, opening details, task or note actions, resizing and `R` refresh do not advance history.

Only `r` from project details requests a visit. Show the new baseline or comparison after an eligible Rescue commits. Temporary filters, incomplete task discovery and oversized scans leave the prior visit intact. Explain skipped recording or storage errors alongside the usable report. Read failures leave ordinary navigation and recommendations available.

Leaving a pending Rescue with Esc, quitting, unmounting, refreshing or starting a replacement request invalidates its write. A nested Tasks or Notes screen may still receive the active result. Applying filters or confirming a task change supersedes the pending scan. Reject stale project identities and history revisions, including a clear during the scan.

#### Library search and archive filter

- Each dashboard session starts with All projects. Press `a` in the library to cycle through Archived hidden, Archived only and All projects. Refresh preserves the view. Filtering writes no settings or registry data.
- Retain the selected ID when visible, otherwise select the nearest remaining row. If archiving or restoring hides the managed project, return to the library and explain why it disappeared.
- Refresh clears old notices. If the open project is removed or filtered out during refresh or after a successful note save, return to the library with an explanation. Never redirect an open project screen to the next row. Keep the draft on save failure.

- Pressing `/` enters search mode; typed text filters projects by name or tag.
- While searching, `a` enters text. `Esc` clears the query within the current archive filter. `Enter` keeps the query and returns to navigation.
- Show this behavior in the search UI with guidance such as `Esc clear search / return to projects`.
- Keep search-mode input handling separate from global shortcuts.

#### Individual task visibility

When Rescue finishes for the active project, update Tasks from the same report. Keep the selected ID when it still identifies a unique row, otherwise select the first available row. Size the list using wrapped lines. On short screens, compact the controls and direct users to the overview for excess warnings or filter details. An ellipsis indicates a clipped selection.

In Tasks use ↑/↓ to select and `d` to request hiding. Press `v` to toggle the project's full hidden list, including stale rules. Select a rule and press `r` to restore. Enter confirms and Esc cancels. Duplicate matches stay visible. Changes refresh the project and retain session filters. Hiding never completes a task.

#### Task completion

In Tasks, select a unique open task with ↑/↓ and press `m` to mark it complete locally. Restore a hidden task first. Press `l` (lowercase L) to review all completion records for this project, regardless of session filters. Press `r` on a record to reopen it by ID, including stale, ambiguous and inactive records. The confirmation shows the saved completion time. Enter confirms and Esc cancels. From the list, `l` or Esc returns to open tasks.

Completion and reopening refresh the overview, Tasks and any open Rescue report while retaining session filters. Visible counts reflect the current filters. Hidden and completed counts reflect unique project matches. Only a successful explicit completion shows the excited mascot. Refresh, empty results, cancellation, failed writes and reopening do not trigger it.

#### Temporary task filters

- Show scan warnings in Tasks, the overview and Rescue. Keep separate rows for multiple records at the same file and line. Display parenthesized assignees with their tasks. Row keys distinguish entries within the current view and have no persistent meaning.

- In Tasks, press `@` to edit one [local assignee](CLI_SPEC.md#local-assignees). Enter applies the handle, Esc cancels and Backspace erases. Submit an empty field or press `u` in Tasks to clear only the assignee. Keep it per project for this session through refresh, search and path changes. Show the active handle and count in Tasks, overview and Rescue.

- Press `/` in Tasks to edit the project's [description search](CLI_SPEC.md#task-description-search). Enter applies it, Esc cancels and Backspace erases. Submit an empty field or press `x` in Tasks to clear the query. Search is independent of library search. Keep it through refresh, project switches and path changes for this session. The overview, Tasks and Rescue show the query and matching count.

- In Tasks, press `f` to edit a copy of the current project's rules. Each row accepts one [project-relative glob](CLI_SPEC.md#temporary-task-filters). Use Tab to toggle include/exclude, ↑ and ↓ to move or add a row, and Backspace to erase. Empty rows are ignored. Printable shortcut keys enter text.
- Enter applies the draft. Esc discards it or ignores a pending scan. Invalid rules and failed scans preserve the previous results and leave the draft editable. In Tasks, press `a` to search all eligible paths temporarily and `c` to restore project paths.
- Start each session with [saved defaults](CLI_SPEC.md#saved-task-filters), labeled Saved. The editor works on temporary overrides only. An empty draft restores defaults. Keep overrides in memory by project ID through refresh and project switches. Show visible and total counts with active paths in Tasks, the overview and Rescue. Only visible tasks contribute to task-based advice. Do not change library search, archive filters, saved statistics or settings.

#### Scratch note safety

- Page Up and Page Down scroll oversized notes, comparisons and confirmation previews without moving the selection. The editor follows the cursor and shows the active field when both fields cannot fit. Insertion and deletion leave the cursor on a grapheme boundary.
- After a conflict, discarding or reverting the draft reloads the saved note list even if the user chose Continue editing first. A missing project returns to the library.

- Open Notes from the overview or Rescue. Select the latest note initially. Keep creation order, follow the selected ID on refresh and choose the nearest remaining note after removal. Update both reports and the library strip. Removing the final note clears the latest reminder.
- Removing a note requires explicit confirmation. Keep note is the default. A changed target cancels removal and requires fresh review.
- Escape leaves an unchanged editor immediately. For a changed draft, default to Continue editing. Restoring the editor preserves the field and cursor. Drafts live only in memory and disappear on exit.
- On save failure, retain both fields. After a concurrent edit, offer comparison with the saved version, continuing with the original conflict check, saving a new note, or discarding and reloading. If the note disappeared, omit comparison. If the project disappeared, allow only returning to the draft or discarding it to return to the library.

#### Shared behavior

- Keep a visible, context-specific footer; it must not advertise actions unavailable on the current screen.
- Global shortcuts are disabled while search or note text entry is active. Text-entry screens explain how to save or cancel.
- Loading, empty, partial, and error states say what happened and what the user can do next. Errors retain the selected project and any unsaved note draft.
- Selection and asynchronous loads must remain race-safe. Stale rescue success and failure completions must not overwrite newer results after retry, cancellation, or project changes. Refresh preserves the current screen and selection where the project still exists.
- At narrow widths, wrap content by terminal-cell width and grapheme boundaries. Keep full project paths reachable in detail.
- Use the design-system tokens, non-color cues, ASCII fallbacks, sanitization, and terminal cleanup rules. Redirected and non-TTY modes must not enter Ink or emit cursor controls.

```text
 CATNIP / PROJECT EXPLORER
+----------------------+----------------------------------+
| PROJECTS             | weather-app  /  Dormant          |
| > weather-app        | C:\projects\weather-app         |
|   book-finder        | React | main | 3 changed files   |
|   catnip             | README present | Tests present    |
| / Search             | TASKS                            |
| ↑↓ select  Enter open| FIXME src/api.js:18 Handle errors|
+----------------------+----------------------------------+
| LAST SCRATCH: API works  | NEXT: Add error handling       |
+---------------------------------------------------------+
 ↑↓ select  Enter details  / search  a filter  R refresh  ? help  q quit
```

The mockup uses fictional project data. Search matches project name or tag within the archive filter. The selected project overview is the primary context for tasks, notes, editor, and rescue actions. Confirm destructive metadata actions. Restore the terminal on exit and Ctrl+C, including cursor state after animation or cancellation. Non-TTY launch prints guidance instead of entering raw mode and uses plain output rules.

Acceptance: navigate entirely by keyboard, wide and narrow layouts follow the screen contract, resize without crash, cancel scans, recover from missing paths, preserve notes after restart, and present rescue results inside the TUI with an actionable next step. No UI-specific business logic.
