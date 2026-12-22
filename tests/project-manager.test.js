import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, stat, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { adoptAction } from '../commands/adopt.js';
import { denAction, denEditAction, denForgetAction } from '../commands/den.js';
import { pounceAction } from '../commands/pounce.js';
import { rescueAction } from '../commands/rescue.js';
import { scratchAction } from '../commands/scratch.js';
import { statsAction } from '../commands/stats.js';
import { readRegistry } from '../lib/registry.js';
import { writeSettings } from '../lib/settings.js';

test('forget requires explicit confirmation and preserves notes on cancellation', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'catnip-confirm-'));
    const registryPath = path.join(root, 'registry.json');
    const projectPath = path.join(root, 'project');
    const previousExitCode = process.exitCode;
    try {
        await mkdir(projectPath);
        const { id } = adoptAction(projectPath, { registryPath });
        scratchAction(id, { note: 'Keep me', registryPath });
        const before = readRegistry(registryPath);
        assert.equal(await denForgetAction(id, { registryPath, interactive: false }), null);
        assert.equal(process.exitCode, 2);
        assert.deepEqual(readRegistry(registryPath), before);
        process.exitCode = previousExitCode;
        const options = { registryPath, interactive: true };
        for (const answer of [false, Symbol('cancel')]) {
            const result = await denForgetAction(id, options, { confirm: async () => answer });
            assert.equal(result, null);
            assert.deepEqual(readRegistry(registryPath), before);
        }
        const removed = await denForgetAction(id, options, { confirm: async () => true });
        assert.equal(removed.id, id);
        assert.equal(readRegistry(registryPath).projects.length, 0);
        assert.ok((await stat(projectPath)).isDirectory());
    } finally {
        process.exitCode = previousExitCode;
        await rm(root, { recursive: true, force: true });
    }
});

test('project-manager commands adopt, edit, note, list, stats, pounce, and forget safely', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'catnip-manager-'));
    const projectPath = path.join(root, 'project');
    const registryPath = path.join(root, 'registry.json');
    const settingsPath = path.join(root, 'settings.json');

    try {
        await mkdir(projectPath);
        const project = adoptAction(projectPath, { name: 'demo', registryPath });
        assert.ok(project.id);
        denEditAction(project.id, { lifecycle: 'in-progress', tag: ['web'], favorite: true, registryPath });
        scratchAction(project.id, { note: 'API works', next: 'Add tests', registryPath });
        assert.equal(scratchAction(project.id, { list: true, registryPath }).length, 1);
        assert.equal(denAction({ tag: 'web', favorite: true, registryPath }).length, 1);
        const cachedStats = await statsAction({ registryPath });
        assert.equal(cachedStats.total, 1);
        assert.equal(cachedStats.freshness.unknown, 1);
        writeSettings({ activityBoundaries: { active: 1, idle: 5, sleeping: 10 } }, settingsPath);
        const oldDate = new Date(Date.now() - 7 * 86400000);
        await utimes(projectPath, oldDate, oldDate);
        const refreshedStats = await statsAction({ registryPath, settingsPath, refresh: true });
        assert.equal(refreshedStats.freshness.fresh, 1);
        assert.equal(refreshedStats.activity.sleeping, 1);

        const originalLog = console.log;
        const output = [];
        console.log = (...args) => output.push(args.join(' '));
        await rescueAction(project.id, { registryPath });
        console.log = originalLog;
        assert.match(output.join('\n'), /Latest note: API works \| next: Add tests/);

        const pathOutput = [];
        console.log = (...args) => pathOutput.push(args.join(' '));
        await rescueAction(projectPath, { registryPath });
        console.log = originalLog;
        assert.match(pathOutput.join('\n'), /Latest note: API works \| next: Add tests/);

        writeSettings({ editor: { command: 'code', args: ['--reuse-window'] } }, settingsPath);
        let spawnCall;
        pounceAction(project.id, {
            registryPath,
            settingsPath,
            spawnImpl: (command, args, options) => {
                spawnCall = { command, args, options };
                return { on() {} };
            },
        });
        assert.deepEqual(spawnCall.args, ['--reuse-window', project.path]);
        assert.equal(spawnCall.options.cwd, project.path);
        assert.equal(spawnCall.options.shell, false);

        denForgetAction(project.id, { yes: true, registryPath });
        assert.equal(readRegistry(registryPath).projects.length, 0);
        assert.equal((await stat(projectPath)).isDirectory(), true);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
