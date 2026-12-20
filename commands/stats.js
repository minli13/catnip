import { getProjectActivityDetails } from '../lib/activity.js';
import { findTodos } from './hunt.js';
import { createReport, renderJson } from '../lib/reports.js';
import { listProjects, updateProject } from '../lib/registry.js';
import { readSettings } from '../lib/settings.js';

export async function statsAction(options = {}) {
    const projects = listProjects({}, options.registryPath);
    const settings = readSettings(options.settingsPath);
    const boundaries = settings.activityBoundaries;
    const counts = { total: projects.length, lifecycle: {}, activity: {}, tasks: 0, freshness: { fresh: 0, stale: 0, unknown: 0 }, projects: [] };
    for (const project of projects) {
        counts.lifecycle[project.lifecycle] = (counts.lifecycle[project.lifecycle] || 0) + 1;
        let activity = project.summary?.activityClass || 'unknown';
        let scannedAt = project.summary?.scannedAt || null;
        if (options.refresh) {
            const details = getProjectActivityDetails(project.path);
            const age = details.date ? Math.floor((Date.now() - details.date.getTime()) / 86400000) : null;
            activity = age === null ? 'unknown' : age <= boundaries.active ? 'active' : age <= boundaries.idle ? 'idle' : age <= boundaries.sleeping ? 'sleeping' : 'dormant';
            const tasks = await findTodos(project.path);
            counts.tasks += tasks.todos.length;
            scannedAt = new Date().toISOString();
            updateProject(project.id, {
                summary: { scannedAt, activityAt: details.date?.toISOString() || null, activitySource: details.source, taskCounts: tasks.todos.length, warnings: [...details.warnings, ...tasks.warnings], partial: tasks.warnings.length > 0, activityClass: activity },
            }, options.registryPath);
        } else if (project.summary?.taskCounts) counts.tasks += project.summary.taskCounts;
        counts.activity[activity] = (counts.activity[activity] || 0) + 1;
        const freshness = scannedAt ? (Date.now() - new Date(scannedAt).getTime() <= 86400000 ? 'fresh' : 'stale') : 'unknown';
        counts.freshness[freshness] += 1;
        counts.projects.push({ id: project.id, name: project.name, activity, scannedAt, freshness });
    }
    const report = createReport('stats', counts, [], false);
    if (options.json) console.log(renderJson(report));
    else console.log(`Projects: ${counts.total}\nTasks: ${counts.tasks}\nActivity: ${Object.entries(counts.activity).map(([key, value]) => `${key} ${value}`).join(', ') || 'none'}`);
    return counts;
}
