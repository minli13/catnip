import assert from 'node:assert/strict';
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
