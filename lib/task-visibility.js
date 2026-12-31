import { createHash } from 'node:crypto';

import { checkProject, invalidateTaskCount } from './project-filters.js';
import { updateRegistry } from './registry.js';

export function hiddenRules(project) {
    const rules = project?.hiddenTasks;
    if (rules === undefined) return [];
    const ids = new Set();
    if (!Array.isArray(rules) || rules.some((rule) => {
        if (!rule || Object.keys(rule).length !== 4 || typeof rule.id !== 'string' ||
            !/^[a-f0-9]{64}$/.test(rule.id) || ids.has(rule.id) ||
            typeof rule.file !== 'string' || /^[a-z]:/i.test(rule.file) ||
            rule.file.split(/[\\/]/).some((part) => !part || part === '.' || part === '..') ||
            typeof rule.marker !== 'string' || !rule.marker.trim() || /[\x00-\x1f\x7f-\x9f]/.test(rule.marker) ||
            !Number.isSafeInteger(rule.line) || rule.line < 1) return true;
        ids.add(rule.id);
        return false;
    })) {
        throw new Error('Invalid hidden task rules. Restore the registry from backup before changing visibility.');
    }
    return rules;
}

export function taskId(project, todo, assignee) {
    const text = todo.text.trim().replace(/\s+/gu, ' ');
    const identity = [project.id, todo.file, todo.tag, text, assignee ?? todo.ref ?? ''];
    return createHash('sha256').update(JSON.stringify(identity)).digest('hex');
}

// Resolve against the complete discovery set before any view can narrow duplicates.
export function matchHidden(todos, rules, markers, warnings) {
    const matches = new Map();
    for (const task of todos) {
        const first = matches.get(task.id);
        if (first) first.ambiguous = task.ambiguous = true;
        else matches.set(task.id, task);
    }
    return rules.map((rule) => {
        const task = matches.get(rule.id);
        if (task && !task.ambiguous && task.file === rule.file && task.tag === rule.marker) {
            task.hidden = true;
            return { ...rule, line: task.line, text: task.text, ref: task.ref, assignee: task.assignee, status: 'hidden' };
        }
        const status = task?.ambiguous ? 'ambiguous' : markers.includes(rule.marker) ? 'stale' : 'inactive marker';
        if (status !== 'inactive marker') {
            warnings.push(`Hidden task rule is ${status}: ${rule.file}:${rule.line} ${rule.marker}. Check the hidden list to restore it.`);
        }
        return { ...rule, status };
    });
}

export function saveHiddenTask(expected, task, registryPath) {
    return updateRegistry((registry) => {
        const project = checkProject(registry, expected);
        const rules = hiddenRules(project);
        if (rules.some((rule) => rule.id === task.id)) throw new Error('This task is already hidden.');
        project.hiddenTasks = [...rules, { id: task.id, file: task.file, marker: task.tag, line: task.line }];
        hiddenRules(project);
        invalidateTaskCount(project);
        return project;
    }, registryPath);
}

export function restoreTask(expected, id, registryPath) {
    return updateRegistry((registry) => {
        const project = checkProject(registry, expected);
        const rules = hiddenRules(project);
        const remaining = rules.filter((rule) => rule.id !== id);
        if (remaining.length === rules.length) throw new Error('Hidden task not found. Check the full ID in the hidden list.');
        if (remaining.length) project.hiddenTasks = remaining;
        else delete project.hiddenTasks;
        invalidateTaskCount(project);
        return project;
    }, registryPath);
}
