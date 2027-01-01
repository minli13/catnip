import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { renderToString } from 'ink';
import stringWidth from 'string-width';

import { createUiServices } from '../commands/ui.js';
import { clearConfirmedHistory } from '../lib/history.js';
import { adoptProject, listProjects, updateProject } from '../lib/registry.js';
import { handleTuiInput, ProjectOverview, RescueScreen, WideDashboard } from '../lib/ui/app.js';
import { createTuiController } from '../lib/ui/controller.js';
import { createTheme } from '../lib/ui/theme.js';

const theme = createTheme({ plain: true, isTTY: false });

function render(screen, state, width = 90) {
    const text = renderToString(screen({ state, theme, width }), { columns: width });
    assert.ok(text.split('\n').every((line) => stringWidth(line) <= width));
    return text.replace(/\s+/g, ' ');
}

async function fixture(t) {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'catnip-history-ui-')));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2020, 0, 1) });
    const registryPath = path.join(root, 'registry.json');
    const file = path.join(root, 'history.json');
    const directory = path.join(root, 'app');
    fs.mkdirSync(directory);
    const source = path.join(directory, 'app.js');
    fs.writeFileSync(source, '// TODO first\n');
    const project = adoptProject(directory, {}, registryPath);
    const ui = createUiServices();
    const services = {
        listProjects: () => listProjects({}, registryPath),
        loadProjectReport: (target, filters) => ui.loadProjectReport(target, { ...filters, registryPath }),
        rescue: (target, filters) => ui.rescue(target, { ...filters, registryPath }),
        readHistory: (entry) => ui.readHistory(entry, registryPath),
        appendVisit: (entry, revision, snapshot) => ui.appendVisit(entry, revision, snapshot, registryPath),
        saveNote: (entry, text, next) => ui.saveNote(entry, text, next, registryPath),
    };
    const controller = createTuiController(services);
    const state = () => controller.getState();
    const press = (input, key = {}, exit = assert.fail) => handleTuiInput(input, key, state(), controller, exit);
    await controller.loadLibrary();
    await controller.loadSelectedOverview();
    return { controller, state, press, services, project, source, file, registryPath };
}

test('F20.5 only explicit Rescue records, and narrow and wide overviews show the saved comparison', async (t) => {
    const { controller, state, press, services, project, source, file, registryPath } = await fixture(t);
    const registry = fs.readFileSync(registryPath);
    assert.match(render(WideDashboard, state(), 120), /No recorded visits/);
    await controller.openSelected();
    await press('R');
    press('h');
    controller.back();
    assert.equal(fs.existsSync(file), false);
    await press('r');
    assert.match(render(RescueScreen, state(), 32), /First recorded visit/);
    const first = fs.readFileSync(file);
    await press('R');
    controller.back();
    fs.appendFileSync(source, '// FIXME second\n');
    await press('R');
    assert.deepEqual(fs.readFileSync(file), first);
    t.mock.timers.tick(1000);
    await press('r');
    assert.match(render(RescueScreen, state()), /Since 2020-01-01T00:00:00.000Z: 1 newly observed/);
    controller.back();
    assert.match(render(ProjectOverview, state(), 30), /1 newly observed/);
    controller.back();
    await controller.loadSelectedOverview();
    assert.match(render(WideDashboard, state(), 120), /Last visit: 2020-01-01T00:00:01.000Z/);
    assert.equal(services.readHistory(project).snapshots.length, 2);
    assert.deepEqual(fs.readFileSync(registryPath), registry);
    assert.equal(fs.readFileSync(source, 'utf8'), '// TODO first\n// FIXME second\n');
});

test('F20.5 filtered or incomplete scans retain the baseline and explain skipped visits', async (t) => {
    const { controller, state, press, file, source } = await fixture(t);
    await controller.openSelected();
    await press('r');
    controller.back();
    const first = fs.readFileSync(file);
    t.mock.timers.tick(1000);
    press('h');
    press('/');
    press('first');
    await press('', { return: true });
    controller.back();
    await press('r');
    assert.match(render(RescueScreen, state()), /Temporary task filters active. Visit not recorded/);
    press('h');
    await press('x');
    controller.back();
    controller.back();
    fs.writeFileSync(source, 'binary\0');
    await press('r');
    assert.match(render(RescueScreen, state(), 34), /Task scan incomplete. Visit not recorded/);
    assert.deepEqual(fs.readFileSync(file), first);
});

test('F20.5 Escape, quit, Ctrl+C, refresh and superseding requests invalidate pending writes', async (t) => {
    const { controller, state, press, services, project, file } = await fixture(t);
    await controller.openSelected();
    const report = await services.rescue(project.path);
    services.loadProjectReport = () => report;
    let finish;
    services.rescue = () => new Promise((resolve) => { finish = resolve; });
    for (const action of ['escape', 'q', 'ctrl-c', 'refresh']) {
        const pending = press('r');
        if (action === 'escape') press('', { escape: true });
        else if (action === 'refresh') {
            const refresh = press('R');
            finish(report);
            await refresh;
        } else {
            let exited = false;
            press(action === 'q' ? 'q' : 'c', { ctrl: action === 'ctrl-c' }, () => { exited = true; });
            assert.ok(exited);
        }
        finish(report);
        await pending;
        assert.equal(fs.existsSync(file), false);
        assert.equal(state().rescueLoading, false);
        if (state().screen === 'rescue') controller.back();
    }
    const older = press('r');
    const finishOlder = finish;
    const newer = controller.rescueSelected();
    finishOlder(report);
    await older;
    assert.equal(fs.existsSync(file), false);
    finish(report);
    await newer;
    assert.equal(services.readHistory(project).snapshots.length, 1);
});

test('F20.5 a filter request supersedes Rescue immediately while a note edit preserves its evidence', async (t) => {
    const { controller, state, press, services, project, file } = await fixture(t);
    await controller.openSelected();
    const report = await services.rescue(project.path);
    let finish, filtered;
    services.rescue = () => new Promise((resolve) => { finish = resolve; });
    services.loadProjectReport = () => new Promise((resolve) => { filtered = resolve; });
    const pending = press('r');
    press('h');
    const filtering = controller.applyFilters('defaults');
    finish(report);
    await pending;
    assert.equal(fs.existsSync(file), false);
    filtered(report);
    await filtering;
    controller.back();
    controller.back();
    const second = press('r');
    press('s');
    press('n');
    press('Saved reminder');
    await press('', { return: true });
    controller.back();
    assert.equal(state().rescueLoading, true);
    assert.equal(fs.existsSync(file), false);
    finish(report);
    await second;
    assert.equal(state().rescueReport.data.latestNote.text, 'Saved reminder');
    assert.equal(services.readHistory(project).snapshots.length, 1);
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /Saved reminder/);
});

test('F20.5 stale project identity, changed rules and a concurrent clear cannot commit a late visit', async (t) => {
    const { controller, state, press, services, project, file, registryPath } = await fixture(t);
    await controller.openSelected();
    const report = await services.rescue(project.path);
    for (const [target, evidence] of [
        [undefined, report.evidence], [project.path + '-other', report.evidence],
        [project.path, { ...report.evidence, projectId: 'different' }],
    ]) {
        services.rescue = () => ({ ...report, data: { ...report.data, path: target }, evidence });
        await press('r');
        assert.match(state().rescueError, /Project changed/);
        assert.equal(fs.existsSync(file), false);
        controller.back();
    }
    let finish;
    services.rescue = () => new Promise((resolve) => { finish = resolve; });
    const pending = press('r');
    const cleared = clearConfirmedHistory(project, null, registryPath);
    finish(report);
    await pending;
    assert.match(render(RescueScreen, state()), /Visit not recorded. History changed/);
    assert.deepEqual(services.readHistory(project), cleared);
    controller.back();
    const before = fs.readFileSync(file);
    const stale = press('r');
    updateProject(project.id, { taskFilters: { include: ['src/**'], exclude: [] } }, registryPath);
    finish(report);
    await stale;
    assert.match(render(RescueScreen, state()), /Visit not recorded. Project or filters changed/);
    assert.deepEqual(fs.readFileSync(file), before);
});

test('F20.5 unavailable history preserves the report, advice and original bytes', async (t) => {
    const { controller, state, press, file } = await fixture(t);
    fs.writeFileSync(file, '{');
    await controller.openSelected();
    await press('R');
    assert.match(render(ProjectOverview, state()), /History unavailable/);
    await press('r');
    const text = render(RescueScreen, state());
    assert.match(text, /Visit not recorded.*preserved/);
    assert.match(text, /NEXT STEP: Start with TODO/);
    assert.equal(state().rescueError, null);
    assert.equal(fs.readFileSync(file, 'utf8'), '{');
});
