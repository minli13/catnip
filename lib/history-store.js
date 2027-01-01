import fs from 'node:fs';
import path from 'node:path';

import { validSnapshot } from './project-history.js';
import { readJsonFile, withJsonFileLock } from './storage.js';

export const HISTORY_LIMIT = 10;

function historyPath(registryPath) {
    const name = path.basename(registryPath);
    return path.join(path.dirname(registryPath), name === 'registry.json' ? 'history.json' : `${name}.history.json`);
}

function validHistory(value) {
    if (value?.schemaVersion !== 1 || Object.keys(value).length !== 2 || !Array.isArray(value.projects)) return false;
    const seen = new Set();
    for (const entry of value.projects) {
        if (!entry || Object.keys(entry).length !== 3 || typeof entry.id !== 'string' || !entry.id.trim() ||
            seen.has(entry.id) || typeof entry.revision !== 'string' ||
            !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(entry.revision) ||
            !Array.isArray(entry.snapshots) || entry.snapshots.length > HISTORY_LIMIT) return false;
        seen.add(entry.id);
        let previous = -Infinity;
        for (const snapshot of entry.snapshots) {
            if (!validSnapshot(snapshot) || snapshot.projectId !== entry.id || Date.parse(snapshot.recordedAt) <= previous) return false;
            previous = Date.parse(snapshot.recordedAt);
        }
    }
    return true;
}

export function readHistoryStore(registryPath) {
    const file = historyPath(registryPath);
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (stat && !stat.isFile()) throw new Error('History must be a regular file.');
    const { valid, value } = readJsonFile(file, { schemaVersion: 1, projects: [] });
    if (!valid || !validHistory(value)) {
        throw new Error('Invalid or unsupported history was preserved. Restore a compatible history backup before retrying.');
    }
    return value;
}

export function updateHistoryStore(registryPath, mutate, registryMarker) {
    const file = historyPath(registryPath);
    return withJsonFileLock(file, (marker) => {
        const store = readHistoryStore(registryPath);
        const result = mutate(store);
        if (!result) return;
        if (!validHistory(store)) throw new Error('Invalid project history update.');
        // Never fall back to copying over the previous history after a failed rename.
        const handle = fs.openSync(marker, 'r+');
        try {
            fs.writeFileSync(handle, JSON.stringify(store));
            fs.fsyncSync(handle);
        } finally {
            fs.closeSync(handle);
        }
        if (registryMarker && !fs.existsSync(registryMarker)) throw new Error('Registry lock lost. Refresh and retry.');
        fs.renameSync(marker, file);
        return result;
    });
}

export function forgetHistory(id, registryPath) {
    if (!fs.existsSync(historyPath(registryPath))) return;
    updateHistoryStore(registryPath, (store) => {
        const index = store.projects.findIndex((entry) => entry.id === id);
        if (index === -1) return false;
        store.projects.splice(index, 1);
        return true;
    });
}
