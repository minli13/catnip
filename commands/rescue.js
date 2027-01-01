import path from 'node:path';

import { getProjectActivity, getProjectActivityDetails } from '../lib/activity.js';
import { appendVisit, readHistory } from '../lib/history.js';
import { comparisonSummary, skippedVisit } from '../lib/history-summary.js';
import { visitSnapshot } from '../lib/project-history.js';
import { sanitizeText } from '../lib/output.js';
import { renderJson, renderMarkdownRescue, taskFilterSummary, writeReport } from '../lib/reports.js';
import { buildRescueReport } from '../lib/rescue.js';
import { createTheme } from '../lib/ui/theme.js';
import { resultMascot } from '../lib/ui/mascots.js';

export { getProjectActivity, getProjectActivityDetails } from '../lib/activity.js';

export function shouldShowGitStatus(branch, status) {
    return Boolean(branch || status);
}

export function validateExportFormat(value) {
    return !value || value === 'markdown';
}

export async function rescueAction(project = process.cwd(), options = {}) {
    const theme = createTheme();
    if (!validateExportFormat(options.export)) {
        console.error(`Unsupported export format "${sanitizeText(options.export)}". Use "markdown".`);
        process.exitCode = 2;
        return;
    }

    const history = !options.json && options.export === undefined && options.output === undefined;
    let expected, baseline, historyError;
    function onScanStart(entry) {
        expected = entry;
        try {
            baseline = readHistory(entry, options.registryPath);
        } catch (error) {
            historyError = error;
        }
    }
    let report;
    try {
        report = await buildRescueReport(project, history ? { ...options, history, onScanStart } : options);
    } catch (error) {
        if (!['CATNIP_INVALID_PROJECT', 'CATNIP_INVALID_PATTERN', 'CATNIP_INVALID_SEARCH', 'CATNIP_INVALID_ASSIGNEE'].includes(error.code)) throw error;
        console.error(theme.error(sanitizeText(error.message)));
        process.exitCode = 2;
        return;
    }

    const { data } = report;
    if (options.json) {
        console.log(renderJson(report));
        return report;
    }
    if (options.export === 'markdown') {
        const markdown = renderMarkdownRescue(report);
        if (options.output) writeReport(path.resolve(options.output), markdown);
        else console.log(markdown);
        return report;
    }

    console.log(theme.heading(`${resultMascot(data.tasks.count, 'task-list')}\n${sanitizeText(data.name)}`));
    console.log(`Path: ${sanitizeText(data.path)}`);
    console.log(`Last activity: ${sanitizeText(data.activity.label)} [${sanitizeText(data.activity.source)}]`);
    if (data.git.branch) console.log(`Git branch: ${sanitizeText(data.git.branch)}`);
    if (shouldShowGitStatus(data.git.branch, data.git.status)) console.log(`Git status: ${data.git.status ? 'has uncommitted changes' : 'clean'}`);
    for (const warning of report.warnings) console.log(theme.warning(`Warning: ${sanitizeText(warning)}`));
    console.log(`Unfinished markers: ${data.tasks.count}`);
    if (data.tasks.pathFilters || data.tasks.assignee || data.tasks.search || data.tasks.hiddenCount || data.tasks.completedCount) console.log(taskFilterSummary(data.tasks, data.tasks.count));
    console.log(`Stack: ${data.intelligence.stack.languages.concat(data.intelligence.stack.frameworks).join(', ') || 'unknown'}`);
    console.log(`README: ${data.intelligence.readme.present ? 'present' : 'missing'} | Tests: ${data.intelligence.tests.present ? 'present' : 'not detected'} | Docs: ${data.intelligence.docs.present ? 'present' : 'not detected'}`);
    if (data.latestNote) console.log(`Latest note: ${sanitizeText(data.latestNote.text)}${data.latestNote.next ? ` | next: ${sanitizeText(data.latestNote.next)}` : ''}`);
    console.log(`Next step: ${sanitizeText(data.nextStep)}`);
    if (!expected || options.interrupted?.()) return report;
    const reason = skippedVisit[report.evidence.coverage];
    if (reason) {
        console.log(`History: ${reason}. Visit not recorded.`);
        return report;
    }
    try {
        if (historyError) throw historyError;
        const snapshot = visitSnapshot({
            action: options.action ?? 'cli-rescue', status: 'success', projectId: expected.id,
            recordedAt: new Date().toISOString(),
        }, report.evidence);
        const summary = comparisonSummary(baseline.snapshots.at(-1), snapshot);
        appendVisit(expected, baseline.revision, snapshot, options.registryPath);
        console.log(`History: ${summary}`);
    } catch (error) {
        console.error(theme.warning(`Warning: Visit not recorded. ${sanitizeText(error.message)}`));
    }
    return report;
}
