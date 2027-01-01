import { compareSnapshots } from './compare-snapshots.js';

export const skippedVisit = {
    partial: 'Task scan incomplete', restricted: 'Temporary task filters active', oversized: 'Task limit exceeded',
    unadopted: 'Project unavailable in the library',
};

export function comparisonSummary(previous, current) {
    const { status, counts } = compareSnapshots(previous, current);
    if (status === 'no-baseline') return 'First recorded visit. No earlier baseline.';
    if (status === 'scope-changed') return 'Scan scope changed. New baseline recorded.';
    if (status !== 'compared') return 'Comparison unavailable.';
    const labels = {
        newlyObserved: 'newly observed', noLongerDetected: 'no longer detected',
        completed: 'completed', reopened: 'reopened', hidden: 'hidden', restored: 'restored',
        uncertain: counts.uncertain === 1 ? 'uncertain task ID' : 'uncertain task IDs',
    };
    const changes = Object.entries(labels).filter(([key]) => counts[key]).map(([key, label]) => `${counts[key]} ${label}`);
    return `Since ${previous.recordedAt}: ${changes.join(' · ') || 'No task changes detected.'}`;
}
