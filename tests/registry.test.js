import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { adoptProject, changeLifecycle, forgetProject, listProjects, readRegistry, removeConfirmedProject, resolveProject, updateProject, updateRegistry } from '../lib/registry.js';

test('confirmed removal rejects stale or ambiguous targets and leaves duplicate names and source files intact', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'catnip-remove-'));
    const file = path.join(root, 'registry.json');
    try {
        const source = path.join(root, 'source');
        await mkdir(source);
        await writeFile(path.join(source, 'README.md'), 'keep');
        const other = adoptProject(root, { name: 'source' }, file);
        const project = adoptProject(source, {}, file);
        assert.throws(() => forgetProject('source', file), /ambiguous/);
        const updated = updateProject(project.id, { notes: [{ text: 'new' }] }, file);
        const before = await readFile(file);
        assert.throws(() => removeConfirmedProject(project, file), /entry changed/);
        assert.deepEqual(await readFile(file), before);
        assert.deepEqual(removeConfirmedProject(updated, file), [other]);
        assert.deepEqual(listProjects({}, file), [other]);
        assert.equal(await readFile(path.join(source, 'README.md'), 'utf8'), 'keep');
        assert.throws(() => removeConfirmedProject(updated, file), /entry changed/);
        const missing = updateProject(other.id, { path: path.join(root, 'missing') }, file);
        assert.deepEqual(removeConfirmedProject(missing, file), []);
        assert.deepEqual(listProjects({}, file), []);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('lifecycle writes check the whole entry under lock and preserve files and other metadata', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'catnip-lifecycle-'));
    const file = path.join(root, 'registry.json');
    try {
        const source = path.join(root, 'app');
        await mkdir(source);
        await writeFile(path.join(source, 'README.md'), 'keep');
        const other = adoptProject(root, { name: 'app' }, file);
        const entry = adoptProject(source, { favorite: true, tags: ['web'], priority: 'high' }, file);
        const saved = updateProject(entry.id, { notes: [{ text: 'keep' }] }, file);
        const before = await readFile(file);
        assert.throws(() => changeLifecycle(entry, 'archived', file), /entry changed/);
        assert.deepEqual(await readFile(file), before);
        const archived = { ...saved, lifecycle: 'archived' };
        assert.deepEqual(changeLifecycle(saved, 'archived', file), [other, archived]);
        assert.equal(await readFile(path.join(source, 'README.md'), 'utf8'), 'keep');
        const missing = updateProject(entry.id, { path: path.join(root, 'missing') }, file);
        changeLifecycle(missing, 'completed', file);
        assert.deepEqual(listProjects({}, file), [other, { ...missing, lifecycle: 'completed' }]);
        assert.equal(existsSync(missing.path), false);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('registry adopts projects, rejects duplicate paths, and preserves source directories', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'catnip-registry-'));
    const registryPath = path.join(root, 'registry.json');
    const projectPath = path.join(root, 'weather-app');

    try {
        await mkdir(projectPath);
        const project = adoptProject(projectPath, { name: 'weather' }, registryPath);
        assert.equal(project.name, 'weather');
        assert.throws(() => adoptProject(projectPath, {}, registryPath), /already adopted/);
        assert.equal(resolveProject('weather', registryPath).id, project.id);
        updateRegistry((registry) => {
            assert.equal(existsSync(`${registryPath}.lock`), true);
            registry.projects[0].tags.push('locked');
        }, registryPath);
        assert.deepEqual(readRegistry(registryPath).projects[0].tags, ['locked']);
        assert.equal(listProjects({ favorite: true }, registryPath).length, 0);
        assert.equal((await stat(projectPath)).isDirectory(), true);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('registry edits metadata and forgets only the registry entry', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'catnip-registry-edit-'));
    const registryPath = path.join(root, 'registry.json');
    const projectPath = path.join(root, 'project');

    try {
        await mkdir(projectPath);
        const project = adoptProject(projectPath, {}, registryPath);
        const updated = updateProject(project.id, {
            lifecycle: 'in-progress',
            tags: ['web'],
            favorite: true,
            priority: 'high',
        }, registryPath);
        assert.equal(updated.lifecycle, 'in-progress');
        assert.equal(listProjects({ tag: 'web', favorite: true, priority: 'high' }, registryPath).length, 1);
        forgetProject(project.id, registryPath);
        assert.equal(readRegistry(registryPath).projects.length, 0);
        assert.equal((await stat(projectPath)).isDirectory(), true);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('invalid registry data is preserved instead of overwritten', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'catnip-registry-invalid-'));
    const registryPath = path.join(root, 'registry.json');

    try {
        await writeFile(registryPath, '{ invalid json');
        assert.equal(readRegistry(registryPath), false);
        assert.throws(() => adoptProject(root, {}, registryPath), /invalid and was preserved/);
        assert.equal(await readFile(registryPath, 'utf8'), '{ invalid json');
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
