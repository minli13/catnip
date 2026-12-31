import assert from 'node:assert/strict';
import test from 'node:test';

import { taskId } from '../lib/task-visibility.js';
import { resolveTaskStates, transitionTask } from '../lib/task-lifecycle.js';

function task(changes = {}, project = 'one') {
    const todo = { file: 'src/app.js', tag: 'TODO', text: 'fix input', assignee: 'mandy', line: 3, ...changes };
    return Object.freeze({ ...todo, id: taskId({ id: project }, todo, todo.assignee) });
}

const original = task();
const { id, file, tag: marker, line } = original;
const record = Object.freeze({ id, file, marker, line });

test('F19.1 preserves F17 identity across line and whitespace changes', () => {
    assert.equal(id, 'f8cb81da5161a469118860c525b175ad235ffe760b5b96562b5777392910fa6b');
    assert.equal(task({ line: 42, text: '  fix\t input ' }).id, id);
    assert.equal(task({ assignee: undefined, ref: 'mandy' }).id, id);
    assert.notEqual(task({}, 'two').id, id);
});

test('F19.1 edits and renames leave the new task open and the old completion stale', () => {
    for (const changes of [{ file: 'app.js' }, { tag: 'BUG' }, { text: 'fix inputs' }, { assignee: 'sam' }]) {
        const edited = task(changes);
        const states = resolveTaskStates([edited], [], [record], ['TODO', 'BUG']);
        assert.equal(states.get(edited.id).state, 'open');
        assert.equal(states.get(id).match, 'stale');
    }
});

test('F19.1 missing and inactive completions can reopen or match again on return', () => {
    for (const [markers, match] of [[[], 'inactive marker'], [['TODO'], 'stale']]) {
        const entry = resolveTaskStates([], [], [record], markers).get(id);
        assert.deepEqual(entry, { state: 'completed', match });
        assert.equal(transitionTask(entry, 'reopen'), 'open');
    }
    const moved = task({ line: 27 });
    assert.deepEqual(resolveTaskStates([moved], [], [record], ['TODO']).get(id),
        { state: 'completed', match: 'unique', task: moved });
});

test('F19.1 inconsistent file or marker hints cannot suppress a live task', () => {
    for (const changes of [{ file: 'other.js' }, { marker: 'BUG' }]) {
        const states = resolveTaskStates([original], [], [{ ...record, ...changes }], ['TODO', 'BUG']);
        assert.deepEqual(states.get(id), { state: 'completed', match: 'stale' });
    }
});

test('F19.1 duplicate discoveries never select a task, even with a saved completion', () => {
    const tasks = [original, task({ line: 6 })];
    const open = resolveTaskStates(tasks, [], [], ['TODO']).get(id);
    assert.throws(() => transitionTask(open, 'complete'), /unique/);
    assert.throws(() => transitionTask(open, 'hide'), /unique/);
    const saved = resolveTaskStates(tasks, [], [record], ['TODO']).get(id);
    assert.deepEqual(saved, { state: 'completed', match: 'ambiguous' });
    assert.equal(transitionTask(saved, 'reopen'), 'open');
    assert.throws(() => transitionTask(undefined, 'complete'), /not found/);
});

test('F19.1 only open tasks can be hidden or completed and both actions reverse to open', () => {
    const cases = [
        [[], [], 'open', { hide: 'hidden', complete: 'completed' }],
        [[record], [], 'hidden', { restore: 'open' }],
        [[], [record], 'completed', { reopen: 'open' }],
    ];
    for (const [hidden, completed, state, allowed] of cases) {
        const entry = resolveTaskStates([original], hidden, completed, ['TODO']).get(id);
        assert.equal(entry.state, state);
        for (const action of ['hide', 'restore', 'complete', 'reopen']) {
            if (allowed[action]) assert.equal(transitionTask(entry, action), allowed[action]);
            else assert.throws(() => transitionTask(entry, action));
        }
    }
    assert.throws(() => resolveTaskStates([original], [record], [record], ['TODO']), /conflict/i);
});
