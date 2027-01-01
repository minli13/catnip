import { parse } from 'leasot';
import path from 'node:path';

import { collectTextFiles, readTextFile } from './traversal.js';
import { taskPaths } from './task-paths.js';
import { taskEvidence } from './project-history.js';
import { savedFilters } from './project-filters.js';
import { lookupScanProject } from './registry.js';
import { completedRules, hiddenRules, matchVisibility, saveHiddenTask, taskId } from './task-visibility.js';

export const DEFAULT_MARKERS = ['FIXME', 'HACK', 'TODO', 'BUG', 'NOTE', 'OPTIMIZE', 'XXX'];
const TAG_SEVERITY = DEFAULT_MARKERS.concat('TASK');

function markerRank(tag) {
    const index = TAG_SEVERITY.indexOf(tag);
    return index === -1 ? TAG_SEVERITY.length : index;
}

function asList(value) {
    return Array.isArray(value) ? value : value ? [value] : [];
}

function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseMarkdownTasks(content, filename) {
    return content.split(/\r?\n/).flatMap((line, index) => {
        const match = line.match(/^\s*[-*+]\s+\[ \]\s+(.+)$/i);
        return match ? [{ file: filename, tag: 'TASK', line: index + 1, ref: '', text: match[1].trim() }] : [];
    });
}

function parseAdditionalMarkers(content, filename, markers) {
    if (markers.length === 0) return [];
    const pattern = new RegExp(`(?:^|[^A-Z0-9_])(${markers.map(escapeRegExp).join('|')})(?:\\s*:\\s*|\\s+)(.+)$`, 'i');
    return content.split(/\r?\n/).flatMap((line, index) => {
        const match = line.match(pattern);
        return match
            ? [{ file: filename, tag: match[1].toUpperCase(), line: index + 1, ref: '', text: match[2].trim() }]
            : [];
    });
}

function sortTodos(todos) {
    return todos.sort((a, b) => markerRank(a.tag) - markerRank(b.tag) ||
        a.file.localeCompare(b.file) || a.line - b.line || a.text.localeCompare(b.text));
}

function groupTodos(todos, groupBy) {
    if (!groupBy) return undefined;
    const groups = {};
    for (const todo of todos) {
        const key = groupBy === 'marker' ? todo.tag : todo.file;
        (groups[key] ||= []).push(todo);
    }
    return groups;
}

function assigneeHandle(value) {
    const handle = typeof value === 'string' && value.replace(/^@/, '');
    return handle && /^[\p{L}\p{N}_]+(?:[.-][\p{L}\p{N}_]+)*$/u.test(handle) ? handle.toLowerCase() : null;
}

export function taskAssignee(todo) {
    // A parenthesized reference takes precedence over any mention in the text.
    return assigneeHandle(todo.ref || todo.text.match(/^@[^\s:,]+/u)?.[0]);
}

export async function findTodos(directory, options = {}) {
    const assignees = [].concat(options.assignee ?? []);
    const handle = assigneeHandle(assignees[0]);
    if (assignees.length && (assignees.length !== 1 || !handle)) {
        throw Object.assign(new Error('Use --assignee once with a handle such as mandy or @mandy.'), {
            code: 'CATNIP_INVALID_ASSIGNEE',
        });
    }
    const queries = [].concat(options.search ?? []);
    const query = queries[0];
    if (queries.length && (queries.length !== 1 || typeof query !== 'string' || !query.trim() || /[\x00-\x1f\x7f-\x9f]/.test(query))) {
        throw Object.assign(new Error('Use --search once with nonblank, single-line text.'), { code: 'CATNIP_INVALID_SEARCH' });
    }
    const needle = query?.toLowerCase();
    const targetDir = path.resolve(directory);
    const temporary = taskPaths([].concat(options.include ?? []), [].concat(options.exclude ?? []));
    if (options.allTasks && temporary) {
        throw Object.assign(new Error('Use --all-tasks without --include or --exclude.'), { code: 'CATNIP_INVALID_PATTERN' });
    }
    let project = options.project;
    const registryWarnings = [];
    if (project === undefined) {
        project = lookupScanProject(targetDir, options.registryPath, registryWarnings);
    }
    if (!project && (options.showIds || options.showHidden || options.showCompleted)) {
        throw Object.assign(new Error(registryWarnings[0] || 'Adopt this project before using task IDs, hidden tasks or completed tasks.'), {
            code: 'CATNIP_INVALID_VISIBILITY',
        });
    }
    const saved = !temporary && !options.allTasks && savedFilters(project);
    const paths = saved ? taskPaths(saved.include, saved.exclude) : temporary;
    const { files, warnings, traversalId } = await collectTextFiles(targetDir, options);
    warnings.unshift(...registryWarnings);
    const todos = [];
    const additionalMarkers = asList(options.markers || options.marker)
        .map((marker) => String(marker).toUpperCase())
        .filter(Boolean);
    const markers = [...new Set([...DEFAULT_MARKERS, ...additionalMarkers])];
    const filters = asList(options.filterMarkers || options.filterMarker)
        .map((marker) => String(marker).toUpperCase())
        .filter(Boolean);

    for (const file of files) {
        const content = await readTextFile(file, warnings);
        if (content === null) continue;

        try {
            const parsed = await parse(content, {
                extension: file.extension,
                filename: file.relativePath,
                customTags: markers,
            });
            todos.push(...parsed);
            for (const additional of parseAdditionalMarkers(content, file.relativePath, additionalMarkers)) {
                if (!parsed.some((todo) => todo.tag === additional.tag && todo.line === additional.line)) {
                    todos.push(additional);
                }
            }
            if (file.extension.toLowerCase() === '.md') {
                todos.push(...parseMarkdownTasks(content, file.relativePath));
            }
        } catch {
            warnings.push(`Unable to parse ${file.relativePath}.`);
        }
    }

    let rules = [];
    let completions = [];
    try {
        rules = hiddenRules(project);
        completions = completedRules(project, rules);
    } catch (error) {
        warnings.push(error.message);
    }
    const incomplete = warnings.length > 0;
    let hidden = [];
    let completed = [];
    if (project && (rules.length || completions.length || options.showIds || options.identify || options.history)) {
        for (const todo of todos) {
            todo.assignee = taskAssignee(todo);
            todo.id = taskId(project, todo, todo.assignee);
        }
        ({ hidden, completed } = matchVisibility(todos, rules, completions, markers.concat('TASK'), warnings));
    }
    const available = todos.filter((todo) => !todo.hidden && !todo.completed);
    const inScope = (todo) => (!filters.length || filters.includes(todo.tag.toUpperCase())) && (!paths || paths.accepts(todo.file));
    const evidence = options.history && taskEvidence({
        project, traversalId, saved, incomplete, tasks: todos, inScope,
        restricted: Boolean(temporary || options.allTasks || handle || query || filters.length || additionalMarkers.length),
    });
    const matchesAssignee = (todo) => taskAssignee(todo) === handle;
    const matchesText = (todo) => todo.text.toLowerCase().includes(needle);
    const preview = (state) => sortTodos(todos.filter((todo) => todo[state] && inScope(todo) &&
        (!handle || matchesAssignee(todo)) && (!needle || matchesText(todo))));
    const visible = available.filter(inScope);
    const assigned = handle ? visible.filter(matchesAssignee) : visible;
    const filteredTodos = needle ? assigned.filter(matchesText) : assigned;
    sortTodos(filteredTodos);
    return {
        ...(evidence && { evidence }),
        ...(handle && { assignee: { handle, total: visible.length } }),
        ...(query && { search: { query, total: assigned.length } }),
        ...(paths && { pathFilters: { ...paths.filters, total: available.length, ...(saved && { saved: true }) } }),
        hidden,
        hiddenCount: hidden.filter((item) => item.status === 'hidden').length,
        completed,
        completedCount: completed.filter((item) => item.status === 'completed').length,
        ...(options.showHidden && { shownHidden: preview('hidden') }),
        ...(options.showCompleted && { shownCompleted: preview('completed') }),
        files,
        todos: filteredTodos,
        warnings,
        groups: groupTodos(filteredTodos, options.groupBy === 'file' || options.groupBy === 'marker' ? options.groupBy : undefined),
    };
}

export async function hideTask(project, id, registryPath, marker) {
    const result = await findTodos(project.path, { project, allTasks: true, showIds: true, marker });
    if (result.completed.some((item) => item.id === id)) throw new Error('Task is completed. Reopen it first.');
    const task = result.todos.find((item) => item.id === id);
    if (!task) throw new Error('Task not found or already hidden. Refresh Hunt and check the full task ID.');
    if (task.ambiguous) throw new Error('Multiple tasks match this ID. They will stay visible.');
    return saveHiddenTask(project, task, registryPath);
}
