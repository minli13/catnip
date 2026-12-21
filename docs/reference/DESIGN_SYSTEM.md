# Design system

Cozy, muted pastel, minimalist. Use cat language sparingly; clarity comes first.

```text
 /\_/\      C A T N I P
( o.o )     Every project deserves another life.
 > ^ <
```

| Token | Hex | Role |
|---|---|---|
| catnip | #5C7F48 | Brand, success |
| lavender | #846AA7 | Metadata and headings |
| amber | #897342 | Warnings, sleeping |
| rose | #AC5F6B | Errors, dormant |
| cream | #E8E4DC | Text on dark preview |
| charcoal | #14161B | Preview only; never force terminal background |

Use terminal default foreground for body text and ASCII mascot art; accent tokens must remain readable on both light and dark terminal backgrounds. Never rely on color alone. ASCII fallback for Unicode icons/borders. Respect NO_COLOR, --no-color and --plain. Width-aware wrapping; truncate paths only with full value available in detailed output. No cursor control in redirected output.

| State | Mascot face | Usage |
|---|---|---|
| Idle | `( o.o )` | Welcome, neutral waiting, or a completed flow with no special outcome |
| Sleeping | `( -.- ) zZ` | A project is inactive, sleeping, or dormant |
| Curious | `( O.O )` | The user has not created tasks yet, is exploring an empty view, or an interactive scan is active |
| Happy | `( ^.^ )` | No pending tasks remain; an empty task list is positive or neutral |
| Excited | `( ^o^ )` | Immediately after a task is completed successfully |
| Confused | `( o_O )` | An unrecognized command, ambiguous input, or situation requiring clarification |
| Sad | `( T.T )` | An actual error or failed operation occurred |

### Mascot State Behavior

The Catnip mascot should reflect the application's context through expressive ASCII art and supportive messages.

- Empty task lists are positive or neutral states, not error states.
- Use the happy state when no pending tasks remain.
- Use the curious state when the user has not created any tasks or is exploring an empty view.
- Use the excited state immediately after successful task completion.
- Reserve the confused state for unrecognized commands, ambiguous input, or situations requiring clarification.
- Mascot expressions should encourage users without creating unnecessary pressure to remain productive.
- Mascot messages must not replace actionable error messages or important application feedback.

Use `sad` only when an error arises, such as an invalid path, unavailable data source or failed operation. Empty results should explain what was searched and suggest a next command when appropriate; they must not be presented as failures.

For interactive scans, animate only the scan treatment by alternating the `curious` and `idle` frames at a modest frame rate. Start animation when work begins, stop it when work completes, and restore the cursor on success, error or cancellation. Do not animate empty, success or error states. No mandatory intro delay. Use static output in plain mode, JSON mode or redirected output. Render a title only on welcome or interactive screens, not every command.

```text
$ catnip rescue ./weather-app
RESCUE / weather-app                 Dormant
Last commit: 142 days ago | 3 modified files
Stack: React, Vite (detected from manifest)
Tasks: 2 FIXME, 3 TODO
Next: Review modified files; inspect API FIXME.
```

Example data is fictional. Empty states explain what was searched and suggest a next command; errors name the path and recovery action without dumping stack traces by default.
