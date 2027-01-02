import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const workflow = fileURLToPath(new URL('./helpers/github-isolation.js', import.meta.url));

for (const profile of ['fresh', 'pre-F17']) {
    test('F21.5 offline workflow and GitHub isolation with a ' + profile + ' profile', t => {
        const home = fs.mkdtempSync(path.join(tmpdir(), 'catnip-isolation-'));
        t.after(() => fs.rmSync(home, { recursive: true, force: true }));
        // Storage paths are resolved at import time. Use a fresh module cache and isolated home.
        const result = spawnSync(process.execPath, [workflow, profile], {
            cwd: home, encoding: 'utf8', timeout: 60000,
        });
        assert.ifError(result.error);
        assert.equal(result.status, 0, result.stderr + result.stdout);
        assert.match(result.stdout, /Isolation verified/);
    });
}
