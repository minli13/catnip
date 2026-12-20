import fs from 'node:fs';
import path from 'node:path';

import { IGNORED_DIRS } from './activity.js';

export const PROJECT_MARKERS = [
    '.git',
    'package.json',
    'pyproject.toml',
    'Cargo.toml',
    'go.mod',
];

export function findProjectMarkers(directory, fileSystem = fs, warnings = null) {
    let entries;
    try {
        entries = fileSystem.readdirSync(directory, { withFileTypes: true });
    } catch {
        if (warnings) warnings.push(`Unable to inspect ${directory}.`);
        return [];
    }

    const names = new Set(entries.map((entry) => entry.name));
    return PROJECT_MARKERS.filter((marker) => names.has(marker));
}

export function isProjectDirectory(directory, fileSystem = fs) {
    return findProjectMarkers(directory, fileSystem).length > 0;
}

export function discoverProjects(root, fileSystem = fs) {
    const projects = [];
    const warnings = [];
    let entries;

    try {
        entries = fileSystem.readdirSync(root, { withFileTypes: true });
    } catch {
        return { projects, warnings: [`Unable to read ${root}.`] };
    }

    for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        if (!entry.isDirectory() || entry.name.startsWith('.') || IGNORED_DIRS.has(entry.name)) continue;

        const directory = path.join(root, entry.name);
        const markers = findProjectMarkers(directory, fileSystem, warnings);
        if (markers.length === 0) continue;

        projects.push({ name: entry.name, directory, markers });
    }

    return { projects, warnings };
}
