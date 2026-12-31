import { createHash } from 'node:crypto';

import { checkProject, invalidateTaskCount } from './project-filters.js';
import { updateRegistry } from './registry.js';
import { resolveTaskStates } from './task-lifecycle.js';

function validateRules(rules, completed) {
    if (rules === undefined) return [];
    const ids = new Set();
    if (!Array.isArray(rules) || rules.some((rule) => {
        if (!rule || Object.keys(rule).length !== (completed ? 5 : 4) || typeof rule.id !== 'string' ||
            !/^[a-f0-9]{64}$/.test(rule.id) || ids.has(rule.id) ||
            typeof rule.file !== 'string' || /^[a-z]:/i.test(rule.file) ||
            rule.file.split(/[\\/]/).some((part) => !part || part === '.' || part === '..') ||
            typeof rule.marker !== 'string' || !rule.marker.trim() || /[\x00-\x1f\x7f-\x9f]/.test(rule.marker) ||
            !Number.isSafeInteger(rule.line) || rule.line < 1) return true;
        if (completed && (typeof rule.completedAt !== 'string' || !Number.isFinite(Date.parse(rule.completedAt)) ||
            new Date(rule.completedAt).toISOString() !== rule.completedAt)) return true;
        ids.add(rule.id);
        return false;
    })) {
        if (completed) throw new Error('Invalid completed task records. Restore the registry from backup before changing tasks.');
        throw new Error('Invalid hidden task rules. Restore the registry from backup before changing visibility.');
    }
    return rules;
}

export function hiddenRules(project) {
    return validateRules(project?.hiddenTasks, false);
}

export function completedRules(project, hidden = hiddenRules(project)) {
    const rules = validateRules(project?.completedTasks, true);
    if (rules.length && hidden.length) {
        const ids = new Set(hidden.map((rule) => rule.id));
        if (rules.some((rule) => ids.has(rule.id))) {
            throw new Error('Conflicting hidden and completed tasks. Restore the registry from backup before changing tasks.');
        }
    }
    return rules;
}

export function taskId(project, todo, assignee) {
    const text = todo.text.trim().replace(/\s+/gu, ' ');
    const identity = [project.id, todo.file, todo.tag, text, assignee ?? todo.ref ?? ''];
    return createHash('sha256').update(JSON.stringify(identity)).digest('hex');
}

// Resolve against the complete discovery set before any view can narrow duplicates.
export function matchVisibility(todos, rules, completions, markers, warnings) {
    const states = resolveTaskStates(todos, rules, completions, markers);
    for (const task of todos) {
        if (states.get(task.id).match === 'ambiguous') task.ambiguous = true;
    }
    function describe(rule) {
        const { state, task, match } = states.get(rule.id);
        if (task) {
            task[state] = true;
            return { ...rule, line: task.line, text: task.text, ref: task.ref, assignee: task.assignee, status: state };
        }
        if (match !== 'inactive marker') {
            const location = `${rule.file}:${rule.line} ${rule.marker}`;
            warnings.push(state === 'hidden'
                ? `Hidden task rule is ${match}: ${location}. Check the hidden list to restore it.`
                : `Completion is ${match}: ${location}. Check the completed list to reopen it.`);
        }
        return { ...rule, status: match };
    }
    return { hidden: rules.map(describe), completed: completions.map(describe) };
}

export function saveHiddenTask(expected, task, registryPath) {
    return updateRegistry((registry) => {
        const project = checkProject(registry, expected);
        const rules = hiddenRules(project);
        if (completedRules(project, rules).some((rule) => rule.id === task.id)) throw new Error('Task is completed. Reopen it first.');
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
        completedRules(project, rules);
        const remaining = rules.filter((rule) => rule.id !== id);
        if (remaining.length === rules.length) throw new Error('Hidden task not found. Check the full ID in the hidden list.');
        if (remaining.length) project.hiddenTasks = remaining;
        else delete project.hiddenTasks;
        invalidateTaskCount(project);
        return project;
    }, registryPath);
}
