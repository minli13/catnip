import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { appendVisit, clearConfirmedHistory, readHistory } from '../lib/history.js';
import { taskEvidence, visitSnapshot } from '../lib/project-history.js';
import { adoptProject, updateRegistry } from '../lib/registry.js';
import { withJsonFileLock, writeJsonFile } from '../lib/storage.js';

function fixture(t) {
    const root = fs.mkdtempSync(path.join(tmpdir(), 'catnip-lock-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const registry = path.join(root, 'registry.json');
    const history = path.join(root, 'history.json');
    const project = adoptProject(root, {}, registry);
    const evidence = taskEvidence({ project, traversalId: 'a'.repeat(64), tasks: [] });
    const visit = (day) => visitSnapshot({
        action: 'cli-rescue', status: 'success', projectId: project.id,
        recordedAt: new Date(Date.UTC(2026, 0, day)).toISOString(),
    }, evidence);
    return { root, registry, history, project, visit };
}

function child(file, script) {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
        import { withJsonFileLock, writeJsonFile } from './lib/storage.js';
        import { clearConfirmedHistory, readHistory } from './lib/history.js';
        import { listProjects } from './lib/registry.js';
        const file = process.argv[1];
        ${script}
    `, file], { encoding: 'utf8', timeout: 15000, windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
}

function age(file) {
    fs.utimesSync(`${file}.lock`, 1, 1);
}

test('F20-R01 a second process cannot clear during a live append past the timeout', (t) => {
    const { registry, history, project, visit } = fixture(t);
    const first = appendVisit(project, null, visit(1), registry);
    const rename = fs.renameSync;
    let outcome;
    const hook = t.mock.method(fs, 'renameSync', (from, to) => {
        if (to === history) {
            age(registry);
            age(history);
            outcome = child(registry, `
                const [project] = listProjects({}, file);
                const { revision } = readHistory(project, file);
                try {
                    clearConfirmedHistory(project, revision, file);
                    console.log('cleared', readHistory(project, file).snapshots.length);
                } catch (error) { console.log(error.message); }
            `);
        }
        return rename(from, to);
    });
    const second = appendVisit(project, first.revision, visit(2), registry);
    hook.mock.restore();
    assert.match(outcome, /Storage is busy/);
    assert.equal(readHistory(project, registry).snapshots.length, 2);
    assert.throws(() => clearConfirmedHistory(project, first.revision, registry), /History changed/);
    clearConfirmedHistory(project, second.revision, registry);
    assert.deepEqual(readHistory(project, registry).snapshots, []);
});

test('F20-R01 a dead process leaves recoverable locks and uncommitted bytes stay private', (t) => {
    const { registry, history, project, visit } = fixture(t);
    const first = appendVisit(project, null, visit(1), registry);
    const before = fs.readFileSync(history);
    child(registry, `
        import fs from 'node:fs';
        import path from 'node:path';
        withJsonFileLock(file, () => withJsonFileLock(path.join(path.dirname(file), 'history.json'), (marker) => {
            fs.writeFileSync(marker, 'interrupted');
            process.exit(0);
        }));
    `);
    assert.throws(() => appendVisit(project, first.revision, visit(2), registry), /busy/);
    age(registry);
    age(history);
    assert.deepEqual(fs.readFileSync(history), before);
    const second = appendVisit(project, first.revision, visit(2), registry);
    assert.deepEqual(second.snapshots, [visit(1), visit(2)]);
    for (const file of [registry, history]) assert.equal(fs.existsSync(`${file}.lock`), false);
});

test('F20-R01 registry and settings reject competing processes after the age threshold', (t) => {
    const { root, registry } = fixture(t);
    const settings = path.join(root, 'settings.json');
    function compete(file) {
        age(file);
        const message = child(file, `
            try { writeJsonFile(file, { stale: true }); }
            catch (error) { console.log(error.message); }
        `);
        assert.match(message, /Storage is busy/);
    }
    updateRegistry((data) => {
        compete(registry);
        data.projects[0].tags.push('keep');
    }, registry);
    assert.deepEqual(JSON.parse(fs.readFileSync(registry)).projects[0].tags, ['keep']);
    withJsonFileLock(settings, () => compete(settings));
    writeJsonFile(settings, { color: 'auto' });
    assert.deepEqual(JSON.parse(fs.readFileSync(settings)), { color: 'auto' });
});

test('F20-R01 a displaced writer cannot publish or remove a successor lock', (t) => {
    const { registry, history, project, visit } = fixture(t);
    const first = appendVisit(project, null, visit(1), registry);
    const rename = fs.renameSync;
    let successor;
    t.mock.method(fs, 'renameSync', (from, to) => {
        if (to === history) {
            for (const file of [registry, history]) rename(`${file}.lock`, `${file}.displaced`);
            child(registry, `
                import path from 'node:path';
                const [project] = listProjects({}, file);
                clearConfirmedHistory(project, readHistory(project, file).revision, file);
                withJsonFileLock(file, () => withJsonFileLock(path.join(path.dirname(file), 'history.json'), () => process.exit(0)));
            `);
            successor = [registry, history].map((file) => fs.readdirSync(`${file}.lock`));
        }
        return rename(from, to);
    });
    assert.throws(() => appendVisit(project, first.revision, visit(2), registry), /ENOENT|lock lost/);
    assert.deepEqual(readHistory(project, registry).snapshots, []);
    assert.deepEqual([registry, history].map((file) => fs.readdirSync(`${file}.lock`)), successor);
});

test('F20-R01 losing only the outer registry lock aborts the history replacement', (t) => {
    const { registry, history, project, visit } = fixture(t);
    const first = appendVisit(project, null, visit(1), registry);
    const before = fs.readFileSync(history);
    const sync = fs.fsyncSync;
    t.mock.method(fs, 'fsyncSync', (fd) => {
        sync(fd);
        fs.renameSync(`${registry}.lock`, `${registry}.displaced`);
    });
    assert.throws(() => clearConfirmedHistory(project, first.revision, registry), /lock lost/);
    assert.deepEqual(fs.readFileSync(history), before);
});

test('F20-R01 legacy empty locks age out but unknown owners and inconclusive probes stay busy', (t) => {
    const { registry } = fixture(t);
    const lock = `${registry}.lock`;
    fs.writeFileSync(lock, '');
    assert.throws(() => withJsonFileLock(registry, assert.fail), /busy/);
    age(registry);
    withJsonFileLock(registry, () => {
        age(registry);
        t.mock.method(process, 'kill', () => { throw Object.assign(new Error('denied'), { code: 'EPERM' }); });
        assert.throws(() => withJsonFileLock(registry, assert.fail), /busy/);
    });
    fs.mkdirSync(lock);
    age(registry);
    withJsonFileLock(registry, () => {});
    fs.writeFileSync(lock, 'unknown owner');
    age(registry);
    assert.throws(() => withJsonFileLock(registry, assert.fail), /busy/);
    assert.equal(fs.readFileSync(lock, 'utf8'), 'unknown owner');
});
