import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { renderToString } from 'ink';

import { statsAction } from '../commands/stats.js';
import { createProgram } from '../lib/cli.js';
import { changeFilters, saveScanSummary } from '../lib/project-filters.js';
import { adoptProject, changeLifecycle, forgetProject, resolveProject, updateProject } from '../lib/registry.js';
import { buildRescueReport } from '../lib/rescue.js';
import { withJsonFileLock } from '../lib/storage.js';
import { findTodos, hideTask } from '../lib/todos.js';
import { restoreTask } from '../lib/task-visibility.js';
import { completeTask, reopenTask } from '../lib/task-completion.js';
import { createTuiController } from '../lib/ui/controller.js';
import { handleTuiInput, ProjectOverview, RescueScreen, TasksScreen } from '../lib/ui/app.js';
import { createTheme } from '../lib/ui/theme.js';

async function fixture(t) {
    const root = await realpath(await mkdtemp(path.join(tmpdir(), 'catnip-rules-')));
    t.after(() => rm(root, { recursive: true, force: true }));
    const registryPath = path.join(root, 'registry.json');
    const directory = path.join(root, 'app');
    await cp('tests/fixtures/hunt-project', directory, { recursive: true });
    const project = {
        id: 'one', name: 'demo', path: directory, lifecycle: 'paused', favorite: true, priority: 'high',
        tags: ['web'], adoptedAt: '2026-01-01T00:00:00Z', notes: [{ id: 'n', text: 'keep', createdAt: '2026-01-01T00:00:00Z' }],
        summary: { taskCounts: 3, scannedAt: '2026-01-01T00:00:00Z', activityClass: 'idle' },
    };
    await writeFile(registryPath, JSON.stringify({ schemaVersion: 1, projects: [project] }));
    const output = [];
    t.mock.method(console, 'log', (line) => output.push(line));
    const cli = async (...args) => {
        output.length = 0;
        const program = createProgram({ settingsReader: () => ({ color: 'auto', animation: 'auto' }) });
        let command = program.commands.find((item) => item.name() === args[0]);
        if (['filters', 'tasks'].includes(args[0])) command = command.commands.find((item) => item.name() === args[1]);
        command.setOptionValue('registryPath', registryPath);
        if (args[0] === 'stats') command.setOptionValue('settingsPath', path.join(root, 'settings.json'));
        await program.parseAsync(['node', 'catnip', ...args]);
        return output.join('\n');
    };
    return { root, project, registryPath, cli, current: () => resolveProject('one', registryPath) };
}

test('F19.6 an earlier client refresh cannot reinstate completed tasks in cached totals', async (t) => {
    const { project, registryPath, cli, current } = await fixture(t);
    const { todos } = await findTodos(project.path, { project, showIds: true });
    const saved = await completeTask(project, todos[0].id, registryPath);
    // v1.2.0 preserves the project entry but replaces the summary with a visibility-only count.
    saveScanSummary(saved, project.summary, registryPath);
    const before = await readFile(registryPath);
    const cached = JSON.parse(await cli('stats', '--json'));
    assert.equal(cached.partial, true);
    assert.equal(cached.data.tasks, 0);
    assert.match(cached.warnings.join(' '), /stats --refresh/);
    assert.deepEqual(await readFile(registryPath), before);
    assert.equal(JSON.parse(await cli('stats', '--refresh', '--json')).data.tasks, 2);
    assert.equal(JSON.parse(await cli('stats', '--json')).data.tasks, 2);
    assert.doesNotMatch(await cli('den', '--json'), /completionAware|completedTasks/);
    reopenTask(current(), todos[0].id, registryPath);
    assert.equal(JSON.parse(await cli('stats', '--refresh', '--json')).data.tasks, 3);
    assert.equal(Object.hasOwn(current().summary, 'completionAware'), false);
});

test('F19.4 Hunt, Rescue exports and stats agree on open, hidden and completed tasks', async (t) => {
    const { project, registryPath, current, cli } = await fixture(t);
    const { todos } = await findTodos(project.path, { project, showIds: true });
    const id = todos.find((task) => task.tag === 'FIXME').id;
    await cli('tasks', 'complete', 'one', id);
    await cli('tasks', 'hide', 'one', todos.find((task) => task.tag === 'TODO').id);
    const before = await readFile(registryPath);
    const hunt = await cli('hunt', project.path, '--all-tasks', '--group-by', 'file');
    assert.match(hunt, /1 visible · 1 hidden · 1 completed/);
    assert.doesNotMatch(hunt, /handle empty input|wire the parser/);
    const preview = await cli('hunt', project.path, '--show-completed', '--show-hidden');
    assert.match(preview, /Hidden tasks \(1\).*wire the parser.*Completed tasks \(1\).*handle empty input/s);
    assert.ok(preview.includes(id));
    assert.match(preview, /0 FIXME/);
    const report = JSON.parse(await cli('rescue', 'one', '--json'));
    assert.equal(report.data.tasks.count, 1);
    assert.equal(report.data.tasks.hiddenCount, 1);
    assert.equal(report.data.tasks.completedCount, 1);
    assert.match(report.data.nextStep, /HACK/);
    for (const output of [JSON.stringify(report), await cli('rescue', 'one'), await cli('rescue', 'one', '--export', 'markdown')]) {
        assert.doesNotMatch(output, /handle empty input|wire the parser|completedAt/);
        assert.ok(!output.includes(id));
        if (!output.startsWith('{')) assert.match(output, /1 visible · 1 hidden · 1 completed/);
    }
    assert.deepEqual(await readFile(registryPath), before);
    assert.equal(JSON.parse(await cli('stats', '--refresh', '--json')).data.tasks, 1);
    assert.equal(current().summary.taskCounts, 1);
    await cli('tasks', 'reopen', 'one', id);
    assert.equal(JSON.parse(await cli('stats', '--refresh', '--json')).data.tasks, 2);
    const reopened = JSON.parse(await cli('rescue', 'one', '--json'));
    assert.equal(reopened.data.tasks.completedCount, undefined);
    assert.match(reopened.data.nextStep, /handle empty input/);
});

test('F19.4 completed previews respect filters without changing eligible totals or saved counts', async (t) => {
    const { project, registryPath, current, cli } = await fixture(t);
    await writeFile(path.join(project.path, 'src', 'app.js'), '// FIXME(mandy): handle input');
    const { todos } = await findTodos(project.path, { project, showIds: true });
    const id = todos.find((task) => task.tag === 'FIXME').id;
    await cli('tasks', 'complete', 'one', id);
    changeFilters(current(), 'add', { exclude: 'src/**' }, registryPath);
    const preview = (...args) => cli('hunt', project.path, '--show-completed', ...args);
    assert.match(await preview(), /Completed tasks \(0\)/);
    assert.match(await preview('--include', 'src/**', '--assignee', 'mandy', '--search', 'input'), /Completed tasks \(1\).*handle input/s);
    for (const args of [['--assignee', 'other'], ['--search', 'missing'], ['--filter-marker', 'TODO']]) {
        assert.doesNotMatch(await preview('--all-tasks', ...args), /handle input/);
    }
    const report = JSON.parse(await cli('rescue', 'one', '--search', 'input', '--json'));
    assert.equal(report.data.tasks.pathFilters.total, 1);
    assert.equal(report.data.tasks.search.total, 1);
    assert.equal(report.data.tasks.count, 0);
    assert.equal(report.data.tasks.completedCount, 1);
    assert.equal(current().summary.taskCounts, null);
    await assert.rejects(findTodos(project.path, { project: null, showCompleted: true }), /Adopt/);
});

test('F19.4 missing, ambiguous and malformed completions never suppress unrelated tasks', async (t) => {
    const { project, registryPath, cli } = await fixture(t);
    const source = path.join(project.path, 'src', 'app.js');
    const scan = () => findTodos(project.path, { registryPath, showIds: true, showCompleted: true });
    for (const task of (await scan()).todos) await cli('tasks', 'complete', 'one', task.id);
    assert.match(await cli('hunt', project.path), /0 visible · 3 completed/);
    assert.equal(JSON.parse(await cli('stats', '--refresh', '--json')).data.tasks, 0);
    const report = JSON.parse(await cli('rescue', 'one', '--json'));
    assert.deepEqual(report.data.tasks.items, []);
    assert.doesNotMatch(report.data.nextStep, /Start with/);
    await writeFile(source, '// FIXME handle empty input\n// FIXME handle empty input');
    const duplicate = await scan();
    assert.equal(duplicate.todos.length, 2);
    assert.ok(duplicate.todos.every((task) => task.ambiguous));
    assert.equal(duplicate.completedCount, 1);
    assert.match(duplicate.warnings.join(' '), /Completion is ambiguous/);
    assert.match(duplicate.warnings.join(' '), /Completion is stale/);
    await writeFile(source, '\n// FIXME handle empty input');
    assert.equal((await scan()).completedCount, 2);
    updateProject('one', { completedTasks: [{ id: 'bad' }] }, registryPath);
    const broken = await scan();
    assert.equal(broken.todos.length, 2);
    assert.match(broken.warnings.join(' '), /Invalid completed/);
});

test('F19.3 complete, list and reopen across CLI invocations despite saved paths and missing source', async (t) => {
    const { project, registryPath, current, cli } = await fixture(t);
    const source = path.join(project.path, 'src', 'app.js');
    const before = await readFile(source);
    const hunt = await cli('hunt', project.path, '--show-ids');
    const id = hunt.match(/\[([a-f0-9]{64})\].*handle empty input/)[1];
    changeFilters(project, 'add', { exclude: 'src/**' }, registryPath);
    assert.match(await cli('tasks', 'complete', 'demo', id), /Task completed/);
    assert.deepEqual(await readFile(source), before);
    const saved = await readFile(registryPath);
    await writeFile(source, '\n' + before);
    const list = await cli('tasks', 'completed', 'one');
    assert.ok(list.includes(id) && list.includes(current().completedTasks[0].completedAt));
    assert.match(list, /completed .*src\/app.js:3 FIXME.*handle empty input/);
    await writeFile(source, '// FIXME handle empty input\n// FIXME handle empty input');
    assert.match(await cli('tasks', 'completed', 'demo'), /ambiguous .*src\/app.js:2/);
    await writeFile(source, '// FIXME changed');
    const stale = await cli('tasks', 'completed', 'one');
    assert.match(stale, /stale .*src\/app.js:2/);
    assert.doesNotMatch(stale, /changed|handle empty input/);
    assert.deepEqual(await readFile(registryPath), saved);
    assert.match(await cli('tasks', 'reopen', 'one', id), /Task reopened/);
    assert.match(await cli('tasks', 'completed', 'demo'), /No completed tasks/);
    assert.deepEqual(current().taskFilters.exclude, ['src/**']);
});

test('F19.3 custom markers can be inactive and rejected commands preserve registry bytes', async (t) => {
    const { project, registryPath, cli } = await fixture(t);
    await writeFile(path.join(project.path, 'src', 'app.js'), '// REVIEW: example');
    const hunt = await cli('hunt', project.path, '--show-ids', '--marker', 'REVIEW', '--filter-marker', 'REVIEW');
    const id = hunt.match(/\[([a-f0-9]{64})\].*example/)[1];
    await cli('tasks', 'complete', 'one', id, '--marker', 'REVIEW');
    assert.match(await cli('tasks', 'completed', 'one'), /inactive marker/);
    assert.match(await cli('tasks', 'completed', 'one', '--marker', 'OTHER', '--marker', 'review'), /completed .*example/);
    const before = await readFile(registryPath);
    const previous = process.exitCode;
    t.after(() => { process.exitCode = previous; });
    const errors = t.mock.method(console, 'error', () => {});
    for (const args of [['complete', 'one', id], ['reopen', 'one', id.slice(0, 8)], ['completed', 'missing']]) {
        process.exitCode = previous;
        assert.equal(await cli('tasks', ...args), '');
        assert.equal(process.exitCode, 2);
        assert.deepEqual(await readFile(registryPath), before);
    }
    assert.match(errors.mock.calls[0].arguments[0], /Reopen/);
});

test('F19.2 schema-v1 completion survives reload, archive and unrelated edits without storing text', async (t) => {
    const { project, registryPath, current, cli } = await fixture(t);
    const source = path.join(project.path, 'src', 'app.js');
    const before = await readFile(source);
    const { todos } = await findTodos(project.path, { project, showIds: true });
    const { id } = todos.find((task) => task.tag === 'FIXME');
    const hidden = await hideTask(project, todos.find((task) => task.tag === 'TODO').id, registryPath);
    const expected = changeFilters(hidden, 'add', { exclude: 'src/**' }, registryPath);
    saveScanSummary(expected, project.summary, registryPath);
    updateProject('one', { notes: [{ id: 'n2', text: 'new' }] }, registryPath);
    const prior = current();
    await completeTask(expected, id, registryPath);
    const saved = current();
    const [{ completedAt }] = saved.completedTasks;
    assert.equal(new Date(completedAt).toISOString(), completedAt);
    assert.deepEqual(saved, {
        ...prior, summary: { ...prior.summary, scannedAt: null, taskCounts: null },
        completedTasks: [{ id, file: 'src/app.js', marker: 'FIXME', line: 2, completedAt }],
    });
    const raw = await readFile(registryPath, 'utf8');
    assert.equal(JSON.parse(raw).schemaVersion, 1);
    assert.doesNotMatch(raw, /handle empty input/);
    assert.doesNotMatch(await cli('den', '--json'), /completedTasks|completedAt/);
    assert.deepEqual(await readFile(source), before);
    changeLifecycle(saved, 'archived', registryPath);
    assert.deepEqual(current().completedTasks, saved.completedTasks);
    saveScanSummary(current(), project.summary, registryPath);
    await writeFile(source, '// task removed by fixture');
    reopenTask(current(), id, registryPath);
    assert.equal(Object.hasOwn(current(), 'completedTasks'), false);
    assert.deepEqual(current().summary, saved.summary);
    assert.deepEqual(current().hiddenTasks, hidden.hiddenTasks);
});

test('F19.2 rejects stale snapshots, locks, conflicting actions and nonunique discoveries', async (t) => {
    const { project, registryPath, current } = await fixture(t);
    const { todos } = await findTodos(project.path, { project, showIds: true });
    const { id } = todos.find((task) => task.tag === 'FIXME');
    const saved = await completeTask(project, id, registryPath);
    const before = await readFile(registryPath);
    assert.throws(() => saveScanSummary(project, project.summary, registryPath), /changed/);
    assert.throws(() => changeFilters(project, 'add', { exclude: 'src/**' }, registryPath), /changed/);
    await assert.rejects(completeTask(project, id, registryPath), /changed/);
    await assert.rejects(completeTask(saved, id, registryPath), /completed/);
    await assert.rejects(hideTask(saved, id, registryPath), /completed/);
    withJsonFileLock(registryPath, () => assert.throws(() => reopenTask(saved, id, registryPath), /busy/));
    assert.deepEqual(await readFile(registryPath), before);
    const open = reopenTask(saved, id, registryPath);
    assert.throws(() => reopenTask(open, id, registryPath), /not found/);
    const hidden = await hideTask(open, id, registryPath);
    await assert.rejects(completeTask(hidden, id, registryPath), /hidden/);
    const restored = restoreTask(hidden, id, registryPath);
    await writeFile(path.join(project.path, 'src', 'app.js'), '// FIXME handle empty input\n// FIXME handle empty input\n');
    await assert.rejects(completeTask(restored, id, registryPath), /unique/);
    await assert.rejects(completeTask(restored, id.slice(0, 8), registryPath), /not found/);
    assert.deepEqual(current(), restored);
});

test('F19.2 failed storage writes preserve earlier profiles and reopening removes only the selected record', async (t) => {
    const { project, registryPath, current, root } = await fixture(t);
    const [first, second] = (await findTodos(project.path, { project, showIds: true })).todos;
    const other = adoptProject(root, { name: 'other' }, registryPath);
    const one = await completeTask(project, first.id, registryPath);
    const both = await completeTask(one, second.id, registryPath);
    assert.equal(both.completedTasks.length, 2);
    assert.deepEqual(reopenTask(both, second.id, registryPath), one);
    const before = await readFile(registryPath);
    const original = fs.renameSync;
    t.mock.method(fs, 'renameSync', (from, to) => {
        if (to === registryPath) throw Object.assign(new Error('interrupted write'), { code: 'EIO' });
        return original(from, to);
    });
    assert.throws(() => reopenTask(current(), first.id, registryPath), { code: 'EIO' });
    assert.deepEqual(await readFile(registryPath), before);
    assert.deepEqual(resolveProject(other.id, registryPath), other);
});

test('F19.2 malformed completion data preserves registry bytes and blocks lifecycle edits', async (t) => {
    const { project, registryPath, cli } = await fixture(t);
    const { id } = (await findTodos(project.path, { project, showIds: true })).todos[0];
    const rule = { id, file: 'a.js', marker: 'TODO', line: 1, completedAt: '2026-12-31T00:00:00.000Z' };
    for (const completedTasks of [null, [null], [rule, rule], [{ ...rule, text: 'private' }],
        [{ ...rule, file: '../a' }], [{ ...rule, completedAt: '2026-02-30T00:00:00.000Z' }]]) {
        const broken = updateProject('one', { completedTasks }, registryPath);
        const before = await readFile(registryPath);
        assert.throws(() => reopenTask(broken, id, registryPath), /backup/);
        await assert.rejects(completeTask(broken, id, registryPath), /backup/);
        await assert.rejects(hideTask(broken, id, registryPath), /backup/);
        const report = JSON.parse(await cli('stats', '--json'));
        assert.equal(report.data.tasks, 0);
        assert.match(report.warnings.join(' '), /invalid completed/i);
        assert.equal(JSON.parse(await cli('stats', '--refresh', '--json')).partial, true);
        assert.deepEqual(await readFile(registryPath), before);
    }
    const { completedAt, ...hidden } = rule;
    const conflict = updateProject('one', { hiddenTasks: [hidden], completedTasks: [rule] }, registryPath);
    const before = await readFile(registryPath);
    assert.throws(() => restoreTask(conflict, id, registryPath), /Conflicting/);
    assert.throws(() => reopenTask(conflict, id, registryPath), /Conflicting/);
    assert.deepEqual(await readFile(registryPath), before);
});

test('F17.6 Commander hide, list and restore keep task text private and counts consistent', async (t) => {
    const { project, current, registryPath, cli } = await fixture(t);
    const source = path.join(project.path, 'src', 'app.js');
    const before = await readFile(source);
    const hunt = await cli('hunt', project.path, '--show-ids');
    const id = hunt.match(/\[([a-f0-9]{64})\].*handle empty input/)[1];
    await cli('tasks', 'hide', 'demo', id);
    assert.deepEqual(current().hiddenTasks, [{ id, file: 'src/app.js', marker: 'FIXME', line: 2 }]);
    assert.deepEqual(current().notes, project.notes);
    assert.equal(current().summary.taskCounts, null);
    assert.doesNotMatch(await readFile(registryPath, 'utf8'), /handle empty input/);
    assert.doesNotMatch(await cli('den', '--json'), /hiddenTasks/);
    assert.doesNotMatch(await cli('hunt', project.path, '--all-tasks'), /handle empty input/);
    assert.doesNotMatch(await cli('hunt', project.path, '--include', 'src/**'), /handle empty input/);
    const preview = await cli('hunt', project.path, '--show-hidden', '--search', 'handle');
    assert.match(preview, /Hidden tasks \(1\)/);
    assert.match(preview, /handle empty input/);
    assert.match(preview, /0 FIXME/);
    assert.doesNotMatch(await cli('hunt', project.path, '--show-hidden', '--include', 'docs/**'), /handle empty input/);
    const list = await cli('tasks', 'hidden', 'one');
    assert.ok(list.includes(id));
    assert.match(list, /handle empty input/);
    const report = JSON.parse(await cli('rescue', 'one', '--json'));
    assert.equal(report.data.tasks.count, 2);
    assert.equal(report.data.tasks.hiddenCount, 1);
    assert.match(report.data.nextStep, /HACK/);
    assert.doesNotMatch(JSON.stringify(report), /handle empty input/);
    assert.match(await cli('rescue', 'one', '--export', 'markdown'), /2 visible · 1 hidden/);
    assert.equal(JSON.parse(await cli('stats', '--refresh', '--json')).data.tasks, 2);
    await cli('tasks', 'restore', 'one', id);
    assert.equal(current().hiddenTasks, undefined);
    assert.equal(current().summary.taskCounts, null);
    assert.equal(JSON.parse(await cli('stats', '--refresh', '--json')).data.tasks, 3);
    assert.deepEqual(await readFile(source), before);
});

test('F17.6 moved lines match but edits, changed owners, renames and duplicates remain visible', async (t) => {
    const { project, registryPath, current, cli } = await fixture(t);
    const file = path.join(project.path, 'src', 'app.js');
    const original = '// TODO(Mandy): check tax';
    const scan = () => findTodos(project.path, { registryPath, showIds: true, include: ['src/**'] });
    await writeFile(file, original);
    const id = (await scan()).todos[0].id;
    await hideTask(project, id, registryPath);
    await writeFile(file, '\n\n// TODO(@mandy): check   tax');
    assert.equal((await scan()).todos.length, 0);
    assert.equal((await scan()).hidden[0].line, 3);
    for (const line of ['// TODO(mandy): check VAT', '// TODO(alex): check tax', '// FIXME(mandy): check tax']) {
        await writeFile(file, line);
        const result = await scan();
        assert.equal(result.todos.length, 1);
        assert.match(result.warnings.join(' '), /stale/);
        assert.equal(result.hidden[0].text, undefined);
    }
    await writeFile(file, original + '\n' + original);
    const duplicate = await scan();
    assert.equal(duplicate.todos.length, 2);
    assert.match(duplicate.warnings.join(' '), /ambiguous/);
    assert.ok(duplicate.todos.every((task) => task.ambiguous));
    await assert.rejects(hideTask(current(), id, registryPath), /Multiple/);
    await writeFile(file, '// moved');
    await writeFile(path.join(project.path, 'src', 'renamed.js'), original);
    assert.equal((await scan()).todos.length, 1);
    const errors = t.mock.method(console, 'error', () => {});
    const list = await cli('tasks', 'hidden', 'one');
    assert.match(list, /stale.*src\/app.js:1/);
    assert.doesNotMatch(list, /check tax/);
    assert.match(errors.mock.calls[0].arguments[0], /stale/);
    await cli('tasks', 'restore', 'one', id);
    assert.deepEqual((await scan()).warnings, []);
});

test('F17.6 assignees disambiguate tasks, duplicate checks precede search, stale rules can be removed offline', async (t) => {
    const { project, registryPath, current, root, cli } = await fixture(t);
    const file = path.join(project.path, 'src', 'app.js');
    const first = '// TODO(mandy): check tax';
    const second = '// TODO(alex): check tax';
    await writeFile(file, first + '\n' + second);
    const listing = await cli('hunt', project.path, '--show-ids');
    const id = listing.match(/\[([a-f0-9]{64})\].*@mandy/)[1];
    await cli('tasks', 'hide', 'one', id);
    assert.match(await cli('tasks', 'hidden', 'one'), /@mandy/);
    const visible = await cli('hunt', project.path, '--show-ids');
    assert.match(visible, /@alex/);
    assert.doesNotMatch(visible, /@mandy/);
    await writeFile(file, first + '\n// TODO(mandy): check    tax\n' + second);
    const filtered = await findTodos(project.path, { registryPath, assignee: 'mandy', search: 'check tax' });
    assert.equal(filtered.todos.length, 1);
    assert.equal(filtered.todos[0].ambiguous, true);
    assert.equal(filtered.hiddenCount, 0);
    assert.match(filtered.warnings.join(' '), /ambiguous/);
    assert.equal(JSON.parse(await cli('stats', '--refresh', '--json')).partial, true);
    updateProject(project.id, { path: path.join(root, 'missing') }, registryPath);
    t.mock.method(console, 'error', () => {});
    assert.ok((await cli('tasks', 'hidden', 'one')).includes(id));
    await cli('tasks', 'restore', 'one', id);
    assert.equal(current().hiddenTasks, undefined);
    const pending = JSON.parse(await cli('stats', '--json'));
    assert.doesNotMatch(pending.warnings.join(' '), /ambiguous/);
    assert.match(pending.warnings.join(' '), /--refresh/);
});

test('F17.6 rejects invalid targets, stale edits and locks, preserving unrelated notes and profiles', async (t) => {
    const { project, registryPath, root, current, cli } = await fixture(t);
    const previous = process.exitCode;
    t.after(() => { process.exitCode = previous; });
    t.mock.method(console, 'error', () => {});
    const otherPath = path.join(root, 'other');
    await cp(project.path, otherPath, { recursive: true });
    await cli('hunt', otherPath, '--show-ids');
    assert.equal(process.exitCode, 2);
    process.exitCode = previous;
    const other = adoptProject(otherPath, { name: 'demo' }, registryPath);
    const scan = (target) => findTodos(target, { registryPath, showIds: true });
    const id = (await scan(project.path)).todos[0].id;
    assert.notEqual((await scan(otherPath)).todos[0].id, id);
    const old = await readFile(registryPath);
    for (const args of [['hide', 'demo', id], ['hide', other.id, id], ['restore', 'one', id], ['hide', 'one', id.slice(0, 8)]]) {
        await cli('tasks', ...args);
        assert.equal(process.exitCode, 2);
        process.exitCode = previous;
        assert.deepEqual(await readFile(registryPath), old);
    }
    updateProject('one', { notes: [{ id: 'n2', text: 'new' }] }, registryPath);
    const hidden = await hideTask(project, id, registryPath);
    assert.equal(hidden.notes[0].text, 'new');
    assert.throws(() => saveScanSummary(project, project.summary, registryPath), /changed/);
    assert.throws(() => restoreTask(project, id, registryPath), /changed/);
    withJsonFileLock(registryPath, () => assert.throws(() => restoreTask(hidden, id, registryPath), /busy/));
    assert.deepEqual(current(), hidden);
    changeLifecycle(hidden, 'archived', registryPath);
    assert.deepEqual(current().hiddenTasks, hidden.hiddenTasks);
    forgetProject('one', registryPath);
    assert.equal((await scan(otherPath)).todos.length, 3);
    assert.doesNotMatch(await readFile(registryPath, 'utf8'), /hiddenTasks/);
});

test('F17.6 all hidden, custom markers and malformed rules never imply completion', async (t) => {
    const { project, current, registryPath, cli } = await fixture(t);
    await writeFile(path.join(project.path, 'src', 'app.js'), '// REVIEW: example');
    await writeFile(path.join(project.path, 'docs', 'notes.md'), '- [ ] item');
    const scan = await findTodos(project.path, { registryPath, marker: 'REVIEW', showIds: true });
    for (const task of scan.todos) await cli('tasks', 'hide', 'one', task.id, '--marker', 'REVIEW');
    assert.equal(current().hiddenTasks.length, 2);
    const hidden = await cli('hunt', project.path, '--marker', 'REVIEW');
    assert.match(hidden, /0 visible · 2 hidden/);
    assert.doesNotMatch(hidden, /No unfinished|complete|All clear/i);
    assert.match(await cli('tasks', 'hidden', 'one', '--marker', 'REVIEW'), /example/);
    const report = JSON.parse(await cli('rescue', 'one', '--json'));
    assert.equal(report.data.tasks.count, 0);
    assert.equal(report.data.tasks.hiddenCount, 1);
    assert.doesNotMatch(report.data.nextStep, /Start with/);
    const broken = updateProject('one', { hiddenTasks: [{ id: 'bad' }] }, registryPath);
    const before = await readFile(registryPath);
    const fallback = await findTodos(project.path, { registryPath });
    assert.match(fallback.warnings.join(' '), /Invalid hidden/);
    assert.equal(fallback.todos.length, 1);
    assert.throws(() => restoreTask(broken, 'bad', registryPath), /Invalid hidden/);
    assert.deepEqual(await readFile(registryPath), before);
});

test('F19.5 dashboard confirms completion, recovers stale records and celebrates only successful completion', async (t) => {
    const { project, registryPath, current } = await fixture(t);
    const source = path.join(project.path, 'src', 'app.js');
    const original = await readFile(source);
    const report = (target, options) => buildRescueReport(target, { registryPath, ...options });
    const controller = createTuiController({
        listProjects: () => [current()], loadProjectReport: report, rescue: report,
        completeTask: (entry, id) => completeTask(entry, id, registryPath),
        reopenTask: (entry, id) => reopenTask(entry, id, registryPath),
    });
    const press = (input, key = {}) => handleTuiInput(input, key, controller.getState(), controller, assert.fail);
    const enter = () => press('', { return: true });
    const escape = () => press('', { escape: true });
    const render = (screen = TasksScreen, width = 80, height = 24) => renderToString(screen({
        state: controller.getState(), theme: createTheme({ plain: true }), width, height,
    }), { columns: width });
    const excited = '( ^o^ )';
    await controller.loadLibrary();
    await controller.openSelected();
    await press('r');
    press('h');
    press('/');
    press('handle');
    await enter();
    press('m');
    assert.match(render(), /Complete this task locally\?.*handle empty input/s);
    assert.ok(!render().includes(excited));
    escape();
    assert.equal(current().completedTasks, undefined);
    press('m');
    const pending = enter();
    await enter();
    await pending;
    assert.equal(current().completedTasks.length, 1);
    assert.deepEqual(await readFile(source), original);
    assert.ok(render().includes(excited));
    assert.equal(controller.getState().rescueReport.data.tasks.search.query, 'handle');
    assert.doesNotMatch(controller.getState().rescueReport.data.nextStep, /handle empty input/);
    for (const screen of [ProjectOverview, RescueScreen]) {
        assert.match(render(screen), /0 visible · 1 completed/);
        assert.ok(!render(screen).includes(excited));
    }
    await press('R');
    assert.ok(!render().includes(excited));
    press('l');
    assert.match(render(), /Completed tasks.*handle empty input/s);
    press('r');
    assert.match(render(), /Reopen this task\?.*Completed \d{4}-/s);
    escape();
    assert.equal(current().completedTasks.length, 1);
    escape();
    await press('x');
    press('l');
    press('r');
    await enter();
    assert.equal(current().completedTasks, undefined);
    assert.ok(!render().includes(excited));
    assert.match(controller.getState().rescueReport.data.nextStep, /handle empty input/);
    press('l');
    press('m');
    await writeFile(source, '// FIXME changed');
    await enter();
    assert.match(render(), /not found/);
    assert.ok(!render().includes(excited));
    assert.equal(current().completedTasks, undefined);
    await press('R');
    press('m');
    await enter();
    await writeFile(source, '// FIXME changed again');
    await press('R');
    press('l');
    const small = render(TasksScreen, 34, 14);
    assert.ok(small.split('\n').length <= 11);
    assert.match(small, /stale/);
    assert.match(small, /r reopen/);
    press('r');
    await enter();
    assert.equal(current().completedTasks, undefined);
    assert.ok(!render().includes(excited));
});

test('F17.6 dashboard confirms, cancels and restores while keeping Rescue and filters synchronized', async (t) => {
    const { project, registryPath, current } = await fixture(t);
    const report = (target, options) => buildRescueReport(target, { registryPath, ...options });
    const controller = createTuiController({
        listProjects: () => [current()], loadProjectReport: report, rescue: report,
        hideTask: (entry, id) => hideTask(entry, id, registryPath),
        restoreTask: (entry, id) => restoreTask(entry, id, registryPath),
    });
    const press = (input, key = {}) => handleTuiInput(input, key, controller.getState(), controller, assert.fail);
    const render = () => renderToString(TasksScreen({
        state: controller.getState(), theme: createTheme({ plain: true }), width: 34,
    }), { columns: 34 });
    await controller.loadLibrary();
    await controller.openSelected();
    await press('r');
    press('h');
    press('f');
    press('src/**');
    await press('', { return: true });
    press('', { downArrow: true });
    press('d');
    assert.match(render(), /wire the parser/);
    press('', { escape: true });
    assert.equal(current().hiddenTasks, undefined);
    press('', { upArrow: true });
    press('d');
    await press('', { return: true });
    assert.equal(current().hiddenTasks[0].marker, 'FIXME');
    assert.ok(!render().includes('( ^o^ )'));
    assert.match(controller.getState().rescueReport.data.nextStep, /wire the parser/);
    assert.equal(controller.getState().detail.tasks.todos.length, 1);
    press('v');
    assert.match(render(), /Hidden rules/);
    press('r');
    press('', { escape: true });
    assert.equal(current().hiddenTasks.length, 1);
    press('r');
    await press('', { return: true });
    assert.equal(current().hiddenTasks, undefined);
    assert.equal(controller.getState().detail.tasks.todos.length, 2);
    assert.match(controller.getState().rescueReport.data.nextStep, /handle empty input/);
    press('v');
    press('d');
    await writeFile(path.join(project.path, 'src', 'app.js'), '// FIXME changed');
    await press('', { return: true });
    assert.match(controller.getState().taskMessage, /not found/);
    assert.equal(current().hiddenTasks, undefined);
    await press('R');
    assert.equal(controller.getState().taskMessage, null);
});

test('F17-R01 path scans warn on invalid or unreadable registries but allow unregistered paths', async (t) => {
    const { root, project, registryPath, cli } = await fixture(t);
    const errors = t.mock.method(console, 'error', () => {});
    for (const file of [path.join(root, 'absent.json'), registryPath]) {
        const result = await findTodos(path.join(project.path, 'src'), { registryPath: file });
        assert.deepEqual(result.warnings, []);
        const report = await buildRescueReport(path.join(project.path, 'src'), { registryPath: file });
        assert.doesNotMatch(report.warnings.join(' '), /registry/i);
    }
    for (const contents of ['{broken', '{"schemaVersion":99,"projects":[]}']) {
        await writeFile(registryPath, contents);
        const hunt = await cli('hunt', project.path);
        assert.match(hunt, /wire the parser/);
        assert.match(errors.mock.calls.at(-1)?.arguments[0] ?? '', /registry.*saved task filters/i);
        const report = JSON.parse(await cli('rescue', project.path, '--json'));
        assert.equal(report.partial, true);
        assert.equal(report.data.tasks.count, 3);
        assert.match(report.warnings.join(' '), /registry.*saved task filters/i);
        assert.match(await cli('rescue', project.path, '--export', 'markdown'), /registry.*saved task filters/i);
        assert.equal(await readFile(registryPath, 'utf8'), contents);
    }
    assert.match((await findTodos(project.path, { registryPath: root })).warnings.join(' '), /registry/i);
    // --all-tasks bypasses paths only. Individual hide rules still require the registry.
    assert.match((await findTodos(project.path, { registryPath, allTasks: true })).warnings.join(' '), /hidden tasks/);
    const report = await buildRescueReport(project.path, { registryPath });
    const controller = createTuiController({ listProjects: () => [project], loadProjectReport: () => report });
    await controller.loadLibrary();
    await controller.openSelected();
    controller.showTasks();
    const node = TasksScreen({ state: controller.getState(), theme: createTheme({ plain: true }), width: 100 });
    assert.match(renderToString(node, { columns: 100 }), /registry.*saved task filters/i);
});

test('F17-R06 cached statistics omit counts with malformed hidden rules and preserve registry bytes', async (t) => {
    const { project, registryPath, cli } = await fixture(t);
    const rule = { id: 'a'.repeat(64), file: 'src/app.js', marker: 'TODO', line: 1 };
    for (const invalid of [{ id: 'bad' }, { file: 'C:/outside.js' }, { file: '..\\outside.js' }, { marker: ' ' }, { marker: 'TODO\n' }]) {
        const entry = updateProject(project.id, { hiddenTasks: [{ ...rule, ...invalid }] }, registryPath);
        const before = await readFile(registryPath);
        const report = JSON.parse(await cli('stats', '--json'));
        assert.equal(report.partial, true);
        assert.equal(report.data.tasks, 0);
        assert.equal(report.data.projects[0].scannedAt, project.summary.scannedAt);
        assert.match(report.warnings.join(' '), /demo.*invalid hidden task rules/i);
        assert.match((await findTodos(project.path, { project: entry })).warnings.join(' '), /invalid hidden task rules/i);
        assert.deepEqual(await readFile(registryPath), before);
    }
});

test('F17-R02 partial refresh and cached statistics distinguish incomplete counts from confirmed zero', async (t) => {
    const { project, current, cli } = await fixture(t);
    const errors = t.mock.method(console, 'error', () => {});
    const source = path.join(project.path, 'src', 'app.js');
    await writeFile(source, 'binary\0file');
    await writeFile(path.join(project.path, 'docs', 'notes.md'), '# Notes');
    for (const args of [['--refresh'], []]) {
        const report = JSON.parse(await cli('stats', '--json', ...args));
        assert.equal(report.data.tasks, 0);
        assert.equal(report.data.freshness.fresh, 1);
        assert.equal(report.partial, true);
        assert.match(report.warnings.join(' '), /demo.*binary.*app.js/i);
        assert.equal(current().summary.partial, true);
    }
    await cli('stats');
    assert.match(errors.mock.calls.at(-1).arguments[0], /demo.*binary/i);
    await writeFile(source, '// finished');
    for (const args of [['--refresh'], []]) {
        const clean = JSON.parse(await cli('stats', '--json', ...args));
        assert.equal(clean.data.tasks, 0);
        assert.equal(clean.partial, false);
        assert.deepEqual(clean.warnings, []);
    }
});

test('F17-R02 older summaries respect partial flags and warnings independently', async (t) => {
    const { project, registryPath, cli } = await fixture(t);
    for (const incomplete of [{ partial: true }, { warnings: ['Skipped \x1b[31mfile'] }]) {
        updateProject(project.id, { summary: { ...project.summary, ...incomplete } }, registryPath);
        const report = JSON.parse(await cli('stats', '--json'));
        assert.equal(report.data.tasks, 3);
        assert.equal(report.partial, true);
        assert.match(report.warnings.join(' '), /demo/);
        assert.doesNotMatch(report.warnings.join(' '), /\x1b/);
    }
    updateProject(project.id, { summary: null }, registryPath);
    const missing = JSON.parse(await cli('stats', '--json'));
    assert.equal(missing.partial, true);
    assert.equal(missing.data.freshness.unknown, 1);
    assert.match(missing.warnings[0], /--refresh/);
});

test('F17-R03 dashboard preserves assignees and same-line tasks without extending schema-v1 JSON', async (t) => {
    const { project, registryPath, cli } = await fixture(t);
    await writeFile(path.join(project.path, 'src', 'app.js'), '// TODO(mandy): check tax\n// TODO(alex): check tax\n// FIXME @Jo review');
    await writeFile(path.join(project.path, 'docs', 'notes.md'), '- [ ] <!-- TODO: check tax -->\n');
    const report = await buildRescueReport(project.path, { registryPath });
    const items = report.data.tasks.items;
    assert.deepEqual(items.filter((item) => item.file === 'src/app.js').map((item) => item.assignee), ['jo', 'mandy', 'alex']);
    const publicReport = JSON.parse(await cli('rescue', 'one', '--json'));
    for (const item of publicReport.data.tasks.items) assert.deepEqual(Object.keys(item), ['file', 'line', 'marker', 'text']);
    const controller = createTuiController({ listProjects: () => [project], loadProjectReport: () => report, rescue: () => report });
    await controller.loadLibrary();
    await controller.openSelected();
    await controller.rescueSelected();
    const state = controller.getState();
    assert.deepEqual(state.detail.tasks.todos.map((task) => task.assignee), items.map((item) => item.assignee));
    const theme = createTheme({ plain: true, isTTY: false });
    // Put both records from the same Markdown line in the three-row overview.
    const todos = state.detail.tasks.todos.filter((item) => item.file === 'docs/notes.md');
    const overviewState = { ...state, detail: { ...state.detail, tasks: { todos } } };
    for (const screen of [TasksScreen, ProjectOverview, RescueScreen]) {
        const node = screen({ state: screen === ProjectOverview ? overviewState : state, theme, width: 100 });
        const keys = node.props.children.filter((child) => child?.key != null).map((child) => child.key);
        assert.equal(new Set(keys).size, keys.length);
        const text = renderToString(node, { columns: 100 });
        assert.match(text, /TASK docs\/notes.md:1/);
        assert.match(text, /TODO docs\/notes.md:1/);
        if (screen !== ProjectOverview) {
            assert.match(text, /@mandy/);
            assert.match(text, /@alex/);
        }
    }
});

test('F17.5 exact local handles match approved markers and unchecked tasks without inferring later mentions', async (t) => {
    const { project, registryPath } = await fixture(t);
    const source = [
        '// TODO(Mandy): first',
        '// TODO(@mandy) second',
        '// FIXME @mandy: third',
        '// TODO: @MANDY fourth',
        '// TODO: ask @mandy later',
        '// TODO(alex): @mandy is reviewing',
        '// TODO: @mandy-team different',
        '// TODO: @mandy.dev different',
        '// TODO: @mandy@example.com email',
        '// TODO(#123): issue',
        '// CUSTOM(mandy): extra',
        '// TODO: @mandy2 different',
    ].join('\n');
    const file = path.join(project.path, 'owners.js');
    await writeFile(file, source);
    await writeFile(path.join(project.path, 'tasks.md'), '- [ ] @mandy fifth\n- [x] @mandy done\n- [ ] ask @mandy later\n');
    const scan = (assignee) => findTodos(project.path, { registryPath, marker: 'CUSTOM', assignee, groupBy: 'marker' });
    const result = await scan('@MaNdY');
    assert.deepEqual(result.todos.map((item) => [item.file, item.line]), [
        ['owners.js', 3], ['owners.js', 1], ['owners.js', 2], ['owners.js', 4], ['tasks.md', 1], ['owners.js', 11],
    ]);
    assert.equal(result.groups.TODO.length, 3);
    assert.deepEqual((await scan('alex')).todos.map((item) => item.line), [6]);
    assert.deepEqual((await scan('mandy-team')).todos.map((item) => item.line), [7]);
    assert.deepEqual((await scan('mandy.dev')).todos.map((item) => item.line), [8]);
    assert.equal((await scan('mand')).todos.length, 0);
    assert.equal(await readFile(file, 'utf8'), source);
});

test('F17.5 CLI applies paths, marker, assignee and search in order without changing cached totals', async (t) => {
    const { project, registryPath, cli } = await fixture(t);
    await writeFile(path.join(project.path, 'src', 'app.js'),
        '// TODO(mandy): verify cart\n// FIXME(alex): verify billing\n// FIXME @mandy fix page\n');
    await writeFile(path.join(project.path, 'docs', 'notes.md'), '- [ ] @mandy verify docs\n');
    await cli('filters', 'add', 'one', '--exclude', 'docs/**');
    const stats = JSON.parse(await cli('stats', '--refresh', '--json'));
    const before = await readFile(registryPath);
    const hunt = await cli('hunt', project.path, '--filter-marker', 'TODO', '--assignee', '@MANDY');
    assert.match(hunt, /Assigned to @mandy: 1 of 1/);
    assert.match(hunt, /verify cart/);
    assert.doesNotMatch(hunt, /billing|fix page|verify docs/);
    const { data } = JSON.parse(await cli('rescue', 'one', '--assignee', 'Mandy', '--search', 'verify', '--json'));
    assert.deepEqual(data.tasks.assignee, { handle: 'mandy', total: 3 });
    assert.equal(data.tasks.search.total, 2);
    assert.equal(data.tasks.count, 1);
    assert.match(data.nextStep, /verify cart/);
    const markdown = await cli('rescue', 'one', '--assignee', 'mandy', '--include', 'docs/**', '--export', 'markdown');
    assert.match(markdown, /Assigned to @mandy: 1 of 1/);
    assert.match(markdown, /verify docs/);
    const empty = await cli('rescue', 'one', '--assignee', 'nobody');
    assert.match(empty, /No tasks matched the assignee/);
    assert.doesNotMatch(empty, /Start with/);
    const original = JSON.parse(await cli('rescue', 'one', '--json'));
    assert.equal('assignee' in original.data.tasks, false);
    assert.equal(original.data.tasks.count, 3);
    assert.deepEqual(JSON.parse(await cli('stats', '--json')), stats);
    assert.deepEqual(await readFile(registryPath), before);
});

test('F17.5 CLI rejects invalid or repeated handles with usage errors', async (t) => {
    const { project, cli } = await fixture(t);
    const previous = process.exitCode;
    t.after(() => { process.exitCode = previous; });
    const errors = t.mock.method(console, 'error', () => {});
    for (const command of ['hunt', 'rescue']) {
        for (const args of [['@'], ['@@mandy'], ['a b'], ['a\nb'], ['.*'], ['a', '--assignee', 'b']]) {
            process.exitCode = 0;
            assert.equal(await cli(command, project.path, '--assignee', ...args), '');
            assert.equal(process.exitCode, 2);
            assert.match(errors.mock.calls.at(-1).arguments[0], /--assignee once/);
        }
    }
});

test('F17.5 Tasks keeps assignee, search and path overrides independent through refresh and Rescue', async (t) => {
    const { project, registryPath, current } = await fixture(t);
    await writeFile(path.join(project.path, 'src', 'app.js'), '// TODO(mandy): verify cart\n// FIXME(alex): verify billing\n');
    const before = await readFile(registryPath);
    const report = (target, options) => buildRescueReport(target, { registryPath, ...options });
    const controller = createTuiController({ listProjects: () => [current()], loadProjectReport: report, rescue: report });
    const press = (input, key = {}) => handleTuiInput(input, key, controller.getState(), controller, assert.fail);
    const tasks = () => controller.getState().detail.report.data.tasks;
    await controller.loadLibrary();
    await controller.openSelected();
    press('h');
    press('@');
    press('@');
    await press('', { return: true });
    assert.match(controller.getState().filterError, /--assignee/);
    press('MANDY');
    await press('', { return: true });
    assert.equal(tasks().count, 1);
    press('@');
    press('q');
    press('u');
    press('', { escape: true });
    press('/');
    press('verify');
    await press('', { return: true });
    press('f');
    press('src/**');
    await press('', { return: true });
    await press('R');
    assert.equal(tasks().assignee.handle, 'mandy');
    assert.equal(tasks().count, 1);
    press('', { escape: true });
    await press('r');
    assert.match(controller.getState().rescueReport.data.nextStep, /verify cart/);
    press('h');
    await press('u');
    assert.equal(tasks().assignee, undefined);
    assert.equal(tasks().count, 2);
    assert.equal(tasks().search.query, 'verify');
    assert.deepEqual(tasks().pathFilters.include, ['src/**']);
    assert.match(controller.getState().rescueReport.data.nextStep, /verify billing/);
    assert.deepEqual(await readFile(registryPath), before);
});

test('F17.4 matches only description substrings, including literal punctuation and Markdown', async (t) => {
    const { project, registryPath } = await fixture(t);
    await writeFile(path.join(project.path, 'tasks.md'), '- [ ] Check [Cart].* today\n- [x] Check [Cart].* done\n');
    const search = (query, options) => findTodos(project.path, { registryPath, search: query, ...options });
    for (const query of ['TODO', 'app.js', 'src/', 'HACK', 'w.re']) {
        assert.equal((await search(query)).todos.length, 0);
    }
    const literal = await search('[cART].*');
    assert.deepEqual(literal.todos.map((item) => item.text), ['Check [Cart].* today']);
    const grouped = await search('IRE THE', { filterMarker: 'TODO', groupBy: 'marker' });
    assert.deepEqual(Object.keys(grouped.groups), ['TODO']);
    assert.equal(grouped.search.total, 1);
    assert.equal((await search('wire', { filterMarker: 'FIXME' })).todos.length, 0);
});

test('F17.4 CLI search respects saved paths, temporary paths and report advice without changing stats', async (t) => {
    const { project, registryPath, cli } = await fixture(t);
    await cli('filters', 'add', 'one', '--exclude', 'src/**');
    const stats = JSON.parse(await cli('stats', '--refresh', '--json'));
    const before = await readFile(registryPath);
    const hidden = await cli('hunt', project.path, '--search', 'parser');
    assert.match(hidden, /No tasks matched the search/);
    assert.doesNotMatch(hidden, /wire the parser/);
    const hunt = await cli('hunt', project.path, '--search', 'WIRE', '--include', 'src/**', '--group-by', 'file');
    assert.match(hunt, /wire the parser/);
    assert.doesNotMatch(hunt, /handle empty input/);
    const report = JSON.parse(await cli('rescue', 'one', '--all-tasks', '--search', 'PARSER', '--json'));
    assert.deepEqual(report.data.tasks.search, { query: 'PARSER', total: 3 });
    assert.equal(report.data.tasks.count, 1);
    assert.deepEqual(report.data.tasks.items.map((item) => item.marker), ['TODO']);
    assert.match(report.data.nextStep, /wire the parser/);
    const markdown = await cli('rescue', 'one', '--search', 'parser', '--export', 'markdown');
    assert.match(markdown, /Search "parser" matched 0 of 1/);
    assert.doesNotMatch(markdown, /Start with/);
    const plain = JSON.parse(await cli('rescue', 'one', '--json'));
    assert.equal('search' in plain.data.tasks, false);
    assert.equal(plain.data.tasks.count, 1);
    assert.deepEqual(JSON.parse(await cli('stats', '--json')), stats);
    assert.deepEqual(await readFile(registryPath), before);
});

test('F17.4 CLI rejects blank, control and repeated queries before scanning', async (t) => {
    const { project, cli } = await fixture(t);
    const previous = process.exitCode;
    t.after(() => { process.exitCode = previous; });
    const errors = t.mock.method(console, 'error', () => {});
    for (const command of ['hunt', 'rescue']) {
        for (const args of [['   '], ['a\nb'], ['one', '--search', 'two']]) {
            process.exitCode = 0;
            assert.equal(await cli(command, project.path, '--search', ...args), '');
            assert.equal(process.exitCode, 2);
            assert.match(errors.mock.calls.at(-1).arguments[0], /--search once/);
        }
    }
});

test('F17.4 dashboard search and path overrides can be changed and cleared independently', async (t) => {
    const { project, registryPath, current } = await fixture(t);
    changeFilters(project, 'add', { exclude: ['src/**'] }, registryPath);
    const before = await readFile(registryPath);
    const report = (target, options) => buildRescueReport(target, { registryPath, ...options });
    const controller = createTuiController({ listProjects: () => [current()], loadProjectReport: report, rescue: report });
    const press = (input, key = {}) => handleTuiInput(input, key, controller.getState(), controller, assert.fail);
    const tasks = () => controller.getState().detail.report.data.tasks;
    await controller.loadLibrary();
    await controller.openSelected();
    press('h');
    press('/');
    press('PARSER');
    await press('', { return: true });
    assert.equal(tasks().count, 0);
    assert.equal(tasks().pathFilters.saved, true);
    await press('a');
    assert.equal(tasks().count, 1);
    press('/');
    for (const key of 'qR?xfca/') press(key);
    assert.equal(controller.getState().filterDraft[0].value, 'PARSERqR?xfca/');
    press('', { escape: true });
    await press('R');
    assert.equal(tasks().search.query, 'PARSER');
    assert.equal(controller.getState().query, '');
    press('', { escape: true });
    await press('r');
    assert.match(controller.getState().rescueReport.data.nextStep, /wire the parser/);
    press('h');
    await press('c');
    assert.equal(tasks().count, 0);
    assert.equal(tasks().search.query, 'PARSER');
    await press('x');
    assert.equal(tasks().search, undefined);
    assert.equal(tasks().pathFilters.saved, true);
    assert.equal(controller.getState().rescueReport.data.tasks.count, 1);
    assert.deepEqual(await readFile(registryPath), before);
});

test('F17.3 schema-v1 CLI rules persist, replace temporarily, and remove by exact normalized pattern', async (t) => {
    const { project, current, registryPath, cli } = await fixture(t);
    const before = await readFile(registryPath);
    assert.match(await cli('filters', 'list', 'demo'), /no saved/);
    assert.deepEqual(await readFile(registryPath), before);
    await cli('filters', 'add', 'demo', '--include', 'src\\**', '--include', 'docs/**', '--exclude', 'src/**');
    assert.deepEqual(current().taskFilters, { include: ['src/**', 'docs/**'], exclude: ['src/**'] });
    assert.match(await cli('filters', 'list', 'one'), /--exclude "src\/\*\*"/);
    const saved = await readFile(registryPath);
    const hunt = await cli('hunt', project.path);
    assert.match(hunt, /Saved task filters/);
    assert.match(hunt, /update this example/);
    assert.doesNotMatch(hunt, /wire the parser/);
    const report = JSON.parse(await cli('rescue', 'one', '--json'));
    assert.equal(report.data.tasks.count, 1);
    assert.match(report.data.nextStep, /HACK/);
    assert.equal(JSON.parse(await cli('rescue', project.path, '--include', 'src/**', '--json')).data.tasks.count, 2);
    assert.equal(JSON.parse(await cli('rescue', 'one', '--all-tasks', '--json')).data.tasks.count, 3);
    assert.match(await cli('hunt', project.path, '--all-tasks'), /wire the parser/);
    assert.doesNotMatch(await cli('den', '--json'), /taskFilters/);
    await assert.rejects(findTodos(project.path, { registryPath, allTasks: true, include: ['**'] }), /without/);
    assert.deepEqual(await readFile(registryPath), saved);
    await cli('filters', 'remove', 'one', '--include', './src/**', '--include', 'docs/**', '--exclude', 'src\\**');
    assert.deepEqual(current(), { ...project, summary: { activityClass: 'idle', taskCounts: null, scannedAt: null } });
    assert.equal((await findTodos(project.path, { registryPath })).todos.length, 3);
});

test('F17.3 CLI rejects missing, ambiguous or conflicting arguments without writing', async (t) => {
    const { project, root, registryPath, cli } = await fixture(t);
    const previous = process.exitCode;
    t.after(() => { process.exitCode = previous; });
    const errors = t.mock.method(console, 'error', () => {});
    adoptProject(root, { name: 'demo' }, registryPath);
    const before = await readFile(registryPath);
    for (const [args, message] of [
        [['filters', 'add', 'demo', '--include', '**'], /ambiguous/],
        [['filters', 'add', 'one'], /Specify/],
        [['filters', 'remove', 'one', '--exclude', '../src'], /Invalid/],
        [['filters', 'add', 'unadopted', '--exclude', '**'], /not found/],
        [['hunt', project.path, '--all-tasks', '--include', '**'], /without/],
        [['rescue', 'one', '--all-tasks', '--exclude', '**'], /without/],
    ]) {
        process.exitCode = 0;
        await cli(...args);
        assert.equal(process.exitCode, 2);
        assert.match(errors.mock.calls.at(-1).arguments[0], message);
        assert.deepEqual(await readFile(registryPath), before);
    }
});

test('F17.3 statistics follow saved rules and reject stale scans without dropping other edits', async (t) => {
    const { project, root, registryPath, current, cli } = await fixture(t);
    const options = { registryPath, settingsPath: path.join(root, 'settings.json') };
    updateProject(project.id, { tags: ['changed'] }, registryPath);
    changeFilters(project, 'add', { exclude: ['src/**'] }, registryPath);
    const pending = JSON.parse(await cli('stats', '--json'));
    assert.equal(pending.data.freshness.unknown, 1);
    assert.equal(pending.partial, true);
    assert.match(pending.warnings[0], /--refresh/);
    assert.equal((await statsAction({ ...options, refresh: true })).tasks, 1);
    const snapshot = current();
    assert.deepEqual(snapshot.tags, ['changed']);
    assert.equal(snapshot.summary.taskCounts, 1);
    changeFilters(snapshot, 'remove', { exclude: ['src/**'] }, registryPath);
    assert.throws(() => saveScanSummary(snapshot, snapshot.summary, registryPath), /changed/);
    assert.equal(current().summary.taskCounts, null);
    assert.equal((await statsAction({ ...options, refresh: true })).tasks, 3);
});

test('F17.3 invalid, stale, ambiguous or locked edits preserve registry bytes and project isolation', async (t) => {
    const { project, root, registryPath, current } = await fixture(t);
    const other = path.join(root, 'other');
    await mkdir(other);
    await writeFile(path.join(other, 'app.js'), '// TODO keep');
    const add = (rules) => changeFilters(project, 'add', rules, registryPath);
    const saved = add({ exclude: ['**'] });
    assert.equal((await findTodos(other, { registryPath })).todos.length, 1);
    const second = adoptProject(other, { name: 'demo' }, registryPath);
    assert.throws(() => resolveProject('demo', registryPath), /ambiguous/);
    assert.equal((await findTodos(other, { registryPath })).todos.length, 1);
    const before = await readFile(registryPath);
    assert.throws(() => add({ include: ['src/**'] }), /changed/);
    assert.throws(() => add({ include: ['../x'] }), /Invalid/);
    assert.throws(() => changeFilters(saved, 'add', { exclude: ['**'] }, registryPath), /Already/);
    assert.throws(() => changeFilters(saved, 'remove', { exclude: ['**', 'missing'] }, registryPath), /No saved/);
    withJsonFileLock(registryPath, () => assert.throws(() => add({ exclude: ['app.js'] }), /busy/));
    assert.deepEqual(await readFile(registryPath), before);
    updateProject(project.id, { taskFilters: { include: [3], exclude: [] } }, registryPath);
    const malformed = await readFile(registryPath);
    assert.throws(() => changeFilters(current(), 'add', { exclude: ['app.js'] }, registryPath), /Invalid saved/);
    await assert.rejects(buildRescueReport(project.path, { registryPath }), /Invalid saved/);
    assert.equal((await findTodos(project.path, { registryPath, allTasks: true })).todos.length, 3);
    assert.deepEqual(resolveProject(second.id, registryPath), second);
    assert.deepEqual(await readFile(registryPath), malformed);
    assert.equal(await readFile(path.join(other, 'app.js'), 'utf8'), '// TODO keep');
});

test('F17.3 dashboard show-all and temporary rules restore saved defaults without writing', async (t) => {
    const { project, registryPath, current } = await fixture(t);
    changeFilters(project, 'add', { exclude: ['src/**'] }, registryPath);
    const before = await readFile(registryPath);
    const report = (target, options) => buildRescueReport(target, { registryPath, ...options });
    const controller = createTuiController({ listProjects: () => [current()], loadProjectReport: report, rescue: report });
    const press = (input, key = {}) => handleTuiInput(input, key, controller.getState(), controller, assert.fail);
    const tasks = () => controller.getState().detail.report.data.tasks;
    await controller.loadLibrary();
    await controller.openSelected();
    press('h');
    assert.equal(tasks().pathFilters.saved, true);
    assert.equal(tasks().count, 1);
    await press('a');
    await press('R');
    assert.equal(tasks().count, 3);
    press('f');
    press('src/**');
    await press('', { return: true });
    assert.equal(tasks().count, 2);
    await press('c');
    assert.equal(tasks().count, 1);
    assert.equal(tasks().pathFilters.saved, true);
    assert.deepEqual(await readFile(registryPath), before);
});
