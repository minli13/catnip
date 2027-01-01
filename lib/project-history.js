import { createHash } from 'node:crypto';

const MAX_TASKS = 10000;
const states = ['open', 'hidden', 'completed', 'ambiguous'];
const fingerprint = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

export function taskEvidence({ project, traversalId, saved, restricted, incomplete, tasks, inScope }) {
    if (!project?.id) return { coverage: 'unadopted' };
    if (restricted) return { coverage: 'restricted' };
    if (incomplete || !fingerprint(traversalId)) return { coverage: 'partial' };

    const scope = [traversalId, [...(saved?.include ?? [])].sort(), [...(saved?.exclude ?? [])].sort()];
    const scopeId = createHash('sha256').update(JSON.stringify(scope)).digest('hex');
    const ids = { open: [], hidden: [], completed: [], ambiguous: [] };
    let total = 0;
    for (const task of tasks) {
        if (inScope && !inScope(task)) continue;
        if (++total > MAX_TASKS) return { coverage: 'oversized' };
        const state = task.ambiguous ? 'ambiguous' : task.hidden ? 'hidden' : task.completed ? 'completed' : 'open';
        ids[state].push(task.id);
    }
    for (const state of states) ids[state].sort();
    return {
        coverage: 'complete', projectId: project.id, discoveryVersion: 1, scopeId, ids,
        counts: { open: ids.open.length + ids.ambiguous.length, hidden: ids.hidden.length, completed: ids.completed.length },
    };
}

function exactKeys(value, keys) {
    return value && typeof value === 'object' && !Array.isArray(value) &&
        Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

export function validSnapshot(value) {
    if (!exactKeys(value, ['version', 'recordedAt', 'coverage', 'projectId', 'discoveryVersion', 'scopeId', 'ids', 'counts']) ||
        value.version !== 1 || value.discoveryVersion !== 1 || value.coverage !== 'complete' ||
        typeof value.projectId !== 'string' || !value.projectId.trim() || !fingerprint(value.scopeId) ||
        typeof value.recordedAt !== 'string' || !Number.isFinite(Date.parse(value.recordedAt)) ||
        new Date(value.recordedAt).toISOString() !== value.recordedAt ||
        !exactKeys(value.ids, states) || !exactKeys(value.counts, ['open', 'hidden', 'completed'])) return false;

    const { ids, counts } = value;
    const seen = new Set();
    let total = 0;
    for (const state of states) {
        const list = ids[state];
        if (!Array.isArray(list)) return false;
        total += list.length;
        if (total > MAX_TASKS) return false;
        for (const [index, id] of list.entries()) {
            if (!fingerprint(id) || id < list[index - 1]) return false;
            if (state === 'ambiguous' && id === list[index - 1]) continue;
            if (seen.has(id) || (state === 'ambiguous' && id !== list[index + 1])) return false;
            seen.add(id);
        }
    }
    return counts.open === ids.open.length + ids.ambiguous.length &&
        counts.hidden === ids.hidden.length && counts.completed === ids.completed.length;
}

export function visitSnapshot({ action, status, json, export: format, output, projectId, recordedAt }, evidence) {
    if (!['cli-rescue', 'welcome-rescue', 'dashboard-rescue'].includes(action) ||
        status !== 'success' || json || format || output || evidence?.coverage !== 'complete' ||
        projectId !== evidence.projectId) return null;
    const snapshot = { ...evidence, version: 1, recordedAt };
    return validSnapshot(snapshot) ? snapshot : null;
}
