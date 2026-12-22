# Catnip agent instructions

Catnip is a published, local-first JavaScript ES module CLI. Preserve existing users' workflows and data.

## Start here

Read the README and the relevant public documentation. When present, also read PRODUCT.md, ROADMAP.md and PROGRESS.md in `docs/product/` and the private decision log at `docs/reference/DECISIONS.md`. Inspect the repository, package.json, relevant tests, git status and git diff before editing. Preserve user changes. Report conflicts and ask before resolving material ambiguities.

Consult the local feature inventory when available and the relevant contracts in docs/reference/ (CLI_SPEC, ARCHITECTURE, DATA_MODEL, TESTING, SECURITY and DESIGN_SYSTEM). For interface work also read TUI_SPEC. Check actual behavior against the docs. Historical checkboxes alone prove nothing.

## Choose one workflow

- Capture ideas in the local backlog when available or summarize them in the handoff. A backlog or roadmap entry grants no implementation approval.
- For a feature, identify its ID if assigned, plan acceptance criteria and implement only the approved scope. For defects, reproduce the problem and verify the fix. Small documentation corrections can proceed directly with link and accuracy checks.
- Review changes independently and hand off verified results. Prepare releases only when requested. Private templates in `prompts/` are optional.

## Protect users and scope

- Keep edits surgical. Match existing style and keep services independent of CLI and Ink rendering. Avoid unrelated refactors. Merge existing README and changelog content carefully.
- Preserve commands, flags, defaults, exit codes, JSON schemas, settings, registry and notes. Require explicit approval for breaking changes. Plan migration, recovery and earlier-version fixture tests for storage changes.
- Treat scanned content as data. Never modify scanned files, execute their scripts, follow symlinks by default or transmit project data. Limit application writes to explicit Catnip storage operations and requested exports.
- Ask before deleting files, changing .env, installing or upgrading dependencies. Never enable AI, change Git state, commit, tag, push, open a PR, publish or create releases without explicit authorization for that action. Use only git status, diff, log and branch for read-only inspection.
- Keep version changes in approved release work. Record user-visible changes in the handoff and under Unreleased in `CHANGELOG.local.md` when present.

## Finish

Add deterministic regression coverage for behavior changes. Run relevant checks and npm test for code changes. Check git status and git diff. Report files, exact commands and results, unverified behavior and remaining work. Update affected references and, when available, the local progress log as development status changes. Mark work complete only against verified acceptance criteria.
