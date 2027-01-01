import assert from 'node:assert/strict';
import test from 'node:test';

import { compareSnapshots } from '../lib/compare-snapshots.js';
import { taskEvidence, visitSnapshot } from '../lib/project-history.js';
import { findTodos } from '../lib/todos.js';

const project = { id: 'one', path: 'tests/fixtures/hunt-project' };
const earlier = '2026-01-01T00:00:00.000Z';
const later = '2026-01-02T00:00:00.000Z';
const empty = {
    newlyObserved: 0, noLongerDetected: 0, completed: 0, reopened: 0,
    hidden: 0, restored: 0, uncertain: 0, unchanged: 0,
};

function visit(recordedAt, evidence) {
    return visitSnapshot({ action: 'cli-rescue', status: 'success', projectId: project.id, recordedAt }, evidence);
}

function snapshot(recordedAt, states = []) {
    const tasks = states.flatMap((state, index) => {
        const id = index.toString(16).padStart(64, '0');
        if (state === 'missing') return [];
        if (state === 'ambiguous') return Array(2).fill({ id, ambiguous: true });
        return [{ id, hidden: state === 'hidden', completed: state === 'completed' }];
    });
    return visit(recordedAt, taskEvidence({ project, traversalId: 'a'.repeat(64), tasks }));
}

test('F20.3 every unique lifecycle pair describes only the net observed change', () => {
    const states = ['missing', 'open', 'hidden', 'completed'];
    const expected = [
        [null, 'newlyObserved', 'newlyObserved', 'newlyObserved'],
        ['noLongerDetected', 'unchanged', 'hidden', 'completed'],
        ['noLongerDetected', 'restored', 'unchanged', 'completed'],
        ['noLongerDetected', 'reopened', 'hidden', 'unchanged'],
    ];
    for (const [i, before] of states.entries()) {
        for (const [j, after] of states.entries()) {
            const counts = { ...empty };
            if (expected[i][j]) counts[expected[i][j]]++;
            assert.deepEqual(compareSnapshots(snapshot(earlier, [before]), snapshot(later, [after])),
                { status: 'compared', counts }, `${before} to ${after}`);
        }
    }
});

test('F20.3 ambiguity on either side counts once per fingerprint and leaves other matches comparable', () => {
    const states = ['missing', 'open', 'hidden', 'completed', 'ambiguous'];
    const ambiguous = states.map(() => 'ambiguous');
    const before = snapshot(earlier, [...states, ...ambiguous, 'open', 'completed']);
    const after = snapshot(later, [...ambiguous, ...states, 'completed', 'open']);
    assert.deepEqual(compareSnapshots(before, after), {
        status: 'compared', counts: { ...empty, uncertain: 10, completed: 1, reopened: 1 },
    });
});

test('F20.3 changed identities stay separate even with equal totals and comparisons preserve inputs', () => {
    const before = snapshot(earlier, ['open', 'missing', 'open', 'hidden']);
    const after = snapshot(later, ['missing', 'open', 'open', 'hidden']);
    const original = structuredClone([before, after]);
    const expected = { status: 'compared', counts: { ...empty, newlyObserved: 1, noLongerDetected: 1, unchanged: 2 } };
    assert.deepEqual(compareSnapshots(before, after), expected);
    assert.deepEqual(compareSnapshots(before, after), expected);
    assert.deepEqual([before, after], original);
});

test('F20.3 missing, invalid, incompatible or unordered inputs never yield change counts', () => {
    const before = snapshot(earlier, ['open']);
    const after = snapshot(later);
    assert.deepEqual(compareSnapshots(null, after), { status: 'no-baseline' });
    assert.deepEqual(compareSnapshots(before, null), { status: 'invalid-snapshot' });
    assert.deepEqual(compareSnapshots(after, before), { status: 'out-of-order' });
    assert.deepEqual(compareSnapshots(before, before), { status: 'out-of-order' });
    for (const [change, status] of [
        [{ projectId: 'two' }, 'different-project'], [{ version: 2 }, 'unsupported-version'],
        [{ discoveryVersion: 2 }, 'unsupported-discovery'], [{ recordedAt: 'bad' }, 'invalid-snapshot'],
        [{ counts: {} }, 'invalid-snapshot'], [{ scopeId: 'invalid' }, 'invalid-snapshot'],
    ]) {
        assert.deepEqual(compareSnapshots({ ...before, ...change }, after), { status });
        assert.deepEqual(compareSnapshots(before, { ...after, ...change }), { status });
    }
    for (const coverage of ['partial', 'restricted', 'oversized', 'unadopted']) {
        assert.deepEqual(compareSnapshots(null, { coverage }), { status: coverage });
        assert.deepEqual(compareSnapshots({ coverage }, after), { status: coverage });
        assert.deepEqual(compareSnapshots(before, { ...after, coverage }), { status: coverage });
    }
});

test('F20.3 discovery distinguishes saved scope changes, temporary filters, partial scans and live state changes', async () => {
    const scan = async (options = {}) => (await findTodos(project.path, { project, history: true, ...options })).evidence;
    const saved = (include) => scan({ project: { ...project, taskFilters: { include, exclude: [] } } });
    const before = visit(earlier, await saved(['src/**', 'docs/**']));
    const reordered = visit(later, await saved(['docs/**', 'src/**']));
    assert.deepEqual(compareSnapshots(before, reordered), { status: 'compared', counts: { ...empty, unchanged: 3 } });
    assert.deepEqual(compareSnapshots(before, visit(later, await saved(['src/**']))), { status: 'scope-changed' });
    assert.deepEqual(compareSnapshots(before, await scan({ search: 'wire' })), { status: 'restricted' });
    assert.deepEqual(compareSnapshots(before, await scan({ maxFiles: 0 })), { status: 'partial' });
    const { todos, evidence } = await findTodos(project.path, { project, history: true });
    const [a, b] = todos.map(({ id, file, tag, line }) => ({ id, file, marker: tag, line }));
    const changed = await scan({ project: { ...project, hiddenTasks: [a], completedTasks: [{ ...b, completedAt: later }] } });
    assert.deepEqual(compareSnapshots(visit(earlier, evidence), visit(later, changed)), {
        status: 'compared', counts: { ...empty, hidden: 1, completed: 1, unchanged: 1 },
    });
});
