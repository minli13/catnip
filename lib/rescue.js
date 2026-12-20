import fs from 'node:fs';
import path from 'node:path';

import { getProjectActivityDetails } from './activity.js';
import { runGit } from './git.js';
import { inspectProject } from './intelligence.js';
import { sanitizeText } from './output.js';
import { createReport } from './reports.js';
import { resolveProject, resolveProjectByPath } from './registry.js';
import { findTodos } from './todos.js';

export async function buildRescueReport(project = process.cwd(), options = {}) {
    let registryEntry = null;
    let target = path.resolve(project);
    if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
        try {
            registryEntry = resolveProjectByPath(target, options.registryPath);
        } catch {
            // Unregistered path-based rescue remains supported.
        }
    } else {
        try {
            registryEntry = resolveProject(project, options.registryPath);
            target = registryEntry.path;
        } catch {
            // Preserve the existing invalid-path error below.
        }
    }
    if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
        const error = new Error(`"${target}" is not a valid project directory.`);
        error.code = 'CATNIP_INVALID_PROJECT';
        throw error;
    }

    const activity = getProjectActivityDetails(target);
    const todoResult = await findTodos(target);
    const intelligence = inspectProject(target);
    const branch = runGit(target, ['branch', '--show-current']).value;
    const status = runGit(target, ['status', '--short']).value;
    const ageDays = activity.date
        ? Math.max(0, Math.floor((Date.now() - activity.date.getTime()) / 86400000))
        : null;

    const activityLabel = activity.date
        ? `${activity.date.toLocaleDateString()} (${ageDays} day${ageDays === 1 ? '' : 's'} ago)`
        : 'unknown';
    const nextStep = todoResult.todos[0]
        ? `Start with ${sanitizeText(todoResult.todos[0].tag)} in ${sanitizeText(todoResult.todos[0].file)}:${todoResult.todos[0].line} — ${sanitizeText(todoResult.todos[0].text)}`
        : status ? 'Review the current uncommitted changes and run the project tests.'
            : 'Open the README and identify the smallest useful next feature or test.';
    const data = {
        name: path.basename(target),
        path: target,
        activity: { label: activityLabel, source: activity.source, date: activity.date?.toISOString() || null },
        git: { branch: sanitizeText(branch), status: Boolean(status) },
        tasks: {
            count: todoResult.todos.length,
            items: todoResult.todos.map((todo) => ({
                file: sanitizeText(todo.file),
                line: todo.line,
                marker: sanitizeText(todo.tag),
                text: sanitizeText(todo.text),
            })),
        },
        latestNote: registryEntry?.notes.at(-1) || null,
        intelligence: {
            ...intelligence,
            stack: {
                languages: intelligence.stack.languages.map(sanitizeText),
                frameworks: intelligence.stack.frameworks.map(sanitizeText),
            },
            warnings: intelligence.warnings.map(sanitizeText),
            readme: {
                ...intelligence.readme,
                description: intelligence.readme.description ? sanitizeText(intelligence.readme.description) : null,
            },
            scripts: Object.fromEntries(Object.entries(intelligence.scripts).map(([name, command]) => [sanitizeText(name), sanitizeText(command)])),
            recentCommits: intelligence.recentCommits.map((commit) => ({
                date: sanitizeText(commit.date),
                subject: sanitizeText(commit.subject),
            })),
        },
        nextStep,
    };
    const warnings = [...activity.warnings, ...todoResult.warnings, ...intelligence.warnings];
    return createReport('rescue', data, warnings.map(sanitizeText), warnings.length > 0);
}
