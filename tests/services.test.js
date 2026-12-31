import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { findTodos, huntAction } from '../commands/hunt.js';
import { getProjectActivity, getProjectActivityDetails, rescueAction, shouldShowGitStatus } from '../commands/rescue.js';
import { activityMascotForAge, filterProjectsByMinimumAge, resolveStrayDirectory, strayAction } from '../commands/stray.js';
import { discoverProjects } from '../lib/discovery.js';
import { runGit } from '../lib/git.js';
import { readConfig, resetProjectsRoot, writeConfig } from '../lib/config.js';
import { sanitizeText } from '../lib/output.js';
import { reportFatalError } from '../lib/cli.js';
import { inspectProject } from '../lib/intelligence.js';
import { buildRescueReport } from '../lib/rescue.js';
import { renderJson, renderMarkdownRescue } from '../lib/reports.js';
import { directoryIssue } from '../lib/ui/directory.js';

const fixtureRoot = path.resolve('tests/fixtures');
const displayEnvironmentKeys = ['NO_COLOR', 'FORCE_COLOR', 'CATNIP_COLOR', 'CATNIP_PLAIN'];

function useNonTTYDisplayEnvironment() {
    const previous = new Map(displayEnvironmentKeys.map((key) => [key, process.env[key]]));
    const streams = [process.stdin, process.stdout, process.stderr].map((stream) => ({
        stream,
        isTTY: stream.isTTY,
        hasOwnIsTTY: Object.prototype.hasOwnProperty.call(stream, 'isTTY'),
    }));
    for (const key of displayEnvironmentKeys) delete process.env[key];
    for (const { stream } of streams) stream.isTTY = false;
    return () => {
        for (const [key, value] of previous) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
        for (const { stream, isTTY, hasOwnIsTTY } of streams) {
            if (hasOwnIsTTY) stream.isTTY = isTTY;
            else delete stream.isTTY;
        }
    };
}

test('findTodos discovers supported markers and ignores node_modules', async () => {
    const target = await mkdtemp(path.join(tmpdir(), 'catnip-hunt-'));

    try {
        await cp(path.join(fixtureRoot, 'hunt-project'), target, { recursive: true });
        await mkdir(path.join(target, 'node_modules'), { recursive: true });
        await writeFile(path.join(target, 'node_modules', 'ignored.js'), '// TODO this file must be ignored');
        const result = await findTodos(target);
        const tags = result.todos.map((todo) => todo.tag).sort();
        const files = result.todos.map((todo) => todo.file.replaceAll(path.sep, '/')).sort();

        assert.deepEqual(tags, ['FIXME', 'HACK', 'TODO']);
        assert.deepEqual(files, ['docs/notes.md', 'src/app.js', 'src/app.js']);
        assert.equal(result.files.some((file) => file.relativePath.includes('node_modules')), false);
        assert.equal(result.todos.some((todo) => todo.text.includes('must be ignored')), false);
    } finally {
        await rm(target, { recursive: true, force: true });
    }
});

test('F17.1 combines path rules with marker filters and grouping without changing later scans', async () => {
    const root = path.join(fixtureRoot, 'hunt-project');
    const include = ['src\\**\\a?p.js', './docs/*.md'];
    assert.equal((await findTodos(root, { include })).todos.length, 3);
    const result = await findTodos(root, {
        include, exclude: ['unused/**', '**/notes.md'], filterMarker: 'TODO', groupBy: 'file',
    });
    assert.deepEqual(Object.keys(result.groups), ['src/app.js']);
    assert.deepEqual(result.todos.map((todo) => todo.tag), ['TODO']);
    const all = await findTodos(root);
    assert.equal(all.todos.length, 3);
    assert.equal('pathFilters' in all, false);
});

test('F17.1 rejects invalid relative patterns before traversal', async () => {
    for (const pattern of ['', ' ', '../x', '/src', 'C:\\app', 'a//b', 'x/**.js', 'a\nb']) {
        await assert.rejects(findTodos(fixtureRoot, { exclude: pattern }), {
            code: 'CATNIP_INVALID_PATTERN', message: /--exclude.*project-relative/,
        });
    }
});

test('F17.1 Rescue counts and recommends visible tasks only, retaining project evidence', async (t) => {
    const root = await mkdtemp(path.join(tmpdir(), 'catnip-paths-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const options = { registryPath: path.join(root, 'registry.json'), include: ['**/*.js'] };
    await writeFile(path.join(root, 'README.md'), '# Example\n');
    await writeFile(path.join(root, '.gitignore'), 'ignored.js\n');
    for (const name of ['ignored.js', 'secrets.js']) await writeFile(path.join(root, name), '// FIXME protected');
    const empty = await buildRescueReport(root, options);
    assert.match(renderMarkdownRescue(empty), /No unfinished tasks found/);
    await mkdir(path.join(root, 'src', 'cart'), { recursive: true });
    const file = path.join(root, 'src', 'cart', 'app.js');
    await writeFile(file, '// TODO visible');
    await writeFile(path.join(root, 'old.js'), '// FIXME obsolete');
    const report = await buildRescueReport(root, { ...options, exclude: ['old.js'] });
    const { data } = JSON.parse(renderJson(report));
    assert.equal(data.tasks.count, 1);
    assert.equal(data.tasks.items.length, 1);
    assert.equal(data.tasks.pathFilters.total, 2);
    assert.match(data.nextStep, /visible/);
    assert.equal(data.intelligence.readme.present, true);
    assert.match(renderMarkdownRescue(report), /--exclude "old.js"/);
    const hidden = await buildRescueReport(root, { ...options, include: ['src/*.js'] });
    assert.equal(hidden.data.tasks.count, 0);
    assert.doesNotMatch(hidden.data.nextStep, /visible|obsolete/);
    assert.match(renderMarkdownRescue(hidden), /No tasks matched/);
    assert.equal(await readFile(file, 'utf8'), '// TODO visible');
});

test('findTodos supports extended markers, unchecked Markdown tasks, filtering, and grouping', async () => {
    const target = await mkdtemp(path.join(tmpdir(), 'catnip-enhanced-hunt-'));

    try {
        await writeFile(path.join(target, 'README.md'), '- [ ] document the release\n- [x] already shipped\n');
        await writeFile(path.join(target, 'app.js'), '// BUG: fix error path\n// NOTE: explain fallback\n// CUSTOM: investigate\n');
        const result = await findTodos(target, {
            markers: ['CUSTOM'],
            groupBy: 'marker',
        });

        assert.deepEqual(result.todos.map((todo) => todo.tag), ['BUG', 'NOTE', 'TASK', 'CUSTOM']);
        assert.equal(result.todos.some((todo) => todo.text.includes('already shipped')), false);
        assert.deepEqual(Object.keys(result.groups), ['BUG', 'NOTE', 'TASK', 'CUSTOM']);

        const filtered = await findTodos(target, { markers: ['CUSTOM'], filterMarkers: ['CUSTOM'] });
        assert.deepEqual(filtered.todos.map((todo) => todo.tag), ['CUSTOM']);
    } finally {
        await rm(target, { recursive: true, force: true });
    }
});

test('inspectProject reports manifest, README, scripts, tests, docs, and recent commits as evidence', async () => {
    const target = await mkdtemp(path.join(tmpdir(), 'catnip-intelligence-'));

    try {
        await mkdir(path.join(target, 'docs'));
        await mkdir(path.join(target, 'tests'));
        await writeFile(path.join(target, 'package.json'), JSON.stringify({
            scripts: { test: 'node test.js', build: 'vite build' },
            dependencies: { vite: '^1.0.0', react: '^1.0.0' },
        }));
        await writeFile(path.join(target, 'README.md'), '# Demo\n\nA small project description.');
        const result = inspectProject(target, {
            gitRunner: () => ({ value: '2026-12-16T00:00:00Z\tlatest change' }),
        });

        assert.deepEqual(result.stack.languages, ['JavaScript']);
        assert.deepEqual(result.stack.frameworks, ['react', 'vite']);
        assert.equal(result.readme.description, 'A small project description.');
        assert.deepEqual(result.scripts, { test: 'node test.js', build: 'vite build' });
        assert.equal(result.tests.present, true);
        assert.equal(result.docs.present, true);
        assert.deepEqual(result.recentCommits, [{ date: '2026-12-16T00:00:00Z', subject: 'latest change' }]);
    } finally {
        await rm(target, { recursive: true, force: true });
    }
});

test('rescue sanitizes manifest-derived stack values in normal output', async () => {
    const target = await mkdtemp(path.join(tmpdir(), 'catnip-rescue-sanitize-'));
    const originalLog = console.log;
    const output = [];
    const restoreDisplayEnvironment = useNonTTYDisplayEnvironment();

    try {
        await writeFile(path.join(target, 'package.json'), JSON.stringify({ dependencies: { [`react\u001b[31m`]: '^1.0.0' } }));
        console.log = (...args) => output.push(args.join(' '));
        await rescueAction(target);
        assert.equal(output.join('\n').includes('\u001b'), false);
    } finally {
        console.log = originalLog;
        restoreDisplayEnvironment();
        await rm(target, { recursive: true, force: true });
    }
});

test('redirected stray and rescue output contains no ANSI styling', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'catnip-redirected-output-'));
    const project = path.join(root, 'project');
    const originalLog = console.log;
    const originalError = console.error;
    const restoreDisplayEnvironment = useNonTTYDisplayEnvironment();
    const output = [];

    try {
        await mkdir(project);
        await writeFile(path.join(project, 'package.json'), '{}');
        console.log = (...args) => output.push(args.join(' '));
        console.error = (...args) => output.push(args.join(' '));
        await strayAction(root, { interactive: false });
        await rescueAction(project);
        assert.equal(output.join('\n').includes('\u001b'), false);
    } finally {
        console.log = originalLog;
        console.error = originalError;
        restoreDisplayEnvironment();
        await rm(root, { recursive: true, force: true });
    }
});

test('getProjectActivity uses the newest nested file for a non-Git project', async () => {
    const target = await mkdtemp(path.join(tmpdir(), 'catnip-activity-'));
    const oldFile = path.join(target, 'nested', 'old.txt');
    const newFile = path.join(target, 'nested', 'new.txt');
    const oldDate = new Date('2020-01-01T00:00:00.000Z');
    const newDate = new Date('2021-01-01T00:00:00.000Z');

    try {
        await mkdir(path.dirname(oldFile), { recursive: true });
        await writeFile(oldFile, 'old');
        await writeFile(newFile, 'new');
        await utimes(oldFile, oldDate, oldDate);
        await utimes(newFile, newDate, newDate);

        const activity = getProjectActivity(target, { gitRunner: () => '' });
        assert.ok(Math.abs(activity.getTime() - newDate.getTime()) < 1000);
    } finally {
        await rm(target, { recursive: true, force: true });
    }
});

test('discoverProjects recognizes supported markers and ignores plain directories', async () => {
    const target = await mkdtemp(path.join(tmpdir(), 'catnip-discovery-'));

    try {
        await mkdir(path.join(target, 'node-app'), { recursive: true });
        await mkdir(path.join(target, 'python-app'), { recursive: true });
        await mkdir(path.join(target, 'plain-folder'), { recursive: true });
        await writeFile(path.join(target, 'node-app', 'package.json'), '{}');
        await writeFile(path.join(target, 'python-app', 'pyproject.toml'), '[project]');

        const result = discoverProjects(target);
        assert.deepEqual(result.projects.map((project) => project.name).sort(), ['node-app', 'python-app']);
        assert.deepEqual(result.projects.find((project) => project.name === 'node-app').markers, ['package.json']);
    } finally {
        await rm(target, { recursive: true, force: true });
    }
});

test('Stray resolution prioritizes explicit paths, saved paths, then non-interactive errors', async () => {
    const target = await mkdtemp(path.join(tmpdir(), 'catnip-resolution-'));
    const other = await mkdtemp(path.join(tmpdir(), 'catnip-resolution-other-'));

    try {
        const explicit = resolveStrayDirectory(target, {
            config: { projectsRoot: other },
            interactive: false,
        });
        assert.equal(explicit.source, 'explicit');
        assert.equal(explicit.targetDir, path.resolve(target));

        const saved = resolveStrayDirectory(undefined, {
            config: { projectsRoot: target },
            interactive: false,
        });
        assert.equal(saved.source, 'config');
        assert.equal(saved.targetDir, path.resolve(target));

        const unavailable = resolveStrayDirectory(undefined, {
            config: { projectsRoot: path.join(target, 'missing') },
            interactive: false,
        });
        assert.match(unavailable.error, /No valid projects directory/);
    } finally {
        await rm(target, { recursive: true, force: true });
        await rm(other, { recursive: true, force: true });
    }
});

test('interactive stray cancellation leaves configuration unchanged', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'catnip-stray-cancel-'));
    let writes = 0;

    try {
        await mkdir(path.join(root, 'project'));
        await writeFile(path.join(root, 'project', 'package.json'), '{}');
        await strayAction(undefined, {
            interactive: true,
            config: {},
            prompts: {
                select: async () => 'cancel',
                text: async () => 'cancel',
                confirm: async () => true,
                isCancel: (value) => value === 'cancel',
            },
            writeConfig: () => { writes += 1; },
        });
        assert.equal(writes, 0);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('Stray saves an empty root only after confirmation', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'catnip-empty-root-'));
    const writes = [];
    try {
        for (const answer of ['cancel', false, true]) {
            const results = await strayAction(root, {
                interactive: true, config: {}, promptToSave: true, returnProjects: true,
                prompts: { confirm: () => answer, isCancel: (value) => value === 'cancel' },
                writeConfig: (value) => writes.push(value),
            });
            assert.deepEqual(results, answer === 'cancel' ? undefined : []);
            assert.deepEqual(writes, answer === true ? [{ projectsRoot: root }] : []);
        }
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('menu directory validation rejects intermediate symlinks and Windows junctions', async (t) => {
    const root = await realpath(await mkdtemp(path.join(tmpdir(), 'catnip-linked-root-')));
    try {
        const target = path.join(root, 'target');
        const link = path.join(root, 'link');
        await mkdir(path.join(target, 'child'), { recursive: true });
        try {
            await symlink(target, link, process.platform === 'win32' ? 'junction' : 'dir');
        } catch (error) {
            if (error.code !== 'EPERM') throw error;
            return t.skip('Directory link creation is not permitted');
        }
        assert.equal(directoryIssue(path.join(target, 'child')), undefined);
        assert.match(directoryIssue(link), /link/);
        assert.match(directoryIssue(path.join(link, 'child')), /link/);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('interactive stray selection persists the chosen projects root', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'catnip-stray-save-'));
    const configPath = path.join(root, 'config.json');
    const projectsRoot = path.join(root, 'projects');
    const prompts = {
        select: async ({ message }) => message === 'Inspect a stray project?' ? 'exit' : undefined,
        text: async () => projectsRoot,
        confirm: async () => true,
        isCancel: () => false,
    };

    try {
        await mkdir(path.join(projectsRoot, 'project'), { recursive: true });
        await writeFile(path.join(projectsRoot, 'project', 'package.json'), '{}');
        await strayAction(undefined, { interactive: true, configPath, prompts });
        assert.deepEqual(readConfig(configPath), { projectsRoot: path.resolve(projectsRoot) });

        const menuConfig = path.join(root, 'menu.json');
        const options = { interactive: true, configPath: menuConfig, promptToSave: true };
        await strayAction(projectsRoot, { ...options, prompts: { ...prompts, confirm: () => false } });
        assert.deepEqual(readConfig(menuConfig), {});
        await strayAction(projectsRoot, { ...options, prompts });
        assert.deepEqual(readConfig(menuConfig), { projectsRoot: path.resolve(projectsRoot) });
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('interactive stray rescue runs the selected project', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'catnip-stray-rescue-'));
    let rescuedPath;
    const prompts = {
        select: async ({ message }) => message === 'Inspect a stray project?' ? 'inspect' : 'project',
        text: async () => root,
        confirm: async () => false,
        isCancel: () => false,
    };

    try {
        await mkdir(path.join(root, 'project'), { recursive: true });
        await writeFile(path.join(root, 'project', 'package.json'), '{}');
        await strayAction(root, {
            interactive: true,
            prompts,
            rescue: async (directory) => { rescuedPath = directory; },
        });
        assert.equal(rescuedPath, path.join(root, 'project'));
        const results = await strayAction(root, {
            interactive: true,
            config: {},
            returnProjects: true,
            prompts: { select: () => assert.fail('The welcome menu owns the next prompt') },
        });
        assert.deepEqual(results.map(({ directory }) => directory), [rescuedPath]);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('active projects do not use the sleeping mascot', () => {
    assert.equal(activityMascotForAge(4), '( o.o )');
    assert.equal(activityMascotForAge(8), '( -.- ) zZ');
    assert.equal(activityMascotForAge(null), '( o.o )');
});

test('findTodos warns and skips oversized files', async () => {
    const target = await mkdtemp(path.join(tmpdir(), 'catnip-size-'));

    try {
        await writeFile(path.join(target, 'large.js'), '// TODO\n' + 'x'.repeat(100));
        const result = await findTodos(target, { maxFileSize: 16 });

        assert.equal(result.todos.length, 0);
        assert.match(result.warnings.join('\n'), /Skipped oversized file/);
    } finally {
        await rm(target, { recursive: true, force: true });
    }
});

test('findTodos warns and skips binary files', async () => {
    const target = await mkdtemp(path.join(tmpdir(), 'catnip-binary-'));

    try {
        await writeFile(path.join(target, 'binary.js'), Buffer.from([0, 84, 79, 68, 79]));
        const result = await findTodos(target);

        assert.equal(result.todos.length, 0);
        assert.match(result.warnings.join('\n'), /Skipped binary file/);
    } finally {
        await rm(target, { recursive: true, force: true });
    }
});

test('findTodos excludes credential files', async () => {
    const target = await mkdtemp(path.join(tmpdir(), 'catnip-sensitive-'));

    try {
        await writeFile(path.join(target, 'credentials.json'), '{"TODO":"do not scan"}');
        await writeFile(path.join(target, 'id_ed25519'), '// TODO do not scan');
        const result = await findTodos(target);

        assert.equal(result.todos.length, 0);
        assert.equal(result.files.length, 0);
        assert.equal((await findTodos(target, { include: ['**'] })).todos.length, 0);
    } finally {
        await rm(target, { recursive: true, force: true });
    }
});

test('findTodos enforces traversal depth limits', async () => {
    const target = await mkdtemp(path.join(tmpdir(), 'catnip-depth-'));

    try {
        const nested = path.join(target, 'one', 'two', 'three');
        await mkdir(nested, { recursive: true });
        await writeFile(path.join(nested, 'deep.js'), '// TODO too deep');
        const result = await findTodos(target, { maxDepth: 1 });

        assert.equal(result.todos.length, 0);
        assert.match(result.warnings.join('\n'), /Skipped traversal beyond depth 1/);
    } finally {
        await rm(target, { recursive: true, force: true });
    }
});

test('findTodos excludes symlinked files from the scan', async (t) => {
    const target = await mkdtemp(path.join(tmpdir(), 'catnip-symlink-'));
    const outside = await mkdtemp(path.join(tmpdir(), 'catnip-symlink-outside-'));

    try {
        await writeFile(path.join(outside, 'outside.js'), '// TODO outside');
        try {
            await symlink(path.join(outside, 'outside.js'), path.join(target, 'linked.js'));
        } catch (error) {
            t.skip(`symlink creation unavailable: ${error.code || error.message}`);
            return;
        }

        assert.equal((await findTodos(target, { include: ['**'] })).todos.length, 0);
        const result = await findTodos(target);
        assert.equal(result.todos.length, 0);
        assert.equal(result.files.length, 0);
    } finally {
        await rm(target, { recursive: true, force: true });
        await rm(outside, { recursive: true, force: true });
    }
});

test('stray scanning does not modify scanned project files', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'catnip-read-only-'));
    const project = path.join(root, 'project');
    const files = [
        path.join(project, 'package.json'),
        path.join(project, 'app.js'),
    ];

    try {
        await mkdir(project);
        await writeFile(files[0], '{}');
        await writeFile(files[1], '// TODO preserve me\n');
        const before = await Promise.all(files.map((file) => readFile(file, 'utf8')));
        await strayAction(root, { interactive: false });
        const after = await Promise.all(files.map((file) => readFile(file, 'utf8')));
        assert.deepEqual(after, before);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('filterProjectsByMinimumAge applies a deterministic threshold', () => {
    const now = new Date('2026-12-16T00:00:00.000Z').getTime();
    const projects = [
        { name: 'old', activity: { date: new Date('2026-12-01T00:00:00.000Z') } },
        { name: 'new', activity: { date: new Date('2026-12-15T00:00:00.000Z') } },
        { name: 'unknown', activity: { date: null } },
    ];

    assert.deepEqual(filterProjectsByMinimumAge(projects, 7, now).map((project) => project.name), ['old']);
});

test('discovery reports inaccessible child directories and continues', () => {
    const fileSystem = {
        readdirSync(directory) {
            if (directory === 'root') {
                return [{ name: 'broken', isSymbolicLink: () => false, isDirectory: () => true }];
            }
            throw new Error('permission denied');
        },
    };

    const result = discoverProjects('root', fileSystem);
    assert.deepEqual(result.projects, []);
    assert.match(result.warnings.join('\n'), /Unable to inspect root[\\/]broken/);
});

test('activity reports unknown dates when filesystem access fails', () => {
    const fileSystem = {
        readdirSync() {
            throw new Error('permission denied');
        },
        statSync() {
            throw new Error('permission denied');
        },
    };

    const result = getProjectActivityDetails('root', {
        gitRunner: () => ({ ok: false, value: '' }),
        fileSystem,
    });

    assert.equal(result.date, null);
    assert.equal(result.source, 'unknown');
    assert.ok(result.warnings.length > 0);
});

test('Git failures are contained and do not throw from the runner', () => {
    const result = runGit('project', ['status'], {
        execFileSyncImpl: () => {
            throw new Error('git unavailable');
        },
    });

    assert.deepEqual(result, { ok: false, value: '' });
});

test('configuration writes replace data through a temporary file', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'catnip-config-'));
    const configPath = path.join(directory, 'config.json');

    try {
        writeConfig({ projectsRoot: 'first' }, configPath);
        writeConfig({ projectsRoot: 'second' }, configPath);

        assert.deepEqual(readConfig(configPath), { projectsRoot: 'second' });
        assert.equal((await readFile(configPath, 'utf8')).includes('.tmp'), false);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test('invalid configuration is preserved instead of overwritten', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'catnip-config-invalid-'));
    const configPath = path.join(directory, 'config.json');

    try {
        await writeFile(configPath, '{ invalid json');
        assert.equal(readConfig(configPath), false);
        assert.throws(() => writeConfig({ projectsRoot: 'replacement' }, configPath), /invalid and was preserved/);
        assert.equal(await readFile(configPath, 'utf8'), '{ invalid json');
        assert.throws(() => resetProjectsRoot(configPath), /invalid and was preserved/);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test('configuration lock prevents concurrent writes', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'catnip-config-lock-'));
    const configPath = path.join(directory, 'config.json');
    const lockPath = `${configPath}.lock`;

    try {
        await writeFile(lockPath, 'another writer');
        assert.throws(() => writeConfig({ projectsRoot: 'blocked' }, configPath), /Configuration is busy/);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test('Git activity uses the latest commit and reports dirty working trees', async () => {
    const target = await mkdtemp(path.join(tmpdir(), 'catnip-git-'));

    try {
        await writeFile(path.join(target, 'README.md'), '# fixture');
        const activity = getProjectActivityDetails(target, {
            gitRunner: () => ({ ok: true, value: '2026-12-15T00:00:00Z' }),
        });
        let dirty = false;
        const statusBeforeChange = runGit(target, ['status', '--short'], {
            execFileSyncImpl: () => dirty ? ' M README.md' : '',
        });
        dirty = true;
        const statusAfterChange = runGit(target, ['status', '--short'], {
            execFileSyncImpl: () => dirty ? ' M README.md' : '',
        });

        assert.equal(activity.source, 'git');
        assert.ok(activity.date instanceof Date);
        assert.equal(statusBeforeChange.value, '');
        assert.match(statusAfterChange.value, /README\.md/);
    } finally {
        await rm(target, { recursive: true, force: true });
    }
});

test('Git repositories without commits fall back to filesystem activity', async () => {
    const target = await mkdtemp(path.join(tmpdir(), 'catnip-git-empty-'));
    const file = path.join(target, 'README.md');
    const expectedDate = new Date('2021-01-01T00:00:00.000Z');

    try {
        await writeFile(file, '# no commits');
        await utimes(file, expectedDate, expectedDate);

        const activity = getProjectActivityDetails(target, {
            gitRunner: () => ({ ok: false, value: '' }),
        });

        assert.equal(activity.source, 'filesystem');
        assert.ok(Math.abs(activity.date.getTime() - expectedDate.getTime()) < 1000);
    } finally {
        await rm(target, { recursive: true, force: true });
    }
});

test('Git status is shown even when the branch name is empty', () => {
    assert.equal(shouldShowGitStatus('', ' M README.md'), true);
    assert.equal(shouldShowGitStatus('', ''), false);
});

test('sanitization removes ANSI and control sequences from displayed text', () => {
    assert.equal(sanitizeText('safe\u001b[31m red\u001b[0m\u0007'), 'safe red');
});

test('fatal error reporting returns a nonzero exit status and sanitizes output', () => {
    const messages = [];
    const status = reportFatalError('Fatal\u001b[31m', new Error('broken\u001b[0m'), (message) => messages.push(message));

    assert.equal(status, 1);
    assert.match(messages[0], /^Fatal: Error: broken/);
    assert.equal(messages[0].includes('\u001b'), false);
});

test('non-TTY hunt output contains no terminal control sequences', async () => {
    const target = await mkdtemp(path.join(tmpdir(), 'catnip-non-tty-'));
    const output = [];
    const originalLog = console.log;
    const originalError = console.error;
    const restoreDisplayEnvironment = useNonTTYDisplayEnvironment();

    try {
        await writeFile(path.join(target, 'app.js'), '// TODO static output');
        console.log = (...args) => output.push(args.join(' '));
        console.error = (...args) => output.push(args.join(' '));
        await huntAction(target);
    } finally {
        console.log = originalLog;
        console.error = originalError;
        restoreDisplayEnvironment();
        await rm(target, { recursive: true, force: true });
    }

    assert.equal(output.join('\n').includes('\u001b'), false);
});
