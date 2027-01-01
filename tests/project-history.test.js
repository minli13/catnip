import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { taskEvidence, validSnapshot, visitSnapshot } from '../lib/project-history.js';
import { buildRescueReport } from '../lib/rescue.js';
import { findTodos } from '../lib/todos.js';

const project = { id: 'one', path: path.resolve('tests/fixtures/hunt-project') };
const visit = { action: 'cli-rescue', status: 'success', projectId: project.id, recordedAt: '2026-12-31T01:00:00.000Z' };
const scan = (options = {}) => findTodos(project.path, { project, history: true, ...options });

test('F20.1 only successful explicit Rescue visits for the same adopted project qualify', async () => {
    const { evidence } = await scan();
    for (const action of ['cli-rescue', 'welcome-rescue', 'dashboard-rescue']) {
        assert.ok(validSnapshot(visitSnapshot({ ...visit, action }, evidence)));
    }
    for (const changes of [
        ...['overview', 'refresh', 'stats', 'hunt', 'history', 'note', 'complete', 'editor', undefined].map((action) => ({ action })),
        { status: 'cancelled' }, { status: 'failed' }, { status: 'superseded' }, { status: undefined },
        { json: true }, { export: 'markdown' }, { output: 'report.md' }, { projectId: 'two' }, { recordedAt: 'invalid' },
    ]) assert.equal(visitSnapshot({ ...visit, ...changes }, evidence), null);
    assert.equal((await scan({ project: null })).evidence.coverage, 'unadopted');
    assert.equal((await scan({ history: false })).evidence, undefined);
});

test('F20.1 temporary scopes and incomplete discovery produce no baseline or private details', async () => {
    for (const options of [
        { include: ['src/**'] }, { exclude: ['docs/**'] }, { allTasks: true }, { search: 'wire' },
        { assignee: 'mandy' }, { filterMarker: 'TODO' }, { marker: 'CUSTOM' },
    ]) {
        const { evidence } = await scan(options);
        assert.deepEqual(evidence, { coverage: 'restricted' });
        assert.equal(visitSnapshot(visit, evidence), null);
    }
    for (const options of [{ maxFiles: 0 }, { project: { ...project, hiddenTasks: [{}] } }]) {
        const { evidence } = await scan(options);
        assert.deepEqual(evidence, { coverage: 'partial' });
        assert.equal(visitSnapshot(visit, evidence), null);
    }
});

test('F20.1 saved scope is order independent and live F19 states use discovery IDs', async () => {
    const savedScan = (include) => scan({ project: { ...project, taskFilters: { include, exclude: [] } } });
    const first = await savedScan(['src/**', 'docs/**']);
    assert.deepEqual(first.evidence, (await savedScan(['docs/**', 'src/**'])).evidence);
    const src = await savedScan(['src/**']);
    assert.notEqual(first.evidence.scopeId, src.evidence.scopeId);
    assert.equal(src.evidence.counts.open, 2);
    const [a, b] = src.todos.map(({ id, file, tag, line }) => ({ id, file, marker: tag, line }));
    const { evidence } = await scan({ project: {
        ...project, hiddenTasks: [a], completedTasks: [{ ...b, completedAt: visit.recordedAt }],
    } });
    assert.deepEqual(evidence.ids.hidden, [a.id]);
    assert.deepEqual(evidence.ids.completed, [b.id]);
    const stale = await scan({ project: { ...project, hiddenTasks: [{ ...a, id: '0'.repeat(64) }] } });
    assert.ok(stale.warnings.some((warning) => warning.includes('stale')));
    assert.deepEqual(stale.evidence, (await scan()).evidence);
    assert.equal(evidence.scopeId, (await scan()).evidence.scopeId);
    assert.doesNotMatch(JSON.stringify(evidence), /wire|parser|app.js|docs|TODO|FIXME/);
});

test('F20.1 canonical evidence validates versions, counts, disjoint states, duplicates and limits', () => {
    const a = { id: 'a'.repeat(64) };
    const b = { id: 'b'.repeat(64) };
    const c = { id: 'c'.repeat(64), ambiguous: true };
    const build = (tasks) => taskEvidence({ project, traversalId: 'd'.repeat(64), tasks });
    const evidence = build([b, c, a, c]);
    assert.deepEqual(evidence, build([c, a, c, b]));
    const snapshot = visitSnapshot(visit, evidence);
    assert.equal(snapshot.counts.open, 4);
    assert.deepEqual(snapshot.ids.ambiguous, [c.id, c.id]);
    assert.ok(validSnapshot(JSON.parse(JSON.stringify(snapshot))));
    assert.ok(validSnapshot(visitSnapshot(visit, build([]))));
    for (const change of [
        { version: 2 }, { discoveryVersion: 2 }, { coverage: 'partial' }, { scopeId: 'bad' }, { text: 'private' },
        { counts: { ...snapshot.counts, open: 3 } }, { ids: { ...snapshot.ids, open: [a.id, a.id] } },
        { ids: { ...snapshot.ids, open: [b.id, a.id] } }, { ids: { ...snapshot.ids, ambiguous: [a.id, a.id] } },
        { ids: { ...snapshot.ids, ambiguous: [a.id, c.id] } }, { ids: { ...snapshot.ids, open: ['bad', b.id] } },
    ]) assert.equal(validSnapshot({ ...snapshot, ...change }), false);
    assert.ok(visitSnapshot(visit, build(Array(10000).fill(c))));
    assert.deepEqual(build(Array(10001).fill(c)), { coverage: 'oversized' });
});

test('F20.1 Rescue separates manifest warnings from discovery, protects output and leaves files untouched', async (t) => {
    const root = await realpath(await mkdtemp(path.join(tmpdir(), 'catnip-history-')));
    t.after(() => rm(root, { recursive: true, force: true }));
    const registryPath = path.join(root, 'registry.json');
    const entry = { ...project, path: root, name: 'demo', lifecycle: 'paused', priority: 'normal', tags: [], notes: [] };
    const registry = JSON.stringify({ schemaVersion: 1, projects: [entry] });
    const source = '// TODO private detail\n'.repeat(2);
    await writeFile(registryPath, registry);
    await writeFile(path.join(root, 'app.js'), source);
    await writeFile(path.join(root, 'package.json'), '{');
    const rescue = () => buildRescueReport(root, { registryPath, history: true });
    const report = await rescue();
    assert.equal(report.partial, true);
    assert.ok(report.warnings.some((warning) => warning.includes('package.json')));
    assert.equal(report.evidence.ids.ambiguous.length, 2);
    assert.ok(visitSnapshot(visit, report.evidence));
    assert.doesNotMatch(JSON.stringify(report), /"evidence"|"scopeId"/);
    assert.doesNotMatch(JSON.stringify(report.evidence), /private detail|app.js|package.json/);
    assert.deepEqual((await readdir(root)).sort(), ['app.js', 'package.json', 'registry.json']);
    assert.equal(await readFile(registryPath, 'utf8'), registry);
    assert.equal(await readFile(path.join(root, 'app.js'), 'utf8'), source);
    await writeFile(path.join(root, '.gitignore'), 'app.js\n');
    const ignored = await rescue();
    assert.notEqual(ignored.evidence.scopeId, report.evidence.scopeId);
    assert.equal(ignored.evidence.counts.open, 0);
});
