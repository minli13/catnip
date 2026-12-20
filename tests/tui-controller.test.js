import assert from 'node:assert/strict';
import test from 'node:test';
import stringWidth from 'string-width';

import { createTuiController } from '../lib/ui/controller.js';
import { isNarrowTerminal } from '../lib/ui/layout.js';
import { createTheme } from '../lib/ui/theme.js';
import {
    handleTuiInput,
    Header,
    LibraryFooter,
    LibraryScreen,
    NotesScreen,
    ProjectOverview,
    RescueScreen,
    sanitizeTuiText,
    TasksScreen,
    TuiText,
    WideDashboard,
} from '../lib/ui/app.js';

function makeProject(overrides = {}) {
    return {
        id: 'one',
        name: 'weather',
        path: '/weather',
        tags: ['web'],
        lifecycle: 'active',
        favorite: false,
        notes: [],
        ...overrides,
    };
}

function makeReport(project, overrides = {}) {
    const data = {
        name: project.name,
        path: project.path,
        activity: { label: 'today', source: 'git', date: '2026-12-19T00:00:00.000Z' },
        git: { branch: 'main', status: true },
        tasks: {
            count: 1,
            items: [{ file: 'src/app.js', line: 12, marker: 'TODO', text: 'handle failures' }],
        },
        latestNote: { text: 'API is ready', next: 'add error handling' },
        intelligence: {
            stack: { languages: ['JavaScript'], frameworks: ['React'] },
            readme: { present: true },
            tests: { present: true },
            docs: { present: false },
        },
        nextStep: 'Start with TODO in src/app.js:12 — handle failures',
        ...overrides.data,
    };
    return {
        schemaVersion: 1,
        command: 'rescue',
        data,
        warnings: overrides.warnings || [],
        partial: Boolean(overrides.partial),
    };
}

function makeServices(projects = [makeProject()], overrides = {}) {
    return {
        listProjects: () => projects,
        loadProjectReport: (projectPath) => makeReport(projects.find((project) => project.path === projectPath)),
        ...overrides,
    };
}

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((resolvePromise, rejectPromise) => {
        resolve = resolvePromise;
        reject = rejectPromise;
    });
    return { promise, resolve, reject };
}

function renderedText(node) {
    if (Array.isArray(node)) return node.map(renderedText).join('\n');
    if (typeof node === 'string') return node;
    if (!node || typeof node !== 'object') return '';
    if (node.type === TuiText) return node.type(node.props).props.children;
    if ([LibraryFooter, LibraryScreen, ProjectOverview].includes(node.type)) return renderedText(node.type(node.props));
    return renderedText(node.props?.children);
}

const theme = createTheme({ plain: true, isTTY: false });

test('TUI layout switches to stacked mode below the narrow threshold', () => {
    assert.equal(isNarrowTerminal(79), true);
    assert.equal(isNarrowTerminal(80), false);
});

test('wide dashboard renders a project pane, overview pane, and latest-note strip', async () => {
    const project = makeProject();
    const controller = createTuiController(makeServices([project]));
    await controller.loadLibrary();
    await controller.loadSelectedOverview();
    const state = controller.getState();
    const dashboard = WideDashboard({ state, theme, width: 100 });
    const panes = dashboard.props.children[0];
    const text = renderedText(dashboard);

    assert.equal(panes.props.flexDirection, 'row');
    assert.equal(panes.props.children.length, 2);
    assert.match(text, /Projects/);
    assert.match(text, /weather/);
    assert.match(text, /Activity: today \[git\]/);
    assert.match(text, /Git: main \| uncommitted changes/);
    assert.match(text, /LAST SCRATCH: API is ready \| NEXT: add error handling/);
});

test('wide selection updates the overview and keeps the selected project after refresh', async () => {
    const projects = [
        makeProject(),
        makeProject({ id: 'two', name: 'notes', path: '/notes', tags: ['writing'] }),
    ];
    let reportCalls = 0;
    const controller = createTuiController(makeServices(projects, {
        loadProjectReport: (projectPath) => {
            reportCalls += 1;
            return makeReport(projects.find((project) => project.path === projectPath));
        },
    }));

    await controller.loadLibrary();
    await controller.moveSelection(1, true);
    assert.equal(controller.getState().detail.project.id, 'two');
    await controller.refresh(true);
    assert.equal(controller.getState().visibleProjects[controller.getState().selectedIndex].id, 'two');
    assert.ok(reportCalls >= 2);
});

test('narrow library selection, open, and back preserve the selected project', async () => {
    const projects = [
        makeProject(),
        makeProject({ id: 'two', name: 'notes', path: '/notes', tags: [] }),
    ];
    const controller = createTuiController(makeServices(projects));
    await controller.loadLibrary();
    controller.moveSelection(1);
    assert.equal(controller.getState().visibleProjects[controller.getState().selectedIndex].id, 'two');
    assert.equal(controller.getState().detail, null);
    await controller.openSelected();
    assert.equal(controller.getState().screen, 'detail');
    assert.equal(controller.getState().detail.project.id, 'two');
    controller.back();
    assert.equal(controller.getState().screen, 'library');
    assert.equal(controller.getState().visibleProjects[controller.getState().selectedIndex].id, 'two');
});

test('controller filters projects and handles the empty search state', async () => {
    const controller = createTuiController(makeServices([
        makeProject(),
        makeProject({ id: 'two', name: 'notes', path: '/notes', tags: ['writing'] }),
    ]));
    await controller.loadLibrary();
    controller.setQuery('writing');
    assert.deepEqual(controller.getState().visibleProjects.map((project) => project.name), ['notes']);
    controller.setQuery('missing');
    assert.equal(controller.getState().visibleProjects.length, 0);
    assert.match(renderedText(LibraryScreen({ state: controller.getState(), theme, width: 40 })), /No projects match this search/);
});

test('Escape clears an active query, restores all projects, and exits search mode', async () => {
    const projects = [
        makeProject(),
        makeProject({ id: 'two', name: 'notes', path: '/notes', tags: ['writing'] }),
    ];
    const controller = createTuiController(makeServices(projects));
    await controller.loadLibrary();
    controller.setQuery('writing');
    controller.setSearchMode(true);

    controller.clearSearch();
    const state = controller.getState();
    assert.equal(state.query, '');
    assert.equal(state.searchMode, false);
    assert.deepEqual(state.visibleProjects.map((project) => project.id), ['one', 'two']);
    assert.equal(state.selectedIndex, 0);
});

test('search footer explains Escape and changes guidance while search is active', () => {
    const searching = LibraryFooter({
        state: { searchMode: true },
        theme,
        width: 80,
    });
    const browsing = LibraryFooter({
        state: { searchMode: false },
        theme,
        width: 80,
    });

    assert.match(renderedText(searching), /Esc clear search \/ return to projects/);
    assert.match(renderedText(browsing), /Enter details/);
});

test('controller ignores stale project reports after cancellation', async () => {
    let resolveReport;
    const project = makeProject();
    const controller = createTuiController(makeServices([project], {
        loadProjectReport: () => new Promise((resolve) => { resolveReport = resolve; }),
    }));

    await controller.loadLibrary();
    const request = controller.openSelected();
    controller.cancel();
    resolveReport(makeReport(project));
    await request;
    assert.equal(controller.getState().detail, null);
    assert.equal(controller.getState().overviewLoading, false);
});

test('project report failures keep the selected project and offer a retry', async () => {
    const project = makeProject();
    const controller = createTuiController(makeServices([project], {
        loadProjectReport: () => { throw new Error('project scan failed'); },
    }));

    await controller.loadLibrary();
    await controller.openSelected();
    const state = controller.getState();
    assert.equal(state.visibleProjects[state.selectedIndex].id, project.id);
    assert.match(state.error, /project scan failed/);
    assert.match(renderedText(ProjectOverview({ state, theme, width: 60 })), /Press R to retry/);
});

test('refresh preserves the current screen and reloads the selected project', async () => {
    const project = makeProject();
    let reportCalls = 0;
    const controller = createTuiController(makeServices([project], {
        loadProjectReport: () => {
            reportCalls += 1;
            return makeReport(project);
        },
    }));

    await controller.loadLibrary();
    await controller.openSelected();
    controller.showTasks();
    await controller.refresh();
    assert.equal(controller.getState().screen, 'tasks');
    assert.ok(controller.getState().detail);
    assert.equal(reportCalls, 2);
});

test('controller supports tasks, notes, settings, and explicit note editing', async () => {
    const project = makeProject();
    let savedNote;
    const controller = createTuiController(makeServices([project], {
        readSettings: () => ({ scanDepth: 1, color: 'auto', animation: 'auto' }),
        saveNote: (_project, text) => {
            savedNote = text;
            return { ...project, notes: [{ id: 'note', createdAt: 'today', text, next: null }] };
        },
    }));
    await controller.loadLibrary();
    await controller.openSelected();
    controller.showTasks();
    assert.equal(controller.getState().screen, 'tasks');
    controller.back();
    controller.showNotes();
    controller.beginNote();
    controller.appendNote('remember this');
    await controller.saveNote();
    assert.equal(savedNote, 'remember this');
    assert.equal(controller.getState().noteEditing, false);
    assert.equal(controller.getState().detail.project.notes[0].text, 'remember this');
    assert.equal(controller.getState().detail.report.data.latestNote.text, 'remember this');
    await controller.showSettings();
    assert.equal(controller.getState().screen, 'settings');
});

test('failed note save retains the draft and reports the error', async () => {
    const project = makeProject();
    const controller = createTuiController(makeServices([project], {
        saveNote: () => { throw new Error('note failed'); },
    }));
    await controller.loadLibrary();
    await controller.openSelected();
    controller.showNotes();
    controller.beginNote();
    controller.appendNote('draft');
    await controller.saveNote();
    assert.equal(controller.getState().noteDraft, 'draft');
    assert.equal(controller.getState().noteEditing, true);
    assert.match(controller.getState().error, /note failed/);
});

test('rescue results support success, partial reports, failures, and return to overview', async () => {
    const project = makeProject();
    const partialReport = makeReport(project, { partial: true, warnings: ['Some files could not be scanned.'] });
    const controller = createTuiController(makeServices([project], {
        rescue: () => partialReport,
    }));
    await controller.loadLibrary();
    await controller.openSelected();
    await controller.rescueSelected();

    assert.equal(controller.getState().screen, 'rescue');
    assert.equal(controller.getState().rescueReport.partial, true);
    const rescueText = renderedText(RescueScreen({ state: controller.getState(), theme, width: 80 }));
    assert.match(rescueText, /NEXT STEP: Start with TODO/);
    assert.match(rescueText, /partial/);
    assert.match(rescueText, /Some files could not be scanned/);
    controller.back();
    assert.equal(controller.getState().screen, 'detail');
    assert.equal(controller.getState().detail.project.id, 'one');

    const failing = createTuiController(makeServices([project], {
        rescue: () => { throw new Error('scan failed'); },
    }));
    await failing.loadLibrary();
    await failing.openSelected();
    await failing.rescueSelected();
    assert.match(failing.getState().rescueError, /scan failed/);
    assert.match(renderedText(RescueScreen({ state: failing.getState(), theme, width: 80 })), /retry/);
});

test('stale rescue success cannot replace a newer result after changing projects', async () => {
    const projects = [
        makeProject(),
        makeProject({ id: 'two', name: 'notes', path: '/notes', tags: [] }),
    ];
    const pending = [];
    const controller = createTuiController(makeServices(projects, {
        rescue: (projectPath) => {
            const request = deferred();
            pending.push({ projectPath, ...request });
            return request.promise;
        },
    }));

    await controller.loadLibrary();
    await controller.openSelected();
    const staleRequest = controller.rescueSelected();
    controller.back();
    controller.back();
    controller.moveSelection(1);
    await controller.openSelected();
    const currentRequest = controller.rescueSelected();

    pending[1].resolve(makeReport(projects[1]));
    await currentRequest;
    pending[0].resolve(makeReport(projects[0]));
    await staleRequest;

    assert.equal(controller.getState().rescueReport.data.name, 'notes');
    assert.equal(controller.getState().rescueError, null);
});

test('stale rescue failures and cancelled requests do not update current rescue state', async () => {
    const project = makeProject();
    const pending = [];
    const controller = createTuiController(makeServices([project], {
        rescue: () => {
            const request = deferred();
            pending.push(request);
            return request.promise;
        },
    }));

    await controller.loadLibrary();
    await controller.openSelected();
    const staleRequest = controller.rescueSelected();
    controller.back();
    const currentRequest = controller.rescueSelected();
    pending[1].resolve(makeReport(project));
    await currentRequest;
    pending[0].reject(new Error('stale rescue failed'));
    await staleRequest;
    assert.equal(controller.getState().rescueReport.data.name, project.name);
    assert.equal(controller.getState().rescueError, null);

    controller.back();
    const cancelledRequest = controller.rescueSelected();
    controller.cancel();
    pending[2].resolve(makeReport(project));
    await cancelledRequest;
    assert.equal(controller.getState().rescueLoading, false);
    assert.equal(controller.getState().rescueReport, null);
    assert.equal(controller.getState().rescueError, null);
});

test('task and note back guidance matches navigation from overview and rescue', async () => {
    const project = makeProject();
    for (const origin of ['detail', 'rescue']) {
        const controller = createTuiController(makeServices([project], {
            rescue: () => makeReport(project),
        }));
        await controller.loadLibrary();
        await controller.openSelected();
        if (origin === 'rescue') await controller.rescueSelected();

        controller.showTasks();
        const taskText = renderedText(TasksScreen({ state: controller.getState(), theme, width: 80 }));
        assert.match(taskText, /Esc back/);
        assert.doesNotMatch(taskText, /Esc project overview/);
        controller.back();
        assert.equal(controller.getState().screen, origin);

        controller.showNotes();
        const noteText = renderedText(NotesScreen({ state: controller.getState(), theme, width: 80 }));
        assert.match(noteText, /Esc back/);
        assert.doesNotMatch(noteText, /Esc project overview/);
        controller.back();
        assert.equal(controller.getState().screen, origin);
    }
});

test('rescue view explains loading and missing report states', () => {
    assert.match(renderedText(RescueScreen({ state: { rescueLoading: true }, theme, width: 40 })), /Preparing rescue report/);
    assert.match(renderedText(RescueScreen({ state: {}, theme, width: 40 })), /No rescue report is available/);
});

test('TUI input maps screen-specific shortcuts and disables them during text entry', () => {
    const calls = [];
    const controller = new Proxy({}, { get: (_target, name) => (...args) => calls.push([name, ...args]) });
    const key = {};
    const state = { screen: 'detail', searchMode: false, noteEditing: false, query: '', noteDraft: '' };
    const exit = () => calls.push(['exit']);

    for (const shortcut of ['h', 'r', 'o', 's', '?']) handleTuiInput(shortcut, key, state, controller, exit);
    handleTuiInput('R', key, state, controller, exit);
    assert.deepEqual(calls.map(([name]) => name), ['showTasks', 'rescueSelected', 'openEditor', 'showNotes', 'showHelp', 'refresh']);

    calls.length = 0;
    handleTuiInput('r', key, { ...state, searchMode: true }, controller, exit);
    handleTuiInput('r', key, { ...state, noteEditing: true }, controller, exit);
    assert.deepEqual(calls, [['setQuery', 'r'], ['appendNote', 'r']]);

    calls.length = 0;
    handleTuiInput('', { escape: true }, { ...state, screen: 'library', searchMode: true, query: 'weather' }, controller, exit);
    assert.deepEqual(calls, [['clearSearch']]);
});

test('TUI display sanitization removes terminal control sequences', () => {
    assert.equal(sanitizeTuiText('name\u001b[31m red\u001b[0m\u0007'), 'name red');
    assert.equal(sanitizeTuiText('one\r\ntwo\rthree\tfour\u0090'), 'one\ntwo\nthree four');
});

test('TUI rendered project, task, note, and error text wraps to terminal-cell width', () => {
    const width = 12;
    const values = [
        'FIXME investigate an unusually long task description',
        '2026-12-18 remember to verify responsive rendering',
        'A settings operation failed with a detailed error message',
        'Wide CJK text 界界 and emoji 😀👩‍💻 remain intact',
    ];

    for (const value of values) {
        const rendered = TuiText({ children: value, width }).props.children;
        assert.ok(rendered.split('\n').every((line) => stringWidth(line) <= width));
    }

    for (const [value, narrowWidth] of [['界界', 3], ['👩‍💻text', 2]]) {
        const rendered = TuiText({ children: value, width: narrowWidth }).props.children;
        const lines = rendered.split('\n');
        assert.ok(lines.every((line) => stringWidth(line) <= narrowWidth));
        assert.equal(rendered.replace(/\n/g, ''), value);
    }

    const path = 'C:\\Users\\mandy\\my  projects\\界😀👩‍💻\\nested\\project';
    const pathWidth = 8;
    const renderedPath = TuiText({ children: path, width: pathWidth }).props.children;
    assert.ok(renderedPath.split('\n').every((line) => stringWidth(line) <= pathWidth));
    assert.equal(renderedPath.replace(/\n/g, ''), path);
    assert.ok(renderedPath.split('\n').some((line) => line.includes('👩‍💻')));
});

test('TUI heading keeps semantic Ink styling through sanitization', () => {
    const headingColor = '#C4B5E0';
    const header = Header({ theme: { colors: { heading: headingColor } }, width: 40 });
    const rendered = TuiText(header.props);

    assert.equal(header.type, TuiText);
    assert.equal(rendered.props.color, headingColor);
    assert.equal(rendered.props.bold, true);
    assert.equal(rendered.props.children, ' CATNIP / PROJECT EXPLORER ');

    const plainHeader = Header({ theme: { colors: { heading: undefined } }, width: 40 });
    assert.equal(TuiText(plainHeader.props).props.color, undefined);
});
