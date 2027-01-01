import { randomUUID } from 'node:crypto';

import { HISTORY_LIMIT, readHistoryStore, updateHistoryStore } from './history-store.js';
import { checkProject } from './project-filters.js';
import { validSnapshot } from './project-history.js';
import { readRegistry, REGISTRY_PATH } from './registry.js';
import { withJsonFileLock } from './storage.js';

function currentRegistry(expected, registryPath) {
    const registry = readRegistry(registryPath);
    if (!registry) throw new Error('Invalid registry. Project history was preserved.');
    checkProject(registry, expected);
    return registry;
}

export function readHistory(expected, registryPath = REGISTRY_PATH) {
    currentRegistry(expected, registryPath);
    const store = readHistoryStore(registryPath);
    return store.projects.find((entry) => entry.id === expected.id) ?? { id: expected.id, revision: null, snapshots: [] };
}

function changeHistory(expected, revision, snapshot, registryPath) {
    return withJsonFileLock(registryPath, (registryMarker) => {
        const registry = currentRegistry(expected, registryPath);
        return updateHistoryStore(registryPath, (store) => {
            const previous = store.projects.find((entry) => entry.id === expected.id);
            if ((previous?.revision ?? null) !== revision) throw new Error('History changed. Refresh and retry.');
            const snapshots = previous?.snapshots ?? [];
            if (snapshot && snapshots.length && Date.parse(snapshot.recordedAt) <= Date.parse(snapshots.at(-1).recordedAt)) {
                throw new Error('Visit must be newer than the latest recorded visit.');
            }
            const entry = {
                id: expected.id, revision: randomUUID(),
                snapshots: snapshot ? [...snapshots, snapshot].slice(-HISTORY_LIMIT) : [],
            };
            // Recover interrupted forget operations and removals made by earlier versions.
            const active = new Set(registry.projects.map((project) => project.id));
            store.projects = store.projects.filter((item) => item !== previous && active.has(item.id));
            store.projects.push(entry);
            return entry;
        }, registryMarker);
    });
}

export function appendVisit(expected, revision, snapshot, registryPath = REGISTRY_PATH) {
    if (!validSnapshot(snapshot) || snapshot.projectId !== expected.id) throw new Error('Invalid visit snapshot for this project.');
    return changeHistory(expected, revision, snapshot, registryPath);
}

export function clearConfirmedHistory(expected, revision, registryPath = REGISTRY_PATH) {
    return changeHistory(expected, revision, null, registryPath);
}
