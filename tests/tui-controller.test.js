import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToString } from 'ink';
import stringWidth from 'string-width';

import { createTuiController } from '../lib/ui/controller.js';
import { isNarrowTerminal } from '../lib/ui/layout.js';
import { createTheme } from '../lib/ui/theme.js';
import {
    DetailScreen,
    handleTuiInput,
    Header,
    LibraryFooter,
    LibraryScreen,
    ManageScreen,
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

test('archive filter cycles per session, retains selection and combines with search and refresh', async () => {
    const projects = [
        makeProject({ lifecycle: 'archived', tags: ['api'] }),
        makeProject({ id: 'two', name: 'blog', path: '/blog', lifecycle: 'completed', tags: ['api'] }),
        makeProject({ id: 'three', name: 'shop', path: '/shop', lifecycle: 'paused' }),
    ];
    const original = structuredClone(projects);
    const controller = createTuiController(makeServices(projects));
    const press = (input, key = {}) => handleTuiInput(input, key, controller.getState(), controller, assert.fail);
    const ids = () => controller.getState().visibleProjects.map((entry) => entry.id);
    const render = () => renderToString(LibraryScreen({ state: controller.getState(), theme, width: 24 }), { columns: 24 });
    await controller.loadLibrary();
    assert.match(render(), /All projects +3\/3/);
    const footer = renderToString(LibraryFooter({ state: controller.getState(), theme, width: 78 }), { columns: 78 });
    assert.match(footer, /a filter.*q quit/);
    controller.moveSelection(1);
    press('a');
    assert.deepEqual(ids(), ['two', 'three']);
    assert.equal(controller.getState().selectedIndex, 0);
    assert.match(render(), /Archived hidden +2\/3/);
    press('/');
    for (const letter of 'api') press(letter);
    assert.equal(controller.getState().query, 'api');
    assert.deepEqual(ids(), ['two']);
    press('', { return: true });
    press('a');
    await controller.refresh();
    assert.deepEqual(ids(), ['one']);
    assert.equal(controller.getState().query, 'api');
    assert.match(render(), /Archived only +1\/3/);
    press('/');
    press('z');
    assert.deepEqual(ids(), []);
    assert.ok(render().split('\n').every((line) => stringWidth(line) <= 24));
    press('', { escape: true });
    assert.deepEqual(ids(), ['one']);
    await controller.openSelected();
    press('a');
    controller.back();
    assert.deepEqual(ids(), ['one']);
    press('a');
    assert.deepEqual(ids(), ['one', 'two', 'three']);
    press('a');
    const nextSession = createTuiController(makeServices(projects));
    await nextSession.loadLibrary();
    assert.deepEqual(nextSession.getState().visibleProjects, original);
    assert.deepEqual(projects, original);
});

test('archive filter ignores late reports and handles archive, restore and removal leaving the view empty', async () => {
    let projects = [makeProject({ lifecycle: 'paused' })];
    const pending = deferred();
    const controller = createTuiController(makeServices(projects, {
        listProjects: () => projects,
        loadProjectReport: () => pending.promise,
        changeLifecycle(entry, lifecycle) {
            projects = [{ ...entry, lifecycle }];
            return projects;
        },
        removeConfirmedProject: () => [makeProject({ id: 'other', lifecycle: 'archived' })],
    }));
    const render = () => renderedText(LibraryScreen({ state: controller.getState(), theme, width: 80 }));
    const confirm = () => {
        controller.moveManage(1);
        controller.selectManage();
    };
    await controller.loadLibrary();
    const loading = controller.loadSelectedOverview();
    controller.cycleArchiveFilter();
    controller.cycleArchiveFilter();
    pending.resolve(makeReport(projects[0]));
    await loading;
    assert.equal(controller.getState().detail, null);
    assert.match(render(), /No archived projects/);
    assert.doesNotMatch(renderedText(LibraryFooter({ state: controller.getState(), theme, width: 78 })), /Enter details/);
    controller.cycleArchiveFilter();
    controller.cycleArchiveFilter();
    await controller.openSelected();
    controller.showManage();
    controller.selectManage();
    confirm();
    assert.equal(controller.getState().screen, 'library');
    assert.equal(controller.getState().selectedIndex, 0);
    assert.match(render(), /All projects are archived/);
    assert.doesNotMatch(render(), /catnip adopt/);
    controller.cycleArchiveFilter();
    await controller.openSelected();
    controller.showManage();
    controller.selectManage();
    controller.selectManage();
    confirm();
    assert.equal(controller.getState().screen, 'library');
    assert.equal(projects[0].lifecycle, 'planned');
    assert.match(render(), /No archived projects/);
    controller.cycleArchiveFilter();
    controller.cycleArchiveFilter();
    await controller.openSelected();
    controller.showManage();
    controller.moveManage(1);
    controller.selectManage();
    confirm();
    assert.match(render(), /All projects are archived/);
    assert.equal(controller.getState().visibleProjects.length, 0);
    controller.cycleArchiveFilter();
    assert.equal(controller.getState().visibleProjects[0].id, 'other');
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

test('F09-R02 refresh cannot redirect notes to the next visible project', async () => {
    const first = makeProject();
    const other = makeProject({ id: 'two', path: '/two' });
    let projects = [first, other];
    const controller = createTuiController(makeServices(projects, { listProjects: () => projects }));
    await controller.loadLibrary();
    controller.cycleArchiveFilter();
    await controller.openSelected();
    controller.showNotes();
    projects = [{ ...first, lifecycle: 'archived' }, other];
    await controller.refresh();
    const state = controller.getState();
    assert.equal(state.screen, 'library');
    assert.equal(state.detail, null);
    assert.match(state.libraryMessage, /hidden/i);
    assert.deepEqual(state.visibleProjects, [other]);
    controller.back();
    assert.equal(controller.getState().screen, 'library');
});

test('F09-R02 refresh follows the open ID across reordering and leaves notes on removal', async () => {
    const first = makeProject();
    const second = makeProject({ id: 'two', path: '/two' });
    let projects = [first, second];
    const controller = createTuiController(makeServices(projects, { listProjects: () => projects }));
    await controller.loadLibrary();
    await controller.openSelected();
    controller.showNotes();
    projects = [second, first];
    await controller.refresh(true);
    assert.equal(controller.getState().selectedIndex, 1);
    assert.equal(controller.getState().detail.project.id, first.id);
    assert.equal(controller.getState().screen, 'notes');
    projects = [second];
    await controller.refresh(true);
    assert.equal(controller.getState().screen, 'library');
    assert.equal(controller.getState().selectedIndex, 0);
    assert.match(controller.getState().libraryMessage, /no longer in the library/);
});

test('F09-R03 saving a note that leaves the view cannot open Manage for the next project', async () => {
    const first = makeProject();
    const other = makeProject({ id: 'two', path: '/two' });
    const controller = createTuiController(makeServices([first, other], {
        saveNote: (entry, text) => ({ ...entry, lifecycle: 'archived', notes: [{ text }] }),
    }));
    await controller.loadLibrary();
    controller.cycleArchiveFilter();
    await controller.openSelected();
    controller.showNotes();
    controller.beginNote();
    controller.appendNote('Draft');
    await controller.saveNote();
    const state = controller.getState();
    assert.equal(state.screen, 'library');
    assert.equal(state.noteEditing, false);
    assert.equal(state.noteDraft, '');
    assert.equal(state.projects[0].notes[0].text, 'Draft');
    assert.deepEqual(state.visibleProjects, [other]);
    controller.back();
    controller.showManage();
    assert.equal(controller.getState().screen, 'library');
});

test('F09-R04 refresh clears obsolete archive notices', async () => {
    const project = makeProject();
    const controller = createTuiController(makeServices([project], {
        changeLifecycle: (entry, lifecycle) => [{ ...entry, lifecycle }],
    }));
    await controller.loadLibrary();
    controller.cycleArchiveFilter();
    await controller.openSelected();
    controller.showManage();
    controller.selectManage();
    controller.moveManage(1);
    controller.selectManage();
    assert.match(controller.getState().libraryMessage, /archived/);
    await controller.refresh();
    assert.deepEqual(controller.getState().visibleProjects, [project]);
    assert.equal(controller.getState().libraryMessage, null);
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

test('a late Rescue response keeps the note saved while the report was loading', async () => {
    const project = makeProject();
    const pending = deferred();
    const controller = createTuiController(makeServices([project], {
        rescue: () => pending.promise,
        saveNote: (entry, text) => ({ ...entry, notes: [{ id: 'new', text }] }),
    }));
    await controller.loadLibrary();
    await controller.openSelected();
    const rescue = controller.rescueSelected();
    controller.showNotes();
    controller.beginNote();
    controller.appendNote('New reminder');
    await controller.saveNote();
    pending.resolve(makeReport(project));
    await rescue;
    assert.equal(controller.getState().rescueReport.data.latestNote.text, 'New reminder');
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

test('Manage previews the selected registry entry without changing projects or launching an editor', async () => {
    const projects = [makeProject(), makeProject({
        id: 'two', path: '/second', priority: 'high', tags: ['web', 'api'], notes: [{ text: 'private note' }],
    })];
    const original = structuredClone(projects);
    const controller = createTuiController(makeServices(projects, {
        openEditor: () => assert.fail('Unexpected editor launch'),
        saveNote: () => assert.fail('Unexpected note write'),
    }));
    const press = (input, key = {}) => handleTuiInput(input, key, controller.getState(), controller, assert.fail);
    const render = () => renderedText(ManageScreen({ state: controller.getState(), theme, width: 80 }));
    await controller.loadLibrary();
    press('m');
    assert.equal(controller.getState().screen, 'library');
    controller.moveSelection(1);
    await controller.openSelected();
    assert.match(renderedText(DetailScreen({ state: controller.getState(), theme, width: 100 })), /m manage/);
    press('m');
    assert.equal(controller.getState().screen, 'manage');
    assert.equal(controller.getState().manageId, 'two');
    const text = render();
    for (const value of ['/second', 'high', 'web, api', 'Notes     1', '❯ Archive project']) {
        assert.ok(text.includes(value), value);
    }
    assert.doesNotMatch(text, /private note/);
    press('', { return: true });
    assert.match(render(), /❯ Cancel/);
    press('', { return: true });
    press('', { downArrow: true });
    assert.match(render(), /❯ Remove from library/);
    for (const input of ['o', 'h', 'r', 's', 'R', 'm']) press(input);
    press('', { return: true });
    assert.match(render(), /❯ Keep project/);
    assert.match(render(), /Permanently removes 1 note and saved metadata/);
    assert.doesNotMatch(render(), /private note/);
    press('', { return: true });
    assert.match(render(), /❯ Remove from library/);
    press('', { return: true });
    press('', { downArrow: true });
    press('', { escape: true });
    assert.match(render(), /❯ Remove from library/);
    press('', { downArrow: true });
    press('', { downArrow: true });
    assert.match(render(), /❯ Back/);
    press('', { return: true });
    assert.equal(controller.getState().screen, 'detail');
    assert.equal(controller.getState().selectedIndex, 1);
    press('m');
    assert.equal(controller.getState().manageIndex, 0);
    press('', { escape: true });
    press('', { escape: true });
    assert.equal(controller.getState().screen, 'library');
    assert.deepEqual(projects, original);
});

test('Manage works after a failed report and preserves the error on return', async () => {
    const project = makeProject({
        lifecycle: 'archived', name: '\x1b[31mold-blog', tags: [], priority: 'low',
        notes: [{ text: 'Draft ready' }],
    });
    const controller = createTuiController(makeServices([project], {
        loadProjectReport: () => { throw new Error('Missing directory'); },
    }));
    await controller.loadLibrary();
    await controller.loadSelectedOverview();
    assert.match(renderedText(WideDashboard({ state: controller.getState(), theme, width: 80 })), /LAST SCRATCH: Draft ready/);
    await controller.openSelected();
    assert.match(renderedText(DetailScreen({ state: controller.getState(), theme, width: 80 })), /m manage/);
    controller.showManage();
    const text = renderToString(ManageScreen({ state: controller.getState(), theme, width: 24 }), { columns: 24 });
    assert.match(text, /Restore project/);
    assert.match(text, /old-blog/);
    assert.match(text, /Tags +None/);
    assert.doesNotMatch(text, /\x1b|Archive project/);
    assert.ok(text.split('\n').every((line) => stringWidth(line) <= 24));
    controller.back();
    assert.equal(controller.getState().error, 'Missing directory');
    assert.equal(controller.getState().screen, 'detail');
});

test('Manage does not interrupt a pending overview or change its selection', async () => {
    const project = makeProject({ lifecycle: 'planned' });
    const pending = deferred();
    const controller = createTuiController(makeServices([project], {
        loadProjectReport: () => pending.promise,
        changeLifecycle: (expected, lifecycle) => [{ ...expected, lifecycle }],
    }));
    await controller.loadLibrary();
    const opening = controller.openSelected();
    controller.showManage();
    controller.moveManage(1);
    controller.moveManage(-1);
    assert.equal(controller.getState().manageIndex, 0);
    controller.selectManage();
    controller.moveManage(1);
    controller.selectManage();
    controller.back();
    pending.resolve(makeReport(project));
    await opening;
    assert.equal(controller.getState().detail.project.id, project.id);
    assert.equal(controller.getState().detail.project.lifecycle, 'archived');
    assert.equal(controller.getState().screen, 'detail');
});

test('Manage confirms lifecycle changes and retains the selected ID and search across reordering', async () => {
    const other = makeProject({ lifecycle: 'planned' });
    const project = makeProject({ id: 'two', path: '/second', lifecycle: 'paused', notes: [{ text: 'secret' }] });
    const writes = [];
    const controller = createTuiController(makeServices([other, project], {
        changeLifecycle(expected, lifecycle) {
            writes.push([expected.id, lifecycle]);
            return [{ ...expected, lifecycle }, other];
        },
    }));
    const press = (key) => handleTuiInput('', { [key]: true }, controller.getState(), controller, assert.fail);
    const render = () => renderToString(ManageScreen({ state: controller.getState(), theme, width: 24 }), { columns: 24 });
    await controller.loadLibrary();
    controller.setQuery('web');
    controller.moveSelection(1);
    await controller.openSelected();
    controller.showManage();
    press('return');
    const screen = render();
    assert.match(screen, /paused → archived/);
    assert.match(screen, /\/second/);
    assert.doesNotMatch(screen, /secret/);
    assert.ok(screen.split('\n').every((line) => stringWidth(line) <= 24));
    press('downArrow');
    press('escape');
    assert.deepEqual(writes, []);
    press('return');
    press('downArrow');
    press('return');
    assert.match(render(), /Restore project/);
    assert.equal(controller.getState().selectedIndex, 0);
    assert.equal(controller.getState().query, 'web');
    assert.equal(controller.getState().detail.project.lifecycle, 'archived');
    press('return');
    assert.match(render(), /planned[\s\S]*in-progress[\s\S]*paused[\s\S]*completed/);
    press('downArrow');
    press('downArrow');
    press('return');
    assert.match(render(), /❯ Cancel/);
    press('return');
    assert.match(render(), /❯ paused/);
    press('return');
    press('downArrow');
    press('return');
    assert.deepEqual(writes, [['two', 'archived'], ['two', 'paused']]);
    press('escape');
    assert.deepEqual(controller.getState().detail.project, project);
});

test('Manage keeps a missing project visible after failure and Ctrl+C never confirms', async () => {
    const project = makeProject({ lifecycle: 'planned' });
    let writes = 0;
    const controller = createTuiController(makeServices([project], {
        loadProjectReport() { throw new Error('Missing directory'); },
        changeLifecycle() { writes++; throw new Error('Registry locked'); },
    }));
    await controller.loadLibrary();
    await controller.openSelected();
    controller.showManage();
    controller.selectManage();
    controller.moveManage(1);
    let exited = false;
    handleTuiInput('c', { ctrl: true }, controller.getState(), controller, () => { exited = true; });
    assert.ok(exited);
    assert.equal(writes, 0);
    controller.selectManage();
    const state = controller.getState();
    assert.equal(writes, 1);
    assert.match(renderedText(ManageScreen({ state, theme, width: 80 })), /Registry locked/);
    assert.deepEqual(state.visibleProjects, [project]);
    assert.equal(state.error, 'Missing directory');
});

test('a changed library selection cannot redirect a pending removal', async () => {
    const first = makeProject();
    const second = makeProject({ id: 'two', path: '/second' });
    let projects = [first, second];
    let attempts = 0;
    const controller = createTuiController(makeServices(projects, {
        listProjects: () => projects,
        removeConfirmedProject() { attempts++; return []; },
    }));
    await controller.loadLibrary();
    await controller.openSelected();
    controller.showManage();
    controller.moveManage(1);
    controller.selectManage();
    controller.moveManage(1);
    projects = [second];
    await controller.loadLibrary();
    controller.selectManage();
    assert.equal(attempts, 0);
    assert.deepEqual(controller.getState().visibleProjects, [second]);
    controller.back();
    controller.back();
    controller.back();
    assert.equal(controller.getState().screen, 'library');
});

test('Remove confirms by ID, preserves filtered selection and ignores late reports', async () => {
    const first = makeProject();
    const second = makeProject({ id: 'two', path: '/second', notes: [{ text: 'a' }, { text: 'b' }] });
    const hidden = makeProject({ id: 'three', tags: [], path: '/other' });
    const pending = deferred();
    const removed = [];
    const controller = createTuiController(makeServices([first, second, hidden], {
        loadProjectReport: () => pending.promise,
        removeConfirmedProject(entry) {
            removed.push(entry.id);
            return [first, hidden];
        },
    }));
    const press = (key) => handleTuiInput('', { [key]: true }, controller.getState(), controller, assert.fail);
    await controller.loadLibrary();
    controller.setQuery('web');
    controller.moveSelection(1);
    const opening = controller.openSelected();
    controller.showManage();
    press('downArrow');
    press('return');
    const text = renderToString(ManageScreen({ state: controller.getState(), theme, width: 24 }), { columns: 24 });
    assert.ok(text.split('\n').every((line) => stringWidth(line) <= 24));
    assert.match(text, /\/second/);
    assert.match(text.replace(/\s+/g, ' '), /2 notes and saved metadata. Project files stay on disk/);
    press('downArrow');
    let exited = false;
    handleTuiInput('c', { ctrl: true }, controller.getState(), controller, () => { exited = true; });
    assert.ok(exited);
    assert.deepEqual(removed, []);
    press('return');
    pending.resolve(makeReport(second));
    await opening;
    const state = controller.getState();
    assert.deepEqual(removed, ['two']);
    assert.equal(state.screen, 'library');
    assert.equal(state.detail, null);
    assert.equal(state.selectedIndex, 0);
    assert.equal(state.query, 'web');
    assert.deepEqual(state.visibleProjects, [first]);
    assert.deepEqual(state.projects, [first, hidden]);
    press('escape');
    assert.equal(controller.getState().screen, 'library');
});

test('Remove keeps a missing entry on write failure and clears the last project after retry', async () => {
    const project = makeProject({ lifecycle: 'archived' });
    let attempts = 0;
    const controller = createTuiController(makeServices([project], {
        loadProjectReport() { throw new Error('Missing folder'); },
        removeConfirmedProject() {
            if (++attempts === 1) throw new Error('Registry locked');
            return [];
        },
    }));
    await controller.loadLibrary();
    controller.setQuery('web');
    await controller.openSelected();
    controller.showManage();
    controller.moveManage(1);
    const confirm = () => {
        controller.selectManage();
        controller.moveManage(1);
        controller.selectManage();
    };
    confirm();
    assert.match(controller.getState().manageMessage, /Registry locked/);
    assert.deepEqual(controller.getState().projects, [project]);
    confirm();
    const state = controller.getState();
    assert.equal(state.error, null);
    assert.equal(state.query, '');
    assert.deepEqual(state.projects, []);
    assert.match(renderedText(LibraryScreen({ state, theme, width: 80 })), /No adopted projects yet/);
    const footer = renderToString(LibraryFooter({ state, theme, width: 80 }));
    assert.match(footer, /R refresh/);
    assert.doesNotMatch(footer, /Enter open|Enter details/);
});
