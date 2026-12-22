# Contributing to Catnip

Use Node.js 22.12.0 or newer. In a fresh checkout, run `npm ci`, then `npm test`. Run `node bin/catnip.js --help` to check the checkout without replacing a globally installed Catnip.

1. Check [priorities](docs/product/ROADMAP.md) and [feature requirements](docs/product/FEATURES.md). Discuss substantial changes before implementing them. Include reproduction steps and expected behavior for bugs.
2. Keep each change focused. Use JavaScript ES modules, async filesystem operations and testable services shared by the CLI and TUI. Discuss new dependencies or frameworks first.
3. Preserve existing command behavior and saved data. Follow [security guidance](docs/reference/SECURITY.md). For interface changes follow the [design system](docs/reference/DESIGN_SYSTEM.md) and [TUI contract](docs/reference/TUI_SPEC.md).
4. Add [deterministic tests](docs/reference/TESTING.md), run the suite and document any manual checks. Use disposable fixtures and profiles. Exclude secrets, local data and incidental generated files.
5. Update affected docs and add user-facing changes to [Unreleased](CHANGELOG.md#unreleased). Describe scope, compatibility and test results in the pull request.

Maintainers use the [release checklist](docs/release/RELEASE.md). Coding agents follow [AGENTS.md](AGENTS.md), including its approval boundaries.
