import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { historyAction } from '../commands/history.js';
import { rescueAction } from '../commands/rescue.js';
import { createProgram } from '../lib/cli.js';
import { clearConfirmedHistory, readHistory } from '../lib/history.js';
import { adoptProject, updateProject } from '../lib/registry.js';
import { renderJson, renderMarkdownRescue } from '../lib/reports.js';
import { buildRescueReport } from '../lib/rescue.js';
import { findTodos } from '../lib/todos.js';

function fixture(t) {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'catnip-history-cli-')));
    const previous = process.exitCode;
    t.after(() => {
        process.exitCode = previous;
        fs.rmSync(root, { recursive: true, force: true });
    });
    t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2020, 0, 1) });
    const registryPath = path.join(root, 'registry.json');
    const history = path.join(root, 'history.json');
    const directory = path.join(root, 'app');
    fs.mkdirSync(directory);
    const source = path.join(directory, 'app.js');
    fs.writeFileSync(source, '// TODO private description\n');
    const project = adoptProject(directory, { name: 'history-demo' }, registryPath);
    const output = [];
    const errors = [];
    t.mock.method(console, 'log', (line) => output.push(line));
    t.mock.method(console, 'error', (line) => errors.push(line));
    const settingsReader = () => ({ color: 'auto', animation: 'auto' });
    async function cli(command, ...args) {
        output.length = errors.length = 0;
        process.exitCode = 0;
        t.mock.timers.tick(1000);
        const program = createProgram({ settingsReader });
        const action = program.commands.find((item) => item.name() === command);
        action.setOptionValue('registryPath', registryPath);
        action.setOptionValue('interactive', false);
        await program.parseAsync(['node', 'catnip', command, ...args]);
        return output.join('\n');
    }
    return { root, registryPath, history, directory, source, project, output, errors, cli, settingsReader };
}

test('F20.4 direct Rescue records once, compares explicit completion and lists visits offline', async (t) => {
    const { root, registryPath, history, directory, project, cli } = fixture(t);
    assert.match(await cli('history', project.id), /No recorded visits/);
    assert.equal(fs.existsSync(history), false);
    assert.match(await cli('rescue', directory), /First recorded visit/);
    const [task] = (await findTodos(directory, { project, showIds: true })).todos;
    const completedTasks = [{ id: task.id, file: task.file, line: task.line, marker: task.tag, completedAt: new Date().toISOString() }];
    const updated = updateProject(project.id, { completedTasks }, registryPath);
    assert.match(await cli('rescue', project.id), /Since 2020-01-01T00:00:02.000Z: 1 completed/);
    assert.match(await cli('rescue', project.name), /No task changes detected/);
    assert.equal(readHistory(updated, registryPath).snapshots.length, 3);
    const before = fs.readFileSync(history);
    fs.renameSync(directory, path.join(root, 'offline'));
    const listing = await cli('history', project.name);
    assert.match(listing, /04.000Z · 0 open · 0 hidden · 1 completed[\s\S]*03.000Z: No task changes[\s\S]*02.000Z: 1 completed/);
    assert.doesNotMatch(listing, /private description|app.js|[a-f0-9]{64}/);
    assert.deepEqual(fs.readFileSync(history), before);
});

test('F20.4 welcome Rescue records once, interrupted and passive reports never record', async (t) => {
    const { registryPath, directory, project, settingsReader, history } = fixture(t);
    await buildRescueReport(directory, { registryPath });
    assert.equal(fs.existsSync(history), false);
    const program = createProgram({
        interactive: () => true, settingsReader,
        welcomeMenu: async ({ actions }) => {
            await actions.rescue(directory, { registryPath, interrupted: () => true });
            assert.equal(fs.existsSync(history), false);
            await actions.rescue(directory, { registryPath, interrupted: () => false });
            return 'exit';
        },
    });
    await program.parseAsync(['node', 'catnip']);
    assert.equal(readHistory(project, registryPath).snapshots.length, 1);
});

test('F20.4 unadopted Rescue stays read-only and a busy history lock leaves the report usable', async (t) => {
    const { root, history, project, cli, errors } = fixture(t);
    const outside = path.join(root, 'outside');
    fs.mkdirSync(outside);
    assert.doesNotMatch(await cli('rescue', outside), /History:/);
    assert.equal(fs.existsSync(history), false);
    fs.writeFileSync(`${history}.lock`, '');
    const report = await cli('rescue', project.id);
    assert.match(report, /Next step:/);
    assert.doesNotMatch(report, /First recorded visit/);
    assert.match(errors[0], /Visit not recorded.*busy/);
    assert.equal(process.exitCode, 0);
    assert.equal(fs.existsSync(history), false);
});

test('F20.4 JSON and Markdown stay identical to shared renderers and bypass history', async (t) => {
    const { root, registryPath, directory, history, cli, errors } = fixture(t);
    const report = await buildRescueReport(directory, { registryPath });
    assert.equal(await cli('rescue', directory, '--json'), renderJson(report));
    assert.equal(fs.existsSync(history), false);
    fs.writeFileSync(history, '{');
    const file = path.join(root, 'export.md');
    assert.equal(await cli('rescue', directory, '--export', 'markdown'), renderMarkdownRescue(report));
    await cli('rescue', directory, '--export', 'markdown', '--output', file);
    assert.equal(fs.readFileSync(file, 'utf8'), renderMarkdownRescue(report));
    assert.deepEqual(errors, []);
    assert.equal(fs.readFileSync(history, 'utf8'), '{');
});

test('F20.4 temporary filters, failed and partial scans keep the last baseline, saved scope changes replace it', async (t) => {
    const { registryPath, history, project, source, cli } = fixture(t);
    await cli('rescue', project.id);
    const before = fs.readFileSync(history);
    for (const flags of [['--search', 'private'], ['--assignee', 'nobody'], ['--all-tasks'], ['--exclude', '**']]) {
        assert.match(await cli('rescue', project.id, ...flags), /Temporary task filters active.*not recorded/);
    }
    await cli('rescue', project.id, '--include', '../invalid');
    assert.equal(process.exitCode, 2);
    fs.writeFileSync(source, 'binary\0');
    assert.match(await cli('rescue', project.id), /Task scan incomplete.*not recorded/);
    assert.deepEqual(fs.readFileSync(history), before);
    fs.writeFileSync(source, '// TODO changed\n');
    assert.match(await cli('rescue', project.id), /1 newly observed · 1 no longer detected/);
    updateProject(project.id, { taskFilters: { include: [], exclude: ['app.js'] } }, registryPath);
    assert.match(await cli('rescue', project.id), /Scan scope changed. New baseline recorded/);
    assert.match(await cli('rescue', project.id), /No task changes detected/);
});

test('F20.4 clear requires confirmation, rejects stale consent and resets the baseline', async (t) => {
    const { registryPath, project, history, cli, errors } = fixture(t);
    await cli('rescue', project.id);
    const before = fs.readFileSync(history);
    await cli('history', project.id, '--clear');
    assert.equal(process.exitCode, 2);
    assert.match(errors[0], /requires --yes/);
    await cli('history', project.id, '--yes');
    assert.equal(process.exitCode, 2);
    const options = { registryPath, interactive: true, clear: true };
    for (const answer of [false, Symbol('cancel')]) {
        await historyAction(project.id, options, { confirm: ({ initialValue }) => {
            assert.equal(initialValue, false);
            return answer;
        } });
        assert.deepEqual(fs.readFileSync(history), before);
    }
    await historyAction(project.id, options, { confirm: async () => {
        await cli('rescue', project.id);
        return true;
    } });
    assert.equal(process.exitCode, 2);
    assert.match(errors.at(-1), /History changed/);
    assert.equal(readHistory(project, registryPath).snapshots.length, 2);
    const registry = fs.readFileSync(registryPath);
    assert.match(await cli('history', project.id, '--clear', '--yes'), /Cleared history/);
    assert.match(await cli('rescue', project.id), /First recorded visit/);
    await historyAction(project.id, options, { confirm: () => true });
    assert.deepEqual(readHistory(project, registryPath).snapshots, []);
    assert.deepEqual(fs.readFileSync(registryPath), registry);
});

test('F20.4 corrupt history and stale writes preserve Rescue and never claim a saved visit', async (t) => {
    const { registryPath, project, history, cli, output, errors } = fixture(t);
    fs.writeFileSync(history, '{');
    const report = await cli('rescue', project.id);
    assert.match(report, /Next step:/);
    assert.doesNotMatch(report, /First recorded visit/);
    assert.match(errors[0], /Visit not recorded.*preserved/);
    assert.equal(process.exitCode, 0);
    await cli('history', project.id, '--clear', '--yes');
    assert.equal(process.exitCode, 2);
    assert.equal(fs.readFileSync(history, 'utf8'), '{');
    fs.writeFileSync(history, '{"schemaVersion":1,"projects":[]}');
    await cli('rescue', project.id);
    const entry = readHistory(project, registryPath);
    t.mock.timers.tick(1000);
    output.length = 0;
    await rescueAction(project.id, { registryPath, interrupted: () => {
        clearConfirmedHistory(project, entry.revision, registryPath);
        return false;
    } });
    assert.match(errors.at(-1), /Visit not recorded.*History changed/);
    assert.deepEqual(readHistory(project, registryPath).snapshots, []);
    assert.doesNotMatch(output.join('\n'), /Since |First recorded/);
});
