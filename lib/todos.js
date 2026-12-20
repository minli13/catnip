import { parse } from 'leasot';
import path from 'node:path';

import { collectTextFiles, readTextFile } from './traversal.js';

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

export async function findTodos(directory, options = {}) {
    const targetDir = path.resolve(directory);
    const { files, warnings } = await collectTextFiles(targetDir, options);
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

    const filteredTodos = filters.length > 0
        ? todos.filter((todo) => filters.includes(todo.tag.toUpperCase()))
        : todos;
    sortTodos(filteredTodos);
    return {
        files,
        todos: filteredTodos,
        warnings,
        groups: groupTodos(filteredTodos, options.groupBy === 'file' || options.groupBy === 'marker' ? options.groupBy : undefined),
    };
}
