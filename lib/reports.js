import fs from 'node:fs';

import { sanitizeText } from './output.js';

function safeList(values) {
    return values.map(sanitizeText);
}

export function createReport(command, data, warnings = [], partial = false) {
    return {
        schemaVersion: 1,
        command,
        data,
        warnings,
        partial,
    };
}

export function renderJson(report) {
    const data = report.data;
    // Schema-v1 reports predate the registry's optional edit timestamp.
    const publicNote = ({ updatedAt, ...note }) => note;
    if (report.command === 'rescue' && data.latestNote) {
        report = { ...report, data: { ...data, latestNote: publicNote(data.latestNote) } };
    } else if (report.command === 'den') {
        const projects = data.projects.map(({ taskFilters, hiddenTasks, completedTasks, ...project }) => {
            if (project.summary?.completionAware !== undefined) {
                const { completionAware, ...summary } = project.summary;
                project.summary = summary;
            }
            return { ...project, notes: project.notes.map(publicNote) };
        });
        report = { ...report, data: { ...data, projects } };
    }
    return sanitizeText(JSON.stringify(report, null, 2));
}

export function taskFilterSummary({ pathFilters: filters, assignee, search, hiddenCount, completedCount }, count) {
    const rules = [
        ...(filters?.include ?? []).map((value) => `--include "${value}"`),
        ...(filters?.exclude ?? []).map((value) => `--exclude "${value}"`),
    ];
    const parts = [];
    if (hiddenCount || completedCount) {
        const totals = [`${count} visible`];
        if (hiddenCount) totals.push(`${hiddenCount} hidden`);
        if (completedCount) totals.push(`${completedCount} completed`);
        parts.push(`${totals.join(' · ')} in this project.`);
    }
    if (filters) parts.push(`${filters.saved ? 'Saved task filters' : 'Task filters'}: ${rules.join(' ')}.`);
    if (assignee) parts.push(`Assigned to @${assignee.handle}: ${search?.total ?? count} of ${assignee.total} eligible tasks.`);
    if (search) parts.push(`Search ${JSON.stringify(search.query)} matched ${count} of ${search.total} eligible tasks.`);
    if (!count) {
        if (search?.total) parts.push('No tasks matched the search.');
        else if (assignee?.total) parts.push('No tasks matched the assignee.');
        else if (filters?.total) parts.push('No tasks matched the filters.');
        else if (search && !filters) parts.push('No eligible tasks to search.');
        else if (!hiddenCount && !completedCount) parts.push('No unfinished tasks found.');
    }
    if (filters) parts.push('Use --all-tasks to ignore path filters.');
    return parts.join(' ');
}

export function renderMarkdownRescue(report) {
    const { data } = report;
    const lines = [
        `# Rescue report: ${sanitizeText(data.name)}`,
        '',
        `- Path: ${sanitizeText(data.path)}`,
        `- Last activity: ${sanitizeText(data.activity.label)}`,
        `- Activity source: ${sanitizeText(data.activity.source)}`,
        `- Unfinished tasks: ${data.tasks.count}`,
        ...report.warnings.map((warning) => `- Warning: ${sanitizeText(warning)}`),
        ...(data.tasks.pathFilters || data.tasks.assignee || data.tasks.search || data.tasks.hiddenCount || data.tasks.completedCount ? [`- ${taskFilterSummary(data.tasks, data.tasks.count)}`] : []),
        ...(data.latestNote ? ['', `- Latest note: ${sanitizeText(data.latestNote.text)}${data.latestNote.next ? ` | next: ${sanitizeText(data.latestNote.next)}` : ''}`] : []),
        '',
        '## Intelligence',
        '',
        `- Languages: ${safeList(data.intelligence.stack.languages).join(', ') || 'unknown'}`,
        `- Frameworks: ${safeList(data.intelligence.stack.frameworks).join(', ') || 'none detected'}`,
        `- README: ${data.intelligence.readme.present ? 'present' : 'missing'}`,
        `- Tests: ${data.intelligence.tests.present ? 'present' : 'not detected'}`,
        `- Documentation: ${data.intelligence.docs.present ? 'present' : 'not detected'}`,
        '',
        '## Scripts',
        '',
    ];

    const scripts = Object.entries(data.intelligence.scripts);
    lines.push(...(scripts.length ? scripts.map(([name, command]) => `- \`${sanitizeText(name)}\`: ${sanitizeText(command)}`) : ['- None detected.']));
    lines.push('', '## Next step', '', sanitizeText(data.nextStep), '');
    return lines.join('\n');
}

export function writeReport(filePath, content, fileSystem = fs) {
    try {
        fileSystem.writeFileSync(filePath, content, { encoding: 'utf8', flag: 'wx' });
    } catch (error) {
        if (error.code === 'EEXIST') throw new Error(`Refusing to overwrite existing report: ${filePath}`);
        throw error;
    }
}
