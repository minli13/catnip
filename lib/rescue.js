import fs from 'node:fs';
import path from 'node:path';

import { getProjectActivityDetails } from './activity.js';
import { runGit } from './git.js';
import { inspectProject } from './intelligence.js';
import { sanitizeText } from './output.js';
import { createReport } from './reports.js';
import { lookupScanProject, resolveProject } from './registry.js';
import { findTodos, taskAssignee } from './todos.js';

export async function buildRescueReport(project = process.cwd(), options = {}) {
    let registryEntry = null;
    const registryWarnings = [];
    let target = path.resolve(project);
    if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
        registryEntry = lookupScanProject(target, options.registryPath, registryWarnings);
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

    if (registryEntry) options.onScanStart?.(registryEntry);
    const activity = getProjectActivityDetails(target);
    const todoResult = await findTodos(target, {
        project: registryEntry, include: options.include, exclude: options.exclude, allTasks: options.allTasks,
        search: options.search, assignee: options.assignee, identify: true, history: options.history,
    });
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
            ...(todoResult.hiddenCount && { hiddenCount: todoResult.hiddenCount }),
            ...(todoResult.completedCount && { completedCount: todoResult.completedCount }),
            ...(todoResult.assignee && { assignee: todoResult.assignee }),
            ...(todoResult.search && { search: todoResult.search }),
            ...(options.allTasks && { allTasks: true }),
            ...(todoResult.pathFilters && { pathFilters: todoResult.pathFilters }),
            count: todoResult.todos.length,
            items: todoResult.todos.map((todo) => Object.defineProperties({
                file: sanitizeText(todo.file),
                line: todo.line,
                marker: sanitizeText(todo.tag),
                text: sanitizeText(todo.text),
            }, {
                // Keep parser metadata available to the dashboard without extending schema-v1 JSON.
                id: { value: todo.id },
                ambiguous: { value: todo.ambiguous },
                ref: { value: sanitizeText(todo.ref) },
                assignee: { value: taskAssignee(todo) },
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
    Object.defineProperty(data.tasks, 'hidden', { value: todoResult.hidden });
    Object.defineProperty(data.tasks, 'completed', { value: todoResult.completed });
    const warnings = [...registryWarnings, ...activity.warnings, ...todoResult.warnings, ...intelligence.warnings];
    const report = createReport('rescue', data, warnings.map(sanitizeText), warnings.length > 0);
    if (options.history) Object.defineProperty(report, 'evidence', { value: todoResult.evidence });
    return report;
}
