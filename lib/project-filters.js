import { isDeepStrictEqual } from 'node:util';

import { updateRegistry } from './registry.js';
import { taskPaths } from './task-paths.js';

export function savedFilters(project) {
    const rules = project?.taskFilters;
    if (rules === undefined) return undefined;
    try {
        const { include, exclude } = rules;
        if (Object.keys(rules).length === 2 && Array.isArray(include) && Array.isArray(exclude)) {
            const normalized = taskPaths(include, exclude)?.filters;
            if (normalized && isDeepStrictEqual(normalized, rules) &&
                new Set(include).size === include.length && new Set(exclude).size === exclude.length) return rules;
        }
    } catch {
        // Preserve malformed data until the user restores a valid registry.
    }
    throw Object.assign(new Error('Invalid saved task filters. Restore the registry from backup or use --all-tasks for a temporary scan.'), {
        code: 'CATNIP_INVALID_PATTERN',
    });
}

export function checkProject(registry, expected) {
    const matches = registry.projects.filter((item) => item.id === expected.id);
    if (matches.length !== 1 || matches[0].path !== expected.path ||
        !isDeepStrictEqual(matches[0].taskFilters, expected.taskFilters) ||
        !isDeepStrictEqual(matches[0].hiddenTasks, expected.hiddenTasks) ||
        !isDeepStrictEqual(matches[0].completedTasks, expected.completedTasks)) {
        throw new Error('Project or filters changed. Check the saved rules and retry.');
    }
    return matches[0];
}

export function invalidateTaskCount(project) {
    if (project.summary) project.summary = { ...project.summary, scannedAt: null, taskCounts: null };
}

export function changeFilters(expected, action, options, registryPath) {
    const changes = taskPaths([].concat(options.include ?? []), [].concat(options.exclude ?? []))?.filters;
    if (!changes || !['add', 'remove'].includes(action)) throw new Error('Specify --include or --exclude with a path pattern.');
    return updateRegistry((registry) => {
        const project = checkProject(registry, expected);
        const rules = savedFilters(project) ?? { include: [], exclude: [] };
        for (const kind of ['include', 'exclude']) {
            for (const pattern of changes[kind]) {
                const index = rules[kind].indexOf(pattern);
                if (action === 'add') {
                    if (index >= 0) throw new Error(`Already saved: --${kind} "${pattern}"`);
                    rules[kind].push(pattern);
                } else {
                    if (index < 0) throw new Error(`No saved rule: --${kind} "${pattern}"`);
                    rules[kind].splice(index, 1);
                }
            }
        }
        if (rules.include.length || rules.exclude.length) project.taskFilters = rules;
        else delete project.taskFilters;
        invalidateTaskCount(project);
        return project;
    }, registryPath);
}

export function saveScanSummary(expected, summary, registryPath) {
    return updateRegistry((registry) => {
        checkProject(registry, expected).summary = summary;
    }, registryPath);
}
