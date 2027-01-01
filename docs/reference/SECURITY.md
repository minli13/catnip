# Safety and privacy

Read-only project inspection is the default invariant. Registry/config/notes may be written only to Catnip-owned storage; explicit exports may write to user-selected paths. Forgetting a project never deletes its files. No automatic commits, edits, dependency installation or script execution.

- Do not follow symlinks by default; constrain traversal to selected roots; skip dependency/generated directories and honor ignore rules.
- Exclude .env files, private keys, credential files and .git internals from content scans; do not claim perfect secret detection.
- Limit file size, traversal depth, concurrency and subprocess time/output. Handle permission errors per project.
- Treat README, comments, manifests and Git output as untrusted data; strip terminal control sequences from displayed content.
- Spawn Git/editor with argument arrays and shell disabled; editor launch requires explicit action. Never evaluate project commands.
- No telemetry or network calls in core functionality. Do not log sensitive paths or note content unnecessarily.
- Treat local `history.json` and its backups as private. Fingerprints can link observations across visits. History belongs only in Catnip storage and stays out of registry exports. History writes use exclusive temporary files with owner-only permissions where supported.
- AI phase: disabled by default; show selected files/provider and request consent before external transmission; redact/exclude secrets; do not execute model suggestions; keep keys in environment or secure credential store. Local model support is a candidate, not a commitment.
- GitHub integration requires separate opt-in and least-privilege credentials; read-only initially.

Report security issues privately through repository owner contact once established.
