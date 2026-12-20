## Stray — Directory Resolution

### Overview

Stray uses configuration-aware directory resolution to provide a convenient, personalized, and predictable command-line experience. Commands must not implicitly default to the current working directory.

### Path Resolution Priority

Commands that require a target directory must resolve it in the following order:

1. Explicitly provided directory path.
2. Valid directory stored in the user's configuration.
3. Interactive directory selection prompt.

If no valid directory can be resolved and interactive input is unavailable or disabled, the command must exit with a descriptive error.

### Configuration Behavior

- Users may save a preferred target directory.
- Saved directories must be validated before use.
- Explicitly provided paths override saved configuration without modifying it.
- Users must be able to update or clear their saved directory.
- Newly selected directories must not be persisted without user consent.

### Interactive Behavior

- Prompt users when no valid target directory is available.
- Allow users to select the current working directory.
- Offer to save the selected directory for future commands.
- Allow users to cancel without modifying files or configuration.

### Non-Interactive Behavior

- Support execution in scripts and automated environments.
- Never display interactive prompts when interactive input is unavailable or disabled.
- Return a descriptive error and a nonzero exit code when directory resolution fails.

### Safety Requirements

- Display the resolved target directory before performing file operations.
- Require appropriate confirmation for destructive operations.
- Never silently fall back to another directory when an explicitly provided path is invalid.

### Acceptance Criteria

- [ ] Explicit paths take precedence over saved configuration.
- [ ] Saved directories are used when no explicit path is provided.
- [ ] Missing or invalid configuration triggers an interactive prompt when available.
- [ ] The current working directory can be selected explicitly.
- [ ] Non-interactive execution never waits for user input.
- [ ] Canceling a prompt leaves files and configuration unchanged.
- [ ] Invalid explicit paths produce descriptive errors.