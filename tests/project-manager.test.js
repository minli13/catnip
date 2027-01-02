import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { adoptAction } from '../commands/adopt.js';
import { denAction, denEditAction, denForgetAction } from '../commands/den.js';
import { pounceAction } from '../commands/pounce.js';
import { rescueAction } from '../commands/rescue.js';
import { scratchAction } from '../commands/scratch.js';
import { statsAction } from '../commands/stats.js';
import { createUiServices } from '../commands/ui.js';
import { createProgram } from '../lib/cli.js';
import { changeLifecycle, listProjects, readRegistry, removeConfirmedProject } from '../lib/registry.js';
import { withJsonFileLock } from '../lib/storage.js';
import { createTuiController } from '../lib/ui/controller.js';
import { handleTuiInput } from '../lib/ui/app.js';
import { writeSettings } from '../lib/settings.js';

test('F09-R01 dashboard append after rejected removal preserves concurrent notes', async (t) => {
    const root = await mkdtemp(path.join(tmpdir(), 'catnip-append-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const registryPath = path.join(root, 'registry.json');
    const project = adoptAction(root, { registryPath });
    const services = createUiServices();
    const controller = createTuiController({
        listProjects: () => listProjects({}, registryPath),
        loadProjectReport: () => ({ command: 'rescue', data: { tasks: { items: [] } } }),
        removeConfirmedProject: (entry) => services.removeConfirmedProject(entry, registryPath),
        saveNote: (entry, text, next) => services.saveNote(entry, text, next, registryPath),
    });
    await controller.loadLibrary();
    await controller.openSelected();
    controller.showManage();
    controller.moveManage(1);
    controller.selectManage();
    const concurrent = scratchAction(project.id, { note: 'Concurrent', next: 'Review', registryPath });
    controller.moveManage(1);
    controller.selectManage();
    assert.match(controller.getState().manageMessage, /entry changed/);
    controller.back();
    controller.showNotes();
    controller.beginNote();
    controller.appendNote('Dashboard');
    await controller.saveNote();
    const notes = readRegistry(registryPath).projects[0].notes;
    assert.deepEqual(notes.map((note) => note.text), ['Concurrent', 'Dashboard']);
    assert.deepEqual(notes[0], concurrent);
    assert.deepEqual(controller.getState().detail.project.notes, notes);
    const current = readRegistry(registryPath).projects[0];
    removeConfirmedProject(current, registryPath);
    const replacement = adoptAction(root, { registryPath, name: current.id });
    controller.beginNote();
    controller.appendNote('Keep this draft');
    await controller.saveNote();
    assert.match(controller.getState().error, /entry changed/);
    assert.equal(controller.getState().noteDraft, 'Keep this draft');
    assert.deepEqual(readRegistry(registryPath).projects, [replacement]);
});

test('dashboard management round-trips a schema-v1 library and rejects busy and stale removals', async (t) => {
    const root = await mkdtemp(path.join(tmpdir(), 'catnip-manage-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const registryPath = path.join(root, 'registry.json');
    const source = path.join(root, 'project');
    await mkdir(source);
    await writeFile(path.join(source, 'README.md'), 'Project contents');
    const project = {
        id: 'target', path: source, name: 'weather', lifecycle: 'paused',
        tags: ['web'], favorite: true, priority: 'high', adoptedAt: '2026-12-16T00:00:00Z',
        notes: [{ id: 'note', createdAt: '2026-12-16T00:00:00Z', text: 'Draft', next: 'Review' }],
        summary: { languages: ['JavaScript'], taskCounts: { TODO: 1 } },
    };
    const other = { ...project, id: 'other', path: path.join(root, 'missing'), notes: [] };
    const original = JSON.stringify({ schemaVersion: 1, projects: [other, project] });
    await writeFile(registryPath, original);
    const controller = createTuiController({
        listProjects: () => listProjects({}, registryPath),
        loadProjectReport() { throw new Error('Report unavailable'); },
        changeLifecycle: (entry, status) => changeLifecycle(entry, status, registryPath),
        removeConfirmedProject: (entry) => removeConfirmedProject(entry, registryPath),
    });
    const press = (input, key = {}) => handleTuiInput(input, key, controller.getState(), controller, assert.fail, true);
    const enter = () => press('', { return: true });
    const down = () => press('', { downArrow: true });
    const escape = () => press('', { escape: true });
    const confirm = () => { down(); enter(); };
    await controller.loadLibrary();
    down();
    await enter();
    press('m');
    enter();
    enter();
    assert.equal(await readFile(registryPath, 'utf8'), original);
    enter();
    confirm();
    assert.deepEqual(readRegistry(registryPath).projects, [other, { ...project, lifecycle: 'archived' }]);
    enter();
    down();
    down();
    enter();
    confirm();
    assert.deepEqual(readRegistry(registryPath), JSON.parse(original));

    down();
    enter();
    const before = await readFile(registryPath);
    withJsonFileLock(registryPath, confirm);
    assert.match(controller.getState().manageMessage, /Storage is busy/);
    assert.deepEqual(await readFile(registryPath), before);
    enter();
    scratchAction(project.id, { note: 'Concurrent edit', registryPath });
    const changed = await readFile(registryPath);
    confirm();
    assert.match(controller.getState().manageMessage, /entry changed/);
    assert.deepEqual(await readFile(registryPath), changed);
    escape();
    escape();
    await press('R');
    await enter();
    press('m');
    down();
    enter();
    assert.equal(controller.getState().expectedProject.notes.length, 2);
    confirm();
    assert.deepEqual(controller.getState().visibleProjects, [other]);
    assert.deepEqual(readRegistry(registryPath), { schemaVersion: 1, projects: [other] });
    assert.deepEqual(await readdir(source), ['README.md']);
    assert.equal(await readFile(path.join(source, 'README.md'), 'utf8'), 'Project contents');
});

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
        const stale = await denForgetAction(id, options, { confirm: async ({ message, initialValue }) => {
            assert.equal(initialValue, false);
            assert.ok(message.includes(before.projects[0].path));
            assert.match(message, /1 note and saved metadata/);
            scratchAction(id, { note: 'New note', registryPath });
            return true;
        } });
        assert.equal(stale, null);
        assert.equal(process.exitCode, 2);
        assert.equal(readRegistry(registryPath).projects[0].notes.length, 2);
        process.exitCode = previousExitCode;
        const removed = await denForgetAction(id, options, { confirm: async () => true });
        assert.equal(removed.id, id);
        assert.equal(readRegistry(registryPath).projects.length, 0);
        assert.ok((await stat(projectPath)).isDirectory());
    } finally {
        process.exitCode = previousExitCode;
        await rm(root, { recursive: true, force: true });
    }
});

test('F17.1 temporary Rescue filters leave cached and refreshed statistics intact', async (t) => {
    const root = await mkdtemp(path.join(tmpdir(), 'catnip-filter-stats-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    t.mock.method(console, 'log', () => {});
    const project = path.join(root, 'project');
    const options = { registryPath: path.join(root, 'registry.json'), settingsPath: path.join(root, 'settings.json') };
    await mkdir(project);
    await writeFile(path.join(project, 'app.js'), '// TODO keep');
    const { id } = adoptAction(project, options);
    assert.equal((await statsAction({ ...options, refresh: true })).tasks, 1);
    const before = await readFile(options.registryPath, 'utf8');
    const report = await rescueAction(id, { ...options, exclude: ['**'] });
    assert.equal(report.data.tasks.count, 0);
    assert.equal(await readFile(options.registryPath, 'utf8'), before);
    assert.equal((await statsAction(options)).tasks, 1);
    assert.equal((await statsAction({ ...options, refresh: true })).tasks, 1);
});

test('den edit parses metadata independently of den filters and preserves omitted fields', async (t) => {
    const root = await mkdtemp(path.join(tmpdir(), 'catnip-den-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const registryPath = path.join(root, 'registry.json');
    const entry = {
        id: 'one', name: 'demo', path: root, lifecycle: 'paused', priority: 'normal',
        tags: ['original'], favorite: false, notes: [{ id: 'old', text: 'Keep me' }], summary: null,
    };
    const other = { ...entry, id: 'two', name: 'other', path: path.join(root, 'other') };
    await writeFile(registryPath, JSON.stringify({ schemaVersion: 1, projects: [entry, other] }));
    const output = t.mock.method(console, 'log', () => {});
    const errors = t.mock.method(console, 'error', () => {});
    const previous = process.exitCode;
    const env = { ...process.env };
    t.after(() => {
        process.exitCode = previous;
        for (const key of ['CATNIP_COLOR', 'CATNIP_ANIMATION', 'NO_COLOR', 'FORCE_COLOR']) {
            if (env[key] === undefined) delete process.env[key];
            else process.env[key] = env[key];
        }
    });

    async function run(args, expected = 0) {
        const program = createProgram({ settingsReader: () => ({ color: 'auto', animation: 'auto' }) });
        const den = program.commands.find(command => command.name() === 'den');
        den.setOptionValue('registryPath', registryPath);
        den.commands.find(command => command.name() === 'edit').setOptionValue('registryPath', registryPath);
        process.exitCode = 0;
        await program.parseAsync(['node', 'catnip', 'den', ...args]);
        assert.equal(process.exitCode, expected, args.join(' '));
    }

    for (const [args, changes] of [
        [['--favorite'], { favorite: true }],
        [['--priority', 'high'], { priority: 'high' }],
        [['--name', 'renamed', '--lifecycle', 'in-progress'], { name: 'renamed', lifecycle: 'in-progress' }],
        [['--tag', 'web', '--tag', 'api'], { tags: ['web', 'api'] }],
        [['--unfavorite'], { favorite: false }],
        [['--tag', 'cli', '--favorite', '--priority', 'low'], { tags: ['cli'], favorite: true, priority: 'low' }],
    ]) {
        await run(['edit', entry.id, ...args]);
        Object.assign(entry, changes);
        assert.deepEqual(readRegistry(registryPath).projects, [entry, other]);
    }
    const before = await readFile(registryPath);
    for (const filter of [['--tag', 'cli'], ['--favorite'], ['--priority', 'low'], ['--status', 'in-progress']]) {
        await run([...filter, '--json']);
        assert.deepEqual(JSON.parse(output.mock.calls.at(-1).arguments[0]).data.projects, [entry]);
    }
    await run(['edit', entry.id], 2);
    assert.match(errors.mock.calls.at(-1).arguments[0], /Provide metadata flags/);
    await run(['edit', entry.id, '--favorite', '--unfavorite'], 2);
    await run(['edit', entry.id, '--priority', 'invalid', '--tag', 'bad'], 2);
    assert.deepEqual(await readFile(registryPath), before);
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

        const forgotten = await denForgetAction(project.id, { yes: true, interactive: false, registryPath });
        assert.equal(forgotten.id, project.id);
        assert.equal(readRegistry(registryPath).projects.length, 0);
        assert.equal((await stat(projectPath)).isDirectory(), true);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
