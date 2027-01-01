import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { forgetHistory } from './history-store.js';
import { readJsonFile, withJsonFileLock, writeJsonFile, writeJsonFileLocked } from './storage.js';

export const REGISTRY_PATH = path.join(os.homedir(), '.catnip', 'registry.json');
export const REGISTRY_SCHEMA_VERSION = 1;
export const LIFECYCLES = ['planned', 'in-progress', 'paused', 'completed', 'archived'];
export const PRIORITIES = ['low', 'normal', 'high'];

function emptyRegistry() {
    return { schemaVersion: REGISTRY_SCHEMA_VERSION, projects: [] };
}

function validateRegistry(registry) {
    if (!registry || registry.schemaVersion !== REGISTRY_SCHEMA_VERSION || !Array.isArray(registry.projects)) {
        throw new Error('Registry schema is invalid.');
    }
    for (const project of registry.projects) {
        if (!project.id || !project.path || !project.name || !LIFECYCLES.includes(project.lifecycle) ||
            !PRIORITIES.includes(project.priority) || !Array.isArray(project.tags) || !Array.isArray(project.notes)) {
            throw new Error('Registry contains an invalid project entry.');
        }
    }
    return registry;
}

function canonicalKey(projectPath) {
    const resolved = path.resolve(projectPath);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function canonicalPath(projectPath) {
    try {
        return fs.realpathSync(projectPath);
    } catch {
        return path.resolve(projectPath);
    }
}

function defaultProject(projectPath, options = {}) {
    const canonical = canonicalPath(projectPath);
    return {
        id: crypto.randomUUID(),
        path: canonical,
        name: options.name || path.basename(canonical),
        lifecycle: options.lifecycle || 'planned',
        tags: options.tags || [],
        favorite: Boolean(options.favorite),
        priority: options.priority || 'normal',
        adoptedAt: new Date().toISOString(),
        notes: [],
        summary: null,
    };
}

export function readRegistry(filePath = REGISTRY_PATH) {
    const state = readJsonFile(filePath, emptyRegistry());
    if (!state.valid) return false;
    return validateRegistry(state.value);
}

export function saveRegistry(registry, filePath = REGISTRY_PATH) {
    validateRegistry(registry);
    writeJsonFile(filePath, registry);
    return registry;
}

function findProject(registry, identifier) {
    const direct = registry.projects.find((project) => project.id === identifier);
    if (direct) return direct;
    const matches = registry.projects.filter((project) => project.name === identifier);
    if (matches.length > 1) throw new Error(`Project name is ambiguous: ${identifier}`);
    if (matches.length === 0) throw new Error(`Project was not found: ${identifier}`);
    return matches[0];
}

const unchanged = Symbol('unchanged');

export function updateRegistry(mutator, filePath = REGISTRY_PATH) {
    let result;
    withJsonFileLock(filePath, (marker) => {
        const state = readJsonFile(filePath, emptyRegistry());
        if (!state.valid) throw new Error(`Registry file is invalid and was preserved: ${filePath}`);
        const registry = validateRegistry(state.value);
        result = mutator(registry);
        if (result === unchanged) return;
        validateRegistry(registry);
        writeJsonFileLocked(filePath, registry, marker);
    });
    return result;
}

export function adoptProject(projectPath, options = {}, filePath = REGISTRY_PATH) {
    const canonical = canonicalPath(projectPath);
    if (!fs.existsSync(canonical) || !fs.statSync(canonical).isDirectory()) {
        throw new Error(`Project path is not a directory: ${canonical}`);
    }

    const project = defaultProject(canonical, options);
    updateRegistry((registry) => {
        if (registry.projects.some((item) => canonicalKey(item.path) === canonicalKey(canonical))) {
            throw new Error(`Project is already adopted: ${canonical}`);
        }
        registry.projects.push(project);
    }, filePath);
    return project;
}

export function resolveProject(identifier, filePath = REGISTRY_PATH) {
    const registry = readRegistry(filePath);
    if (registry === false) throw new Error(`Registry file is invalid and was preserved: ${filePath}`);
    return findProject(registry, identifier);
}

export function resolveProjectByPath(projectPath, filePath = REGISTRY_PATH) {
    const registry = readRegistry(filePath);
    if (registry === false) throw new Error(`Registry file is invalid and was preserved: ${filePath}`);
    const key = canonicalKey(canonicalPath(projectPath));
    const project = registry.projects.find((item) => canonicalKey(item.path) === key);
    if (!project) throw Object.assign(new Error(`Project was not found for path: ${projectPath}`), { code: 'PROJECT_NOT_FOUND' });
    return project;
}

export function lookupScanProject(projectPath, filePath, warnings) {
    try {
        return resolveProjectByPath(projectPath, filePath);
    } catch (error) {
        if (error.code !== 'PROJECT_NOT_FOUND') {
            warnings.push('Could not read the Catnip registry. Saved task filters, hidden tasks and project notes are unavailable.');
        }
        return null;
    }
}

export function updateProject(identifier, changes, filePath = REGISTRY_PATH) {
    let updated;
    updateRegistry((registry) => {
        const project = findProject(registry, identifier);
        const index = registry.projects.findIndex((item) => item.id === project.id);
        updated = { ...project, ...changes };
        validateRegistry({ ...registry, projects: [updated] });
        registry.projects[index] = updated;
    }, filePath);
    return updated;
}

export function updateProjectNotes(expected, mutateNotes, filePath = REGISTRY_PATH) {
    let project;
    updateRegistry((registry) => {
        const matches = registry.projects.filter((item) => item.id === expected.id);
        if (matches.length !== 1 || matches[0].path !== expected.path) {
            throw Object.assign(new Error('Library entry changed. Refresh the library and try again.'), { code: 'PROJECT_CHANGED' });
        }
        project = matches[0];
        if (mutateNotes(project.notes) === false) return unchanged;
    }, filePath);
    return project;
}

export function appendProjectNote(expected, note, filePath = REGISTRY_PATH) {
    return updateProjectNotes(expected, (notes) => notes.push(note), filePath);
}

function checkedEntry(registry, expected) {
    const matches = registry.projects.filter((item) => item.id === expected.id);
    if (matches.length !== 1 || !isDeepStrictEqual(matches[0], expected)) {
        throw new Error('Library entry changed. Refresh the library and try again.');
    }
    return matches[0];
}

export function changeLifecycle(expected, lifecycle, filePath = REGISTRY_PATH) {
    return updateRegistry((registry) => {
        checkedEntry(registry, expected).lifecycle = lifecycle;
        return registry.projects;
    }, filePath);
}

export function removeConfirmedProject(expected, filePath = REGISTRY_PATH, onWarning = process.emitWarning) {
    const projects = updateRegistry((registry) => {
        const project = checkedEntry(registry, expected);
        registry.projects = registry.projects.filter((item) => item !== project);
        return registry.projects;
    }, filePath);
    try {
        forgetHistory(expected.id, filePath);
    } catch {
        onWarning('History cleanup is pending. Check history.json before the next history write.');
    }
    return projects;
}

export function forgetProject(identifier, filePath = REGISTRY_PATH) {
    const project = resolveProject(identifier, filePath);
    removeConfirmedProject(project, filePath);
    return project;
}

export function listProjects(filters = {}, filePath = REGISTRY_PATH) {
    const registry = readRegistry(filePath);
    if (registry === false) throw new Error(`Registry file is invalid and was preserved: ${filePath}`);
    return registry.projects.filter((project) =>
        (!filters.status || project.lifecycle === filters.status) &&
        (!filters.tag || project.tags.includes(filters.tag)) &&
        (!filters.favorite || project.favorite) &&
        (!filters.priority || project.priority === filters.priority));
}
