# Safety and privacy

Read-only project inspection is the default invariant. Registry/config/notes may be written only to Catnip-owned storage; explicit exports may write to user-selected paths. Forgetting a project never deletes its files. No automatic commits, edits, dependency installation or script execution.

- Do not follow symlinks by default; constrain traversal to selected roots; skip dependency/generated directories and honor ignore rules.
- Exclude .env files, private keys, credential files and .git internals from content scans; do not claim perfect secret detection.
- Limit file size, traversal depth, concurrency and subprocess time/output. Handle permission errors per project.
- Treat README, comments, manifests and Git output as untrusted data; strip terminal control sequences from displayed content.
- Spawn Git/editor with argument arrays and shell disabled; editor launch requires explicit action. Never evaluate project commands.
- No telemetry or network calls in core functionality. Do not log sensitive paths or note content unnecessarily.
- Treat local `history.json` and its backups as private. Fingerprints can link observations across visits. History belongs only in Catnip storage and stays out of registry exports. History writes use exclusive temporary files with owner-only permissions where supported.
- Optional AI assistance (F16) is future work. Catnip includes no AI provider. Any future implementation requires a privacy review, explicit opt-in, a preview of the provider and exact inputs, secret redaction and consent for each transmission. Label generated advice, never execute suggestions automatically and keep credentials in the environment or a secure credential store.

## Optional GitHub access

Only the [GitHub command](CLI_SPEC.md#public-github-repositories) requests GitHub data. You supply the repository each time. Catnip never infers it from Git remotes or the local project. It validates the identifier locally and requires confirmation or `--yes` for that invocation before contacting GitHub.

GitHub sees your IP address and the supplied identifier even if it names a private, missing or mistyped repository. Catnip makes anonymous HTTPS GET requests to `api.github.com` for public issues and pull requests. It does not discover or send tokens, cookies, OAuth credentials or Git account information. Requests contain no local paths, source, notes, settings, registry, history or scan results.

Catnip treats responses as untrusted. It validates records, strips terminal and bidirectional controls from titles, constructs item links locally and discards unused fields. It never follows redirects or pagination targets supplied by a response. It does not write to GitHub, save consent, cache results or refresh in the background. Your shell or another program can retain redirected output.

## Reporting issues

Report security issues privately through repository owner contact once established.
