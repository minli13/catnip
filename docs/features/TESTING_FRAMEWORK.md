### Testing Framework

Catnip uses Node.js's built-in test runner (`node:test`) and assertion library (`node:assert/strict`) as its primary testing framework during Phase 1.

**Rationale**

- Minimize external development dependencies.
- Maintain compatibility with the current development environment.
- Support unit and integration testing without additional installation.
- Prioritize functional correctness over testing framework complexity.

**Requirements**

- Tests must be executable through `npm test`.
- Core business logic must be testable independently of the CLI and TUI.
- File operation tests must use isolated temporary directories.
- Tests must not modify actual user files or persistent configuration.
- Tests must cover successful execution, edge cases, and failure conditions.

**Future Considerations**

Vitest may be introduced in a later phase if more advanced mocking, coverage reporting, or interface testing capabilities are needed.

Migration to Vitest is optional and must not block Phase 1 completion.