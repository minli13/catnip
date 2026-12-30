import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { renderToString } from 'ink';
import stringWidth from 'string-width';

import { addNote, editNote, removeConfirmedNote, resolveNote } from '../lib/notes.js';
import { readRegistry, updateProject, updateRegistry } from '../lib/registry.js';
import { withJsonFileLock } from '../lib/storage.js';
import { scratchAction } from '../commands/scratch.js';
import { createUiServices } from '../commands/ui.js';
import { createTuiController } from '../lib/ui/controller.js';
import { editField, startEditor } from '../lib/ui/note-editor.js';
import { handleTuiInput, NotesScreen } from '../lib/ui/app.js';
import { createTheme } from '../lib/ui/theme.js';
import { createProgram } from '../lib/cli.js';
import { buildRescueReport } from '../lib/rescue.js';
import { renderJson } from '../lib/reports.js';
import { denAction } from '../commands/den.js';

async function fixture(t) {
    const root = await mkdtemp(path.join(await realpath(tmpdir()), 'catnip-notes-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const registryPath = path.join(root, 'registry.json');
    const project = {
        id: 'one', name: 'demo', path: path.join(root, 'missing'), lifecycle: 'paused',
        priority: 'normal', tags: ['web'], notes: [
            { id: 'first', createdAt: '2026-01-01T00:00:00Z', text: 'Private draft', next: 'Test' },
            { id: 'second', createdAt: '2026-01-02T00:00:00Z', text: 'Latest', next: null },
        ],
    };
    const other = { ...project, id: 'two', path: root, notes: [{ ...project.notes[0], id: 'foreign' }] };
    await writeFile(registryPath, JSON.stringify({ schemaVersion: 1, projects: [project, other] }));
    const options = { registryPath, now: () => Date.UTC(2026, 0, 3) };
    return { project, other, options, registryPath };
}

async function dashboard(t) {
    const context = await fixture(t);
    const { registryPath, options } = context;
    const services = createUiServices();
    const read = () => readRegistry(registryPath).projects[0];
    const report = () => ({ command: 'rescue', data: { tasks: { items: [] }, latestNote: read().notes.at(-1) } });
    const controller = createTuiController({
        listProjects: () => readRegistry(registryPath).projects,
        loadProjectReport: report, rescue: report,
        saveNote: (project, text, next) => services.saveNote(project, text, next, registryPath),
        editNote: (project, id, fields) => services.editNote(project, id, fields, options),
        removeNote: (project, id) => services.removeNote(project, id, options),
    });
    await controller.loadLibrary();
    await controller.openSelected();
    await controller.rescueSelected();
    controller.showNotes();
    const state = () => controller.getState();
    const press = (input, key = {}) => handleTuiInput(input, key, state(), controller, assert.fail, true, 24, 18);
    const key = (name) => press('', { [name]: true });
    const render = (width = 36, height = 24) => renderToString(NotesScreen({
        state: state(), theme: createTheme({ plain: true }), width, height,
    }), { columns: width });
    return { ...context, read, state, press, key, render };
}

for (const flag of ['--remove', '--edit']) {
    test(`F10-R01 reject repeated ${flag} before touching the registry`, async (t) => {
        const { registryPath } = await fixture(t);
        const previous = process.exitCode;
        t.after(() => { process.exitCode = previous; });
        const errors = [];
        t.mock.method(console, 'error', (message) => errors.push(message));
        const before = await readFile(registryPath);
        for (const target of ['second', 'first']) {
            const program = createProgram({ settingsReader: () => ({ color: 'auto', animation: 'auto' }) });
            const scratch = program.commands.find((command) => command.name() === 'scratch');
            scratch.setOptionValue('registryPath', registryPath);
            const args = flag === '--remove' ? ['--yes'] : ['--note', 'Private update'];
            await program.parseAsync(['node', 'catnip', 'scratch', 'one', flag, 'first', flag + '=' + target, ...args]);
            assert.equal(process.exitCode, 2);
            assert.match(errors.at(-1), /only once/);
            assert.deepEqual(await readFile(registryPath), before);
            process.exitCode = previous;
        }
    });
}

for (const change of ['edit', 'remove', 'project']) {
    test(`F10-R02 discard after continuing a conflict reloads an external ${change}`, async (t) => {
        const { press, key, state, project, options, registryPath, read } = await dashboard(t);
        press('e');
        press('!');
        if (change === 'edit') editNote(project, 'second', { text: 'Remote' }, options);
        if (change === 'remove') removeConfirmedNote(project, 'second', options);
        if (change === 'project') updateRegistry(({ projects }) => projects.shift(), registryPath);
        await key('return');
        key('escape');
        key('escape');
        assert.equal(state().noteDialog, 'discard');
        key('downArrow');
        await key('return');
        if (change === 'project') {
            assert.equal(state().screen, 'library');
            assert.equal(state().detail, null);
        } else {
            assert.deepEqual(state().detail.project.notes, read().notes);
            assert.deepEqual(state().detail.report.data.latestNote, read().notes.at(-1));
            assert.deepEqual(state().rescueReport.data.latestNote, read().notes.at(-1));
        }
    });
}

test('F10-R02 reverting a conflicting draft before exit still reloads the saved note', async (t) => {
    const { press, key, state, project, options } = await dashboard(t);
    press('e');
    press('!');
    editNote(project, 'second', { text: 'Saved elsewhere' }, options);
    await key('return');
    key('escape');
    key('backspace');
    await key('escape');
    assert.equal(state().noteEditing, false);
    assert.equal(state().detail.project.notes.at(-1).text, 'Saved elsewhere');
});

test('F10-R03 cursor snaps past new graphemes on insert, delete and backspace', () => {
    for (const [initial, prefix, insert, expected] of [
        ['🇸', '', '🇺', '🇺🇸'], ['💻', '👩', '\u200d', '👩‍💻'], ['\u0301', '', 'e', 'e\u0301'],
    ]) {
        let editor = startEditor({ text: prefix + initial + 'abcd' });
        editor.noteCursor = prefix.length;
        editor = { ...editor, ...editField(editor, 'insert', insert) };
        assert.equal(editor.noteCursor, expected.length);
        assert.equal(editField(editor, 'delete').noteDraft, expected + 'bcd');
        assert.equal(editField(editor, 'backspace').noteDraft, 'abcd');
    }
    for (const operation of ['delete', 'backspace']) {
        const editor = startEditor({ text: '🇺x🇸abcd' });
        editor.noteCursor = operation === 'delete' ? 2 : 3;
        const joined = { ...editor, ...editField(editor, operation) };
        assert.equal(joined.noteCursor, 4);
        assert.equal(editField(joined, 'delete').noteDraft, '🇺🇸bcd');
    }
});

test('F10-R04 long fields keep the cursor and controls visible across resizes', async (t) => {
    const { press, key, render } = await dashboard(t);
    press('e');
    for (const field of ['note', 'next']) {
        if (field === 'next') key('tab');
        press('w'.repeat(800));
        for (const operation of ['home', 'rightArrow', 'end', 'leftArrow']) {
            key(operation);
            for (const [width, height] of [[24, 18], [36, 14], [80, 24]]) {
                const screen = render(width, height);
                assert.ok(screen.split('\n').length <= height - 3);
                assert.match(screen, /▏/);
                assert.match(screen, /Enter save/);
                assert.ok(screen.split('\n').every((row) => stringWidth(row) <= width));
            }
        }
    }
});

test('F10-R04 list accounts for header wrapping and side padding on a 24-column terminal', async (t) => {
    const { press, render, project, options } = await dashboard(t);
    editNote(project, 'second', { text: 'w'.repeat(110), next: 'Test discounts' }, options);
    await press('R');
    const screen = render(22, 18);
    assert.ok(screen.split('\n').length <= 14);
    assert.match(screen, /Esc back/);
});

test('F10-R04 oversized notes and removal previews can be paged without losing the confirmation', async (t) => {
    const { press, key, render, state } = await dashboard(t);
    press('e');
    press('w'.repeat(800) + 'TAIL');
    await key('return');
    for (const removing of [false, true]) {
        if (removing) press('d');
        const screen = render(24, 18);
        assert.ok(screen.split('\n').length <= 15);
        assert.match(screen, /Pg/);
        if (removing) assert.match(screen, /Permanent removal/);
        for (let i = 0; i < 40 && !render(24, 18).includes('TAIL'); i++) key('pageDown');
        assert.match(render(24, 18), /TAIL/);
        key('pageUp');
        assert.doesNotMatch(render(24, 18), /TAIL/);
        if (removing) assert.match(render(24, 18), /❯ Keep note/);
        assert.equal(state().noteIndex, 1);
    }
});

test('dashboard edits prefilled fields by grapheme, retains order and updates both latest-note views', async (t) => {
    const { read, state, press, key, render } = await dashboard(t);
    assert.equal(state().noteIndex, 1);
    key('upArrow');
    press('e');
    assert.equal(state().noteDraft, 'Private draft');
    assert.equal(state().nextDraft, 'Test');
    key('home');
    press('👩‍💻');
    key('backspace');
    key('rightArrow');
    key('delete');
    key('end');
    press('!');
    key('tab');
    for (let i = 0; i < 4; i++) key('backspace');
    await key('return');
    assert.equal(read().notes[0].text, 'Pivate draft!');
    assert.equal(read().notes[0].next, null);
    assert.equal(state().noteIndex, 0);
    assert.equal(state().rescueReport.data.latestNote.id, 'second');
    assert.match(render(), /Edited/);
    press('n');
    await key('return');
    assert.match(render(), /cannot be blank/);
    for (const letter of 'qdemR') press(letter);
    key('tab');
    press('Check discounts');
    assert.ok(render(24).split('\n').every((line) => stringWidth(line) <= 24));
    await key('return');
    const latest = read().notes.at(-1);
    assert.equal(latest.text, 'qdemR');
    assert.equal(latest.next, 'Check discounts');
    assert.equal(state().noteIndex, 2);
    assert.deepEqual(state().detail.report.data.latestNote, latest);
    assert.deepEqual(state().rescueReport.data.latestNote, latest);
    press('e');
    key('escape');
    assert.equal(state().noteEditing, false);
    key('escape');
    assert.equal(state().screen, 'rescue');
});

test('refresh follows note IDs through long lists and discard reloads the latest saved version', async (t) => {
    const { registryPath, state, render, press, key, read, options } = await dashboard(t);
    updateRegistry(({ projects }) => {
        const notes = projects[0].notes;
        notes.shift();
        for (let i = 0; i < 30; i++) {
            notes.push({ id: 'more-' + i, createdAt: 'today', text: '\x1b[31mNote ' + i + ' 🍵'.repeat(12) });
        }
    }, registryPath);
    await press('R');
    assert.equal(state().noteIndex, 0);
    key('downArrow');
    const screen = render(24);
    assert.match(screen, /Note 0/);
    assert.doesNotMatch(screen, /\x1b|Note 29/);
    assert.ok(screen.split('\n').every((row) => stringWidth(row) <= 24));
    press('e');
    press('!');
    editNote(read(), 'more-0', { text: 'Saved elsewhere' }, options);
    await key('return');
    for (let i = 0; i < 3; i++) key('downArrow');
    await key('return');
    assert.equal(state().noteEditing, false);
    assert.equal(state().noteIndex, 1);
    assert.match(render(), /Saved elsewhere/);
});

test('discard and failed saves retain both fields and the cursor until explicit discard', async (t) => {
    const { state, press, key, render, registryPath } = await dashboard(t);
    const before = await readFile(registryPath);
    press('e');
    press('!');
    key('tab');
    press('Check');
    key('leftArrow');
    withJsonFileLock(registryPath, () => key('return'));
    assert.match(state().error, /busy/);
    key('escape');
    assert.match(render(), /❯ Continue editing/);
    await key('return');
    assert.equal(state().noteDraft, 'Latest!');
    assert.equal(state().nextDraft, 'Check');
    assert.equal(state().noteCursor, 4);
    assert.equal(state().noteField, 'nextDraft');
    key('escape');
    key('downArrow');
    key('escape');
    assert.equal(state().noteEditing, true);
    key('escape');
    key('downArrow');
    await key('return');
    assert.equal(state().noteEditing, false);
    assert.equal(state().noteDraft, '');
    assert.deepEqual(await readFile(registryPath), before);
});

test('note removal defaults to keep, rejects stale approval and refreshes Rescue through the last note', async (t) => {
    const { state, press, key, render, read, project, options } = await dashboard(t);
    press('d');
    assert.match(render(), /❯ Keep note/);
    await key('return');
    assert.equal(read().notes.length, 2);
    press('d');
    key('downArrow');
    key('escape');
    assert.equal(read().notes.length, 2);
    press('d');
    editNote(project, 'second', { text: 'Updated elsewhere' }, options);
    key('downArrow');
    await key('return');
    assert.match(render(), /Removal cancelled/);
    assert.equal(read().notes.length, 2);
    press('d');
    assert.match(render(), /Updated elsewhere/);
    key('downArrow');
    await key('return');
    assert.equal(state().noteIndex, 0);
    assert.equal(state().rescueReport.data.latestNote.id, 'first');
    press('d');
    assert.match(render(), /last scratch note/);
    key('downArrow');
    await key('return');
    assert.equal(state().rescueReport.data.latestNote, null);
    assert.equal(state().detail.report.data.latestNote, null);
    press('d');
    press('e');
    assert.match(render(), /No scratch notes/);
    assert.deepEqual(read().notes, []);
});

test('a conflict supports read-only comparison, repeat protection and saving a fresh copy', async (t) => {
    const { state, press, key, render, read, project, options } = await dashboard(t);
    press('e');
    press(' draft');
    editNote(project, 'second', { text: 'External' }, options);
    await key('return');
    assert.equal(state().noteDialog, 'changed');
    key('downArrow');
    await key('return');
    assert.match(render(), /External/);
    assert.match(render(), /Latest draft/);
    key('escape');
    key('escape');
    await key('return');
    assert.equal(state().noteDialog, 'changed');
    key('downArrow');
    key('downArrow');
    await key('return');
    assert.deepEqual(read().notes.map((item) => item.text), ['Private draft', 'External', 'Latest draft']);
    assert.notEqual(read().notes.at(-1).id, 'second');
    assert.equal(state().noteIndex, 2);
});

test('missing note allows recovery, missing project blocks redirected saves', async (t) => {
    const { state, press, key, render, project, options, registryPath } = await dashboard(t);
    press('e');
    press('!');
    removeConfirmedNote(project, 'second', options);
    await key('return');
    assert.equal(state().noteDialog, 'missing');
    assert.match(render(), /Save draft as a new note/);
    updateRegistry((registry) => { registry.projects.shift(); }, registryPath);
    key('downArrow');
    await key('return');
    assert.equal(state().noteDialog, 'project');
    assert.doesNotMatch(render(), /Save draft as/);
    key('escape');
    assert.equal(state().noteDraft, 'Latest!');
    await key('return');
    key('downArrow');
    await key('return');
    assert.equal(state().screen, 'library');
    assert.equal(state().noteEditing, false);
    assert.equal(state().visibleProjects[0].id, 'two');
    assert.equal(readRegistry(registryPath).projects[0].notes.length, 1);
});

test('Commander edits and removes by full ID and keeps Rescue and den JSON compatible', async (t) => {
    const { project, registryPath } = await fixture(t);
    await mkdir(project.path);
    const source = path.join(project.path, 'README.md');
    await writeFile(source, '# Sample');
    const output = [];
    t.mock.method(console, 'log', (line) => output.push(line));
    const run = async (...args) => {
        const program = createProgram({ settingsReader: () => ({ color: 'auto', animation: 'auto' }) });
        const scratch = program.commands.find((command) => command.name() === 'scratch');
        scratch.setOptionValue('registryPath', registryPath);
        scratch.setOptionValue('interactive', false);
        await program.parseAsync(['node', 'catnip', 'scratch', project.id, ...args]);
    };
    const rescue = async () => JSON.parse(renderJson(await buildRescueReport(project.path, { registryPath }))).data.latestNote;
    await run('--note', 'Cart', '--next', 'Test');
    const id = readRegistry(registryPath).projects[0].notes.at(-1).id;
    await run('--list', '--show-ids');
    assert.ok(output.at(-1).startsWith('[' + id + ']'));
    await run('--edit', id, '--note', 'Verified', '--clear-next');
    const edited = readRegistry(registryPath).projects[0].notes.at(-1);
    assert.ok(edited.updatedAt);
    const { updatedAt, ...expected } = edited;
    assert.equal(expected.text, 'Verified');
    assert.equal(expected.next, null);
    assert.deepEqual(await rescue(), expected);
    denAction({ registryPath, json: true });
    assert.deepEqual(JSON.parse(output.at(-1)).data.projects[0].notes.at(-1), expected);
    await run('--remove', id, '--yes');
    assert.deepEqual(await rescue(), project.notes.at(-1));
    await run('--remove', 'second', '--yes');
    await run('--remove', 'first', '--yes');
    assert.equal(await rescue(), null);
    assert.equal(await readFile(source, 'utf8'), '# Sample');
});

test('scratch CLI keeps default listing stable and edits only requested fields', async (t) => {
    const { options } = await fixture(t);
    const output = [];
    t.mock.method(console, 'log', (line) => output.push(line));
    scratchAction('one', { ...options, list: true });
    assert.equal(output[0], '2026-01-01T00:00:00Z Private draft | next: Test');
    scratchAction('one', { ...options, list: true, showIds: true });
    assert.equal(output[2], '[first] ' + output[0]);
    const edit = { ...options, edit: 'first' };
    assert.equal(scratchAction('one', { ...edit, note: 'Fixed' }).next, 'Test');
    assert.equal(scratchAction('one', { ...edit, next: 'Ship' }).text, 'Fixed');
    assert.equal(scratchAction('one', { ...edit, clearNext: true }).next, null);
});

test('scratch CLI rejects mixed modes, unsafe removals and stale confirmations', async (t) => {
    const { registryPath, project, options } = await fixture(t);
    const previous = process.exitCode;
    t.after(() => { process.exitCode = previous; });
    const errors = [];
    t.mock.method(console, 'error', (line) => errors.push(line));
    const before = await readFile(registryPath);
    for (const flags of [
        { list: true, note: 'Private' }, { showIds: true }, { clearNext: true },
        { edit: 'first', remove: 'second' }, { edit: 'first', clearNext: true, next: 'Private' },
        { edit: 'first' }, { remove: 'first' }, { remove: 'foreign', yes: true },
        { note: 'Private', yes: true }, { remove: 'first', note: 'Private', yes: true },
    ]) {
        assert.equal(await scratchAction('one', { ...options, ...flags, interactive: false }), null);
        assert.equal(process.exitCode, 2);
        process.exitCode = previous;
    }
    const remove = { ...options, remove: 'first', interactive: true };
    for (const answer of [false, Symbol('cancel')]) {
        assert.equal(await scratchAction('one', remove, { confirm: async () => answer }), null);
        assert.equal(process.exitCode, previous);
    }
    assert.deepEqual(await readFile(registryPath), before);
    let prompt;
    await scratchAction('one', remove, { confirm: async (value) => {
        prompt = value;
        editNote(project, 'first', { text: 'Private edit' }, options);
        return true;
    } });
    assert.equal(prompt.initialValue, false);
    assert.match(prompt.message, /Private draft/);
    assert.equal(process.exitCode, 2);
    assert.doesNotMatch(errors.join(' '), /Private/);
    assert.equal(readRegistry(registryPath).projects[0].notes[0].text, 'Private edit');
    process.exitCode = previous;
    assert.equal((await scratchAction('one', remove, { confirm: async () => true })).id, 'first');
    await scratchAction('one', { ...options, interactive: false, remove: 'second', yes: true });
    assert.deepEqual(readRegistry(registryPath).projects[0].notes, []);
});

test('schema-v1 edits preserve identity, order and omitted fields, and clear next only explicitly', async (t) => {
    const { project, other, options, registryPath } = await fixture(t);
    const original = structuredClone(project);
    const edited = editNote(project, 'first', { text: 'Revised' }, options);
    assert.deepEqual(edited.notes[0], { ...original.notes[0], text: 'Revised', updatedAt: '2026-01-03T00:00:00.000Z' });
    assert.deepEqual(edited.notes.at(-1), original.notes[1]);
    const changed = editNote(edited, 'first', { next: 'Deploy' }, options);
    assert.equal(changed.notes[0].next, 'Deploy');
    const cleared = editNote(changed, 'first', { next: null }, options);
    assert.deepEqual(cleared.notes[0], { ...edited.notes[0], next: null });
    assert.deepEqual(project, original);
    assert.deepEqual(readRegistry(registryPath), { schemaVersion: 1, projects: [cleared, other] });
    assert.equal(existsSync(project.path), false);
});

test('unchanged edits skip writes and invalid requests never expose content or mutate storage', async (t) => {
    const { project, options, registryPath } = await fixture(t);
    const before = await readFile(registryPath);
    const unchanged = editNote(project, 'first', { text: 'Private draft' }, { ...options, now: assert.fail });
    assert.deepEqual(unchanged, project);
    for (const id of ['', 'fir', 'foreign', 'missing', undefined]) {
        assert.throws(() => resolveNote(project, id), /note/i);
        assert.throws(() => removeConfirmedNote(project, id, options), /note/i);
    }
    for (const fields of [{}, { text: ' ' }, { next: '' }, { id: 'overwrite' }, { updatedAt: 'fake' }]) {
        assert.throws(() => editNote(project, 'first', fields, options), { code: 'INVALID_NOTE' });
    }
    assert.throws(() => addNote(project, { text: ' ' }, options), { code: 'INVALID_NOTE' });
    const duplicate = { ...project, notes: [project.notes[0], project.notes[0]] };
    assert.throws(() => removeConfirmedNote(duplicate, 'first', options), { code: 'AMBIGUOUS_NOTE' });
    assert.deepEqual(await readFile(registryPath), before);
});

test('locked mutations preserve unrelated additions, edits and metadata and expose the preceding latest note', async (t) => {
    const { project, options, registryPath } = await fixture(t);
    const added = addNote(project, { text: 'Third' }, options).notes.at(-1);
    assert.equal(added.createdAt, '2026-01-03T00:00:00.000Z');
    assert.equal(added.next, null);
    updateProject(project.id, { lifecycle: 'archived', tags: ['new'] }, registryPath);
    const edited = editNote(project, 'first', { text: 'Revised' }, options);
    const remaining = removeConfirmedNote(project, 'second', options);
    assert.deepEqual(remaining.notes, [edited.notes[0], added]);
    assert.equal(remaining.lifecycle, 'archived');
    assert.deepEqual(remaining.tags, ['new']);
    const single = removeConfirmedNote(remaining, added.id, options);
    assert.deepEqual(single.notes.at(-1), edited.notes[0]);
    assert.deepEqual(removeConfirmedNote(single, 'first', options).notes, []);
    assert.deepEqual(readRegistry(registryPath).projects[0].notes, []);
});

test('stale edits, stale confirmations and a busy registry fail without overwriting notes', async (t) => {
    const { project, options, registryPath } = await fixture(t);
    const edited = editNote(project, 'first', { text: 'Private revision' }, options);
    const before = await readFile(registryPath);
    for (const apply of [
        () => editNote(project, 'first', { next: null }, options),
        () => removeConfirmedNote(project, 'first', options),
    ]) {
        assert.throws(apply, (error) => {
            assert.equal(error.code, 'NOTE_CHANGED');
            assert.doesNotMatch(error.message, /Private/);
            return true;
        });
    }
    withJsonFileLock(registryPath, () => {
        assert.throws(() => removeConfirmedNote(edited, 'first', options), /busy/);
        assert.throws(() => editNote(edited, 'first', { next: null }, options), /busy/);
    });
    assert.deepEqual(await readFile(registryPath), before);
    removeConfirmedNote(edited, 'first', options);
    assert.throws(() => editNote(edited, 'first', { next: null }, options), { code: 'NOTE_NOT_FOUND' });
});

test('locked note lookup rejects ambiguous current IDs and replaced projects', async (t) => {
    const { project, options, registryPath } = await fixture(t);
    updateRegistry(({ projects }) => projects[0].notes.push(project.notes[0]), registryPath);
    assert.throws(() => removeConfirmedNote(project, 'first', options), { code: 'AMBIGUOUS_NOTE' });
    updateProject(project.id, { path: 'changed', notes: project.notes }, registryPath);
    assert.throws(() => editNote(project, 'first', { next: null }, options), { code: 'PROJECT_CHANGED' });
    updateProject(project.id, { id: 'new', name: project.id, path: project.path }, registryPath);
    assert.throws(() => removeConfirmedNote(project, 'first', options), { code: 'PROJECT_CHANGED' });
    assert.deepEqual(readRegistry(registryPath).projects[0].notes, project.notes);
});
