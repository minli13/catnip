import { getProjectActivityDetails } from '../lib/activity.js';
import { findTodos } from './hunt.js';
import { sanitizeText } from '../lib/output.js';
import { createReport, renderJson } from '../lib/reports.js';
import { listProjects } from '../lib/registry.js';
import { savedFilters, saveScanSummary } from '../lib/project-filters.js';
import { hiddenRules } from '../lib/task-visibility.js';
import { readSettings } from '../lib/settings.js';

export async function statsAction(options = {}) {
    const projects = listProjects({}, options.registryPath);
    const settings = readSettings(options.settingsPath);
    const boundaries = settings.activityBoundaries;
    let missingCounts = 0;
    const warnings = [];
    const counts = { total: projects.length, lifecycle: {}, activity: {}, tasks: 0, freshness: { fresh: 0, stale: 0, unknown: 0 }, projects: [] };
    for (const project of projects) {
        counts.lifecycle[project.lifecycle] = (counts.lifecycle[project.lifecycle] || 0) + 1;
        let summary = project.summary;
        let activity = summary?.activityClass || 'unknown';
        if (options.refresh) {
            const details = getProjectActivityDetails(project.path);
            const age = details.date ? Math.floor((Date.now() - details.date.getTime()) / 86400000) : null;
            activity = age === null ? 'unknown' : age <= boundaries.active ? 'active' : age <= boundaries.idle ? 'idle' : age <= boundaries.sleeping ? 'sleeping' : 'dormant';
            const tasks = await findTodos(project.path, { project });
            const scanWarnings = [...details.warnings, ...tasks.warnings];
            summary = {
                scannedAt: new Date().toISOString(), activityAt: details.date?.toISOString() || null,
                activitySource: details.source, taskCounts: tasks.todos.length, warnings: scanWarnings,
                partial: scanWarnings.length > 0, activityClass: activity,
            };
            saveScanSummary(project, summary, options.registryPath);
        } else {
            try {
                savedFilters(project);
                hiddenRules(project);
            } catch (error) {
                warnings.push(sanitizeText(`${project.name}: Cached task count omitted. ${error.message}`).replaceAll('\n', ' '));
                summary = { ...summary, taskCounts: null };
            }
        }
        const scannedAt = summary?.scannedAt || null;
        if (scannedAt && Number.isSafeInteger(summary?.taskCounts) && summary.taskCounts >= 0) counts.tasks += summary.taskCounts;
        else missingCounts += 1;
        const issues = Array.isArray(summary?.warnings) ? summary.warnings : [];
        if (scannedAt && (summary?.partial || issues.length)) {
            const message = issues.length ? issues.join(' ') : 'Scan marked incomplete.';
            warnings.push(sanitizeText(`${project.name}: Partial scan. ${message}`).replaceAll('\n', ' '));
        }
        counts.activity[activity] = (counts.activity[activity] || 0) + 1;
        const freshness = scannedAt ? (Date.now() - new Date(scannedAt).getTime() <= 86400000 ? 'fresh' : 'stale') : 'unknown';
        counts.freshness[freshness] += 1;
        counts.projects.push({ id: project.id, name: project.name, activity, scannedAt, freshness });
    }
    if (missingCounts) warnings.push(`Task totals omit ${missingCounts} project(s). Run catnip stats --refresh to update counts.`);
    const report = createReport('stats', counts, warnings, warnings.length > 0);
    if (options.json) console.log(renderJson(report));
    else {
        console.log(`Projects: ${counts.total}\nTasks: ${counts.tasks}\nActivity: ${Object.entries(counts.activity).map(([key, value]) => `${key} ${value}`).join(', ') || 'none'}`);
        for (const warning of warnings) console.error(warning);
    }
    return counts;
}
