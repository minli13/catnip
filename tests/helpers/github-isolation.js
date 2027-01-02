import './offline.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = fs.realpathSync(process.cwd());
assert.equal(path.dirname(home), fs.realpathSync(os.tmpdir()));
assert.match(path.basename(home), /^catnip-isolation-/);
assert.deepEqual(fs.readdirSync(home), []);
os.homedir = () => home;

const { createProgram } = await import('../../lib/cli.js');
const { REGISTRY_PATH } = await import('../../lib/registry.js');
const { SETTINGS_PATH } = await import('../../lib/settings.js');
const { uiAction } = await import('../../commands/ui.js');
const { createTuiController } = await import('../../lib/ui/controller.js');
const profile = path.join(home, '.catnip');
assert.equal(REGISTRY_PATH, path.join(profile, 'registry.json'));
assert.equal(SETTINGS_PATH, path.join(profile, 'settings.json'));

const projects = path.join(home, 'private-root');
const project = path.join(projects, 'private-app');
const legacy = process.argv[2] === 'pre-F17';
const name = 'private-registry';
const note = { id: 'old', createdAt: '2025-01-01T00:00:00Z', text: 'private-note', next: 'private-next' };
fs.mkdirSync(project, { recursive: true });
fs.writeFileSync(path.join(project, 'package.json'), '{"name":"private-package"}');
fs.writeFileSync(path.join(project, 'private-source.js'), '// TODO private-first\n// FIXME private-second\n');
if (legacy) {
    fs.mkdirSync(profile);
    fs.writeFileSync(path.join(home, '.catniprc.json'), JSON.stringify({ projectsRoot: projects }));
    fs.writeFileSync(SETTINGS_PATH, '{"color":"never","editor":{"command":"private-editor"}}');
    fs.writeFileSync(REGISTRY_PATH, JSON.stringify({
        schemaVersion: 1,
        projects: [{
            id: 'private-id', name, path: project, lifecycle: 'paused', tags: ['private-tag'],
            priority: 'normal', favorite: true, adoptedAt: note.createdAt, notes: [note], summary: null,
        }],
    }));
}

function snapshot(root) {
    return fs.readdirSync(root, { recursive: true }).sort().map(file => {
        const full = path.join(root, file);
        return [file, fs.statSync(full).isDirectory() ? null : fs.readFileSync(full)];
    });
}

const original = snapshot(project);
const output = [];
const errors = [];
console.log = line => output.push(line);
console.error = line => errors.push(line);
let editorCalls = 0;

async function cli(args, github = {}, expected = 0) {
    output.length = errors.length = 0;
    process.exitCode = 0;
    const program = createProgram({ github, interactive: () => false });
    program.commands.find(cmd => cmd.name() === 'pounce').setOptionValue('spawnImpl', (command, args) => {
        assert.equal(command, 'private-editor');
        assert.deepEqual(args, [project]);
        editorCalls++;
        return {};
    });
    await program.parseAsync(['node', 'catnip', ...args]);
    assert.equal(process.exitCode, expected, args.join(' ') + ' ' + errors.join(' '));
    process.exitCode = 0;
    return output.join('\n');
}

async function local(...args) {
    const text = await cli(args);
    assert.doesNotMatch(text + errors.join(' '), /remote-only/);
    return text;
}

async function githubReads() {
    const before = snapshot(home);
    const api = 'https://api.github.com/repos/public/demo';
    const query = '?state=open&sort=updated&direction=desc&per_page=';
    const expected = [
        api + '/issues' + query + '30&page=1',
        api + '/pulls' + query + '11&page=1',
        api + '/issues' + query + '30&page=2',
        api + '/issues' + query + '30&page=3',
    ];
    const remote = {
        state: 'open', repository_url: api, title: 'remote-only', updated_at: '2026-01-01T00:00:00Z',
        body: 'discard-me', base: { repo: { full_name: 'public/demo' } },
    };
    for (const [mode, count, exit] of [
        ['success', 4, 0], ['partial', 4, 1], ['failure', 2, 1], ['decline', 0, 0], ['interrupt', 1, 130],
    ]) {
        const calls = [];
        const github = {
            interactive: () => true,
            confirm: () => false,
            transport: async (url, { signal, ...options }) => {
                calls.push({ url, options });
                if (mode === 'interrupt') {
                    process.emit('SIGINT');
                    signal.throwIfAborted();
                }
                if (mode === 'failure') throw new Error('private-error');
                if (mode === 'partial' && calls.length === 2) return new Response('private-error', { status: 403 });
                const headers = calls.length === 1 || calls.length === 3
                    ? { Link: '<https://example.invalid/private-link>; rel="next"' } : {};
                return Response.json([{ ...remote, number: calls.length }], { headers });
            },
        };
        const flags = mode === 'decline' ? [] : mode === 'success' ? ['--yes'] : ['--yes', '--json'];
        const text = await cli(['github', 'public/demo', ...flags], github, exit);
        assert.deepEqual(calls, expected.slice(0, count).map(url => ({
            url,
            options: {
                method: 'GET', credentials: 'omit', redirect: 'manual',
                headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'catnip-cli', 'X-GitHub-Api-Version': '2026-03-10' },
            },
        })));
        assert.doesNotMatch(text + errors.join(' '), /private-|discard-me/);
        if (mode === 'success' || mode === 'partial') assert.match(text, /remote-only/);
        assert.deepEqual(snapshot(home), before, mode);
    }
}

await githubReads();
assert.match(await local(), /catnip --help/);
assert.match(await local('ui'), /interactive terminal/);
assert.match(await local('stray', ...(legacy ? [] : [projects])), /private-app/);
if (!legacy) {
    await local('adopt', project, '--name', name);
    await local('scratch', name, '--note', note.text, '--next', note.next);
    await local('config', 'set', 'editor', 'private-editor');
}
assert.match(await local('scratch', name, '--list'), /private-note/);
assert.match(await local('config', 'get', 'editor'), /private-editor/);
await local('pounce', name);
assert.equal(editorCalls, 1);
const hunt = await local('hunt', project, '--show-ids');
const first = hunt.match(/\[([a-f0-9]{64})\].*private-first/)[1];
const second = hunt.match(/\[([a-f0-9]{64})\].*private-second/)[1];
await local('filters', 'add', name, '--include', '*.js');
await local('tasks', 'hide', name, first);
if (legacy) await githubReads();
await local('tasks', 'complete', name, second);
if (legacy) await githubReads();
assert.match(await local('rescue', name), /First recorded visit/);
assert.equal(JSON.parse(await local('stats', '--refresh', '--json')).data.tasks, 0);
const markdown = path.join(home, 'private-export.md');
await local('rescue', name, '--export', 'markdown', '--output', markdown);
assert.match(fs.readFileSync(markdown, 'utf8'), /private-note/);

async function reports() {
    const data = {};
    for (const command of ['den', 'stats', 'config', 'rescue']) {
        const report = JSON.parse(await local(command, ...(command === 'rescue' ? [name] : []), '--json'));
        assert.equal(report.schemaVersion, 1);
        assert.equal(report.command, command);
        data[command] = report.data;
    }
    const [entry] = data.den.projects;
    assert.equal(entry.name, name);
    assert.equal(entry.notes[0].next, note.next);
    if (legacy) assert.deepEqual(entry.notes, [note]);
    assert.equal(data.rescue.tasks.count, 0);
    assert.equal(data.stats.tasks, 0);
    data.history = await local('history', name);
    data.markdown = await local('rescue', name, '--export', 'markdown');
    return data;
}

const before = await reports();
await githubReads();
assert.deepEqual(await reports(), before);
assert.match(await local('filters', 'list', name), /\*\.js/);
assert.ok((await local('tasks', 'hidden', name)).includes(first));
assert.ok((await local('tasks', 'completed', name)).includes(second));
await local('tasks', 'restore', name, first);
await local('tasks', 'reopen', name, second);
await local('filters', 'remove', name, '--include', '*.js');
assert.equal(JSON.parse(await local('rescue', name, '--json')).data.tasks.count, 2);

const startup = await uiAction({
    interactive: true,
    renderApp: app => ({
        async waitUntilExit() {
            const controller = createTuiController(app.props.services);
            await controller.loadLibrary();
            await controller.loadSelectedOverview();
            const state = controller.getState();
            assert.equal(state.error, null);
            assert.equal(state.projects[0].name, name);
            assert.ok(state.detail);
            assert.doesNotMatch(JSON.stringify(state.detail), /remote-only/);
        },
    }),
});
assert.equal(startup, 'complete');
assert.deepEqual(snapshot(project), original);
process.stdout.write('Isolation verified\n');
