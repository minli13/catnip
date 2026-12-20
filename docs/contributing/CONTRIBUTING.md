# Development workflow

Inspect package.json and existing layout first. Install with npm ci if a lockfile exists, otherwise npm install. Use npm link for local CLI testing (verify actual bin name). Proposed scripts: test, test:watch, lint, format; add only if absent and document actual commands.

Work one feature ID at a time. Create a focused branch, add tests, implement smallest useful change, run relevant and full tests, update docs and changelog, then review diff. Do not commit secrets or generated output. Prefer async filesystem APIs, dependency injection for testability, clear errors, small ES modules and JSDoc for public service contracts. Preserve compatibility or record migration in DECISIONS. Do not introduce TypeScript or a new framework without approval. Publishing and Git pushes require owner authorization.

For terminal-facing work, read [DESIGN_SYSTEM](../reference/DESIGN_SYSTEM.md) before designing or implementing output. Reuse its tokens and mascot states, keep color accessible and optional, support plain/redirected output, and verify width handling and lifecycle cleanup. Update the design system itself when a new visual pattern is intentionally introduced rather than defining competing tokens in a feature document.
