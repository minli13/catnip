import fs from 'node:fs';
import path from 'node:path';

import { runGit } from './git.js';

export const IGNORED_DIRS = new Set([
    '.git',
    'node_modules',
    '.next',
    'dist',
    'build',
    'coverage',
    '.venv',
    'venv',
    '__pycache__',
]);

function newestFileTime(directory, warnings, fileSystem = fs, maxDepth = 32, maxFiles = 10000) {
    let latest = 0;
    let filesVisited = 0;

    function visit(current, depth) {
        if (depth > maxDepth) {
            warnings.push(`Skipped activity traversal beyond depth ${maxDepth} at ${current}.`);
            return;
        }

        let entries;
        try {
            entries = fileSystem.readdirSync(current, { withFileTypes: true });
        } catch {
            warnings.push(`Unable to read ${current}.`);
            return;
        }

        for (const entry of entries) {
            if (entry.isSymbolicLink()) continue;
            if (entry.isDirectory() && IGNORED_DIRS.has(entry.name)) continue;

            const fullPath = path.join(current, entry.name);
            try {
                if (entry.isDirectory()) {
                    visit(fullPath, depth + 1);
                } else if (entry.isFile()) {
                    if (filesVisited >= maxFiles) {
                        warnings.push(`Skipped activity files after reaching the limit of ${maxFiles}.`);
                        return;
                    }
                    filesVisited += 1;
                    latest = Math.max(latest, fileSystem.statSync(fullPath).mtimeMs);
                }
            } catch {
                warnings.push(`Unable to inspect ${fullPath}.`);
            }
        }
    }

    visit(directory, 0);

    if (latest) return new Date(latest);

    try {
        return new Date(fileSystem.statSync(directory).mtimeMs);
    } catch {
        warnings.push(`Unable to determine activity for ${directory}.`);
        return null;
    }
}

export function getProjectActivityDetails(project, {
    gitRunner = runGit,
    fileSystem = fs,
    maxDepth = 32,
    maxFiles = 10000,
} = {}) {
    const warnings = [];
    const commit = gitRunner(project, ['log', '-1', '--format=%cI']);
    const commitValue = typeof commit === 'string' ? commit : commit?.value;
    const commitDate = commitValue ? new Date(commitValue) : null;

    if (commitDate && !Number.isNaN(commitDate.getTime())) {
        return { date: commitDate, source: 'git', warnings };
    }

    const date = newestFileTime(project, warnings, fileSystem, maxDepth, maxFiles);
    return {
        date,
        source: date ? 'filesystem' : 'unknown',
        warnings,
    };
}

export function getProjectActivity(project, options = {}) {
    return getProjectActivityDetails(project, options).date ?? new Date(0);
}
