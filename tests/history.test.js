import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { denForgetAction } from '../commands/den.js';
import { appendVisit, clearConfirmedHistory, readHistory } from '../lib/history.js';
import { taskEvidence, visitSnapshot } from '../lib/project-history.js';
import { adoptProject, changeLifecycle, listProjects, removeConfirmedProject, updateProject } from '../lib/registry.js';
import { createReport, renderJson } from '../lib/reports.js';
import { withJsonFileLock } from '../lib/storage.js';
import { createTuiController } from '../lib/ui/controller.js';

function profile(t) {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'catnip-history-store-')));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const registry = path.join(root, 'registry.json');
    const history = path.join(root, 'history.json');
    const project = {
        id: 'legacy', name: 'app', path: path.join(root, 'app'), lifecycle: 'paused', tags: ['web'],
        priority: 'normal', notes: [{ id: 'n', text: 'personal note' }], summary: { taskCounts: 4 },
    };
    fs.mkdirSync(project.path);
    fs.writeFileSync(path.join(project.path, 'app.js'), '// TODO keep source');
    const other = { ...project, id: 'other', path: path.join(root, 'missing') };
    fs.writeFileSync(registry, JSON.stringify({ schemaVersion: 1, projects: [project, other] }));
    return { root, registry, history, project, other };
}

function visit(project, day = 1, tasks = []) {
    const recordedAt = new Date(Date.UTC(2026, 0, day)).toISOString();
    return visitSnapshot({ action: 'cli-rescue', status: 'success', projectId: project.id, recordedAt },
        taskEvidence({ project, traversalId: 'a'.repeat(64), tasks }));
}

test('F20.2 legacy reads are lazy, retention is per project and confirmed clearing preserves other data', (t) => {
    const { root, registry, history, project, other } = profile(t);
    const settings = path.join(root, 'settings.json');
    fs.writeFileSync(settings, '{"color":"never"}');
    const before = fs.readFileSync(registry);
    let entry = readHistory(project, registry);
    assert.deepEqual(entry, { id: project.id, revision: null, snapshots: [] });
    assert.equal(fs.existsSync(history), false);
    const missing = appendVisit(other, null, visit(other), registry);
    for (let day = 1; day <= 11; day++) {
        entry = appendVisit(project, entry.revision, visit(project, day), registry);
        assert.equal(entry.snapshots.length, Math.min(day, 10));
    }
    assert.deepEqual(readHistory(project, registry).snapshots, Array.from({ length: 10 }, (_, i) => visit(project, i + 2)));
    assert.deepEqual(fs.readFileSync(registry), before);
    assert.doesNotMatch(fs.readFileSync(history, 'utf8'), /personal note|app.js|taskCounts|keep source/);
    const cleared = clearConfirmedHistory(project, entry.revision, registry);
    assert.deepEqual(cleared.snapshots, []);
    assert.deepEqual(readHistory(project, registry), cleared);
    assert.deepEqual(readHistory(other, registry), missing);
    assert.deepEqual(fs.readFileSync(registry), before);
    assert.equal(fs.readFileSync(settings, 'utf8'), '{"color":"never"}');
    assert.equal(fs.readFileSync(path.join(project.path, 'app.js'), 'utf8'), '// TODO keep source');
});

test('F20.2 F17 and F19 profiles retain their registry bytes and Den output across history writes', (t) => {
    const { registry, history, project } = profile(t);
    const rule = { id: 'b'.repeat(64), file: 'app.js', marker: 'TODO', line: 1 };
    const den = () => renderJson(createReport('den', { projects: listProjects({}, registry) }));
    const f17 = { taskFilters: { include: ['*.js'], exclude: [] }, hiddenTasks: [rule] };
    const f19 = {
        completedTasks: [{ ...rule, id: 'c'.repeat(64), completedAt: visit(project).recordedAt }],
        summary: { completionAware: true, taskCounts: 1 },
    };
    let revision = null;
    for (const [index, changes] of [f17, f19].entries()) {
        const current = updateProject(project.id, changes, registry);
        const before = fs.readFileSync(registry);
        const output = den();
        const entry = appendVisit(current, revision, visit(current, index + 1), registry);
        assert.deepEqual(fs.readFileSync(registry), before);
        assert.equal(den(), output);
        assert.equal(entry.snapshots.length, index + 1);
        revision = entry.revision;
    }
    const before = fs.readFileSync(history);
    const older = updateProject(project.id, { summary: { taskCounts: 2 } }, registry);
    assert.equal(readHistory(older, registry).revision, revision);
    assert.deepEqual(fs.readFileSync(history), before);
});

test('F20.2 a separate process sees the last commit and cannot clear under a held lock', (t) => {
    const { registry, history, project } = profile(t);
    const entry = appendVisit(project, null, visit(project), registry);
    const script = `
        import assert from 'node:assert/strict';
        import { readHistory, clearConfirmedHistory } from './lib/history.js';
        const [file, raw, revision] = process.argv.slice(1);
        const expected = JSON.parse(raw);
        assert.equal(readHistory(expected, file).revision, revision);
        assert.throws(() => clearConfirmedHistory(expected, revision, file), /busy/);
    `;
    withJsonFileLock(history, () => {
        const result = spawnSync(process.execPath, ['--input-type=module', '-e', script, registry, JSON.stringify(project), entry.revision],
            { encoding: 'utf8', timeout: 10000, windowsHide: true });
        assert.equal(result.status, 0, result.stderr);
    });
    assert.deepEqual(readHistory(project, registry), entry);
});

test('F20.2 maximum-size snapshots fit the ten-visit budget without truncation', (t) => {
    const { registry, history, project } = profile(t);
    const tasks = Array.from({ length: 10000 }, (_, i) => ({ id: i.toString(16).padStart(64, '0') }));
    let revision = null;
    for (let day = 1; day <= 10; day++) {
        revision = appendVisit(project, revision, visit(project, day, tasks), registry).revision;
    }
    const { snapshots } = readHistory(project, registry);
    assert.equal(snapshots.length, 10);
    assert.ok(snapshots.every((snapshot) => snapshot.ids.open.length === 10000));
    t.diagnostic(`Ten visits of 10,000 tasks occupy ${fs.statSync(history).size} bytes.`);
});

test('F20.2 both locks, stale revisions, late visits and changed registry state protect newer data', (t) => {
    const { registry, history, project, other } = profile(t);
    const first = appendVisit(project, null, visit(project), registry);
    const append = () => appendVisit(project, first.revision, visit(project, 2), registry);
    for (const file of [registry, history]) {
        withJsonFileLock(file, () => {
            assert.throws(append, /busy/);
            assert.throws(() => clearConfirmedHistory(project, first.revision, registry), /busy/);
            assert.deepEqual(readHistory(project, registry), first);
        });
    }
    assert.throws(() => appendVisit(project, first.revision, visit(other), registry), /Invalid/);
    assert.throws(() => appendVisit(project, first.revision, visit(project), registry), /newer/);
    updateProject(project.id, { tags: ['updated'] }, registry);
    const second = append();
    assert.throws(append, /History changed/);
    assert.throws(() => clearConfirmedHistory(project, first.revision, registry), /History changed/);
    const cleared = clearConfirmedHistory(project, second.revision, registry);
    assert.throws(() => appendVisit(project, null, visit(project, 3), registry), /History changed/);
    assert.throws(() => appendVisit(project, second.revision, visit(project, 3), registry), /History changed/);
    for (const changes of [{ taskFilters: { include: ['src/**'], exclude: [] } }, { hiddenTasks: [] },
        { completedTasks: [] }, { path: other.path }]) {
        updateProject(project.id, { ...project, taskFilters: undefined, hiddenTasks: undefined, completedTasks: undefined, ...changes }, registry);
        assert.throws(() => appendVisit(project, cleared.revision, visit(project, 3), registry), /Project or filters changed/);
        assert.throws(() => clearConfirmedHistory(project, cleared.revision, registry), /Project or filters changed/);
    }
    assert.deepEqual(JSON.parse(fs.readFileSync(history)).projects, [cleared]);
});

test('F20.2 archive retains visits, forget removes only its UUID and re-adoption starts empty', (t) => {
    const { registry, history, project, other } = profile(t);
    const entry = appendVisit(project, null, visit(project), registry);
    const kept = appendVisit(other, null, visit(other), registry);
    const [archived] = changeLifecycle(project, 'archived', registry);
    assert.deepEqual(readHistory(archived, registry), entry);
    assert.throws(() => removeConfirmedProject(project, registry), /changed/);
    assert.deepEqual(readHistory(archived, registry), entry);
    removeConfirmedProject(archived, registry);
    assert.deepEqual(JSON.parse(fs.readFileSync(history)).projects, [kept]);
    const adopted = adoptProject(project.path, {}, registry);
    assert.deepEqual(readHistory(adopted, registry).snapshots, []);
    assert.throws(() => appendVisit(project, entry.revision, visit(project, 2), registry), /changed/);
});

test('F20.2 interrupted cleanup and earlier CLI removals leave isolated orphans until the next write', (t) => {
    const { registry, history, project, other } = profile(t);
    appendVisit(project, null, visit(project), registry);
    appendVisit(other, null, visit(other), registry);
    const warnings = [];
    withJsonFileLock(history, () => removeConfirmedProject(project, registry, (message) => warnings.push(message)));
    assert.match(warnings[0], /cleanup is pending/);
    assert.deepEqual(listProjects({}, registry), [other]);
    fs.writeFileSync(registry, JSON.stringify({ schemaVersion: 1, projects: [] }));
    const adopted = adoptProject(project.path, {}, registry);
    assert.equal(readHistory(adopted, registry).revision, null);
    const entry = appendVisit(adopted, null, visit(adopted), registry);
    assert.deepEqual(JSON.parse(fs.readFileSync(history)).projects, [entry]);
});

test('F20.2 corrupt, incompatible or conflicting history survives reads, appends and clears byte for byte', (t) => {
    const { registry, history, project } = profile(t);
    const entry = appendVisit(project, null, visit(project), registry);
    const backup = fs.readFileSync(history);
    const encode = (...projects) => JSON.stringify({ schemaVersion: 1, projects });
    for (const bytes of ['{', '{"schemaVersion":2,"projects":[]}', encode(entry, entry),
        encode({ ...entry, id: 'wrong' }), encode({ ...entry, snapshots: [visit(project, 2), visit(project)] }),
        encode({ ...entry, snapshots: [{ ...visit(project), text: 'private' }] }),
        encode({ ...entry, snapshots: Array.from({ length: 11 }, (_, i) => visit(project, i + 1)) })]) {
        fs.writeFileSync(history, bytes);
        assert.throws(() => readHistory(project, registry), /preserved/);
        assert.throws(() => appendVisit(project, entry.revision, visit(project, 2), registry), /preserved/);
        assert.throws(() => clearConfirmedHistory(project, entry.revision, registry), /preserved/);
        assert.equal(fs.readFileSync(history, 'utf8'), bytes);
        assert.deepEqual(listProjects({}, registry)[0], project);
    }
    fs.writeFileSync(history, backup);
    assert.deepEqual(readHistory(project, registry), entry);
    fs.writeFileSync(registry, '{');
    assert.throws(() => clearConfirmedHistory(project, entry.revision, registry), /registry/);
    assert.deepEqual(fs.readFileSync(history), backup);
});

test('F20.2 CLI and dashboard report successful removal with pending cleanup for unreadable history', async (t) => {
    const { registry, history, project, other } = profile(t);
    fs.writeFileSync(history, '{');
    const warnings = [];
    t.mock.method(console, 'error', (message) => warnings.push(message));
    t.mock.method(console, 'log', () => {});
    assert.deepEqual(await denForgetAction(other.id, { registryPath: registry, yes: true }), other);
    assert.match(warnings[0], /cleanup is pending/);
    const controller = createTuiController({
        listProjects: () => listProjects({}, registry),
        loadProjectReport: () => ({ command: 'rescue', data: { tasks: { items: [] } } }),
        removeConfirmedProject: (entry, file, warn) => removeConfirmedProject(entry, registry, warn),
    });
    await controller.loadLibrary();
    await controller.openSelected();
    controller.showManage();
    controller.moveManage(1);
    controller.selectManage();
    controller.moveManage(1);
    controller.selectManage();
    assert.match(controller.getState().libraryMessage, /Removed app.*cleanup is pending/);
    assert.deepEqual(listProjects({}, registry), []);
    assert.equal(fs.readFileSync(history, 'utf8'), '{');
    assert.equal(fs.readFileSync(path.join(project.path, 'app.js'), 'utf8'), '// TODO keep source');
});

test('F20.2 failed atomic replacement preserves prior bytes, releases locks and allows retry', (t) => {
    const { root, registry, history, project } = profile(t);
    const entry = appendVisit(project, null, visit(project), registry);
    const before = fs.readFileSync(history);
    const files = fs.readdirSync(root);
    const original = fs.renameSync;
    const rename = t.mock.method(fs, 'renameSync', (from, to) => {
        if (to === history) throw Object.assign(new Error('denied'), { code: 'EPERM' });
        return original(from, to);
    });
    assert.throws(() => clearConfirmedHistory(project, entry.revision, registry), /denied/);
    rename.mock.restore();
    assert.deepEqual(fs.readFileSync(history), before);
    assert.deepEqual(fs.readdirSync(root), files);
    assert.deepEqual(clearConfirmedHistory(project, entry.revision, registry).snapshots, []);
});
