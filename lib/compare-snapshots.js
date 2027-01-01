import { validSnapshot } from './project-history.js';

function unavailable(snapshot) {
    if (['partial', 'restricted', 'oversized', 'unadopted'].includes(snapshot?.coverage)) return snapshot.coverage;
    if (snapshot?.version != null && snapshot.version !== 1) return 'unsupported-version';
    if (snapshot?.discoveryVersion != null && snapshot.discoveryVersion !== 1) return 'unsupported-discovery';
    return validSnapshot(snapshot) ? null : 'invalid-snapshot';
}

function indexTasks(snapshot) {
    const tasks = new Map();
    for (const [state, ids] of Object.entries(snapshot.ids)) {
        for (const id of ids) tasks.set(id, state);
    }
    return tasks;
}

function transition(before, after) {
    if (before === 'ambiguous' || after === 'ambiguous') return 'uncertain';
    if (before === after) return 'unchanged';
    if (!before) return 'newlyObserved';
    if (!after) return 'noLongerDetected';
    // Only report the observed destination, never intermediate actions.
    if (after === 'open') return before === 'completed' ? 'reopened' : 'restored';
    return after;
}

export function compareSnapshots(previous, current) {
    const currentIssue = unavailable(current);
    if (currentIssue) return { status: currentIssue };
    if (previous == null) return { status: 'no-baseline' };
    const previousIssue = unavailable(previous);
    if (previousIssue) return { status: previousIssue };
    if (previous.projectId !== current.projectId) return { status: 'different-project' };
    if (Date.parse(previous.recordedAt) >= Date.parse(current.recordedAt)) return { status: 'out-of-order' };
    if (previous.scopeId !== current.scopeId) return { status: 'scope-changed' };

    const before = indexTasks(previous);
    const after = indexTasks(current);
    const counts = {
        newlyObserved: 0, noLongerDetected: 0, completed: 0, reopened: 0,
        hidden: 0, restored: 0, uncertain: 0, unchanged: 0,
    };
    for (const id of new Set([...before.keys(), ...after.keys()])) {
        counts[transition(before.get(id), after.get(id))]++;
    }
    return { status: 'compared', counts };
}
