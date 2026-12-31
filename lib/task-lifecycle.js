// Use the full discovery set with F17 IDs, before narrowing any view.
// State belongs to the ID. Only a unique match applies it to a live task.
export function resolveTaskStates(todos, hidden, completed, markers) {
    const states = new Map();
    for (const task of todos) {
        states.set(task.id, states.has(task.id)
            ? { state: 'open', match: 'ambiguous' }
            : { state: 'open', match: 'unique', task });
    }
    for (const [state, records] of [['hidden', hidden], ['completed', completed]]) {
        for (const record of records) {
            const entry = states.get(record.id);
            if (entry && entry.state !== 'open') throw new Error('Conflicting task records for the same ID.');
            const task = entry?.task;
            if (entry?.match === 'ambiguous' || (task && task.file === record.file && task.tag === record.marker)) {
                states.set(record.id, { ...entry, state });
            } else {
                const match = markers.includes(record.marker) ? 'stale' : 'inactive marker';
                states.set(record.id, { state, match });
            }
        }
    }
    return states;
}

export function transitionTask(entry, action) {
    if (!entry) throw new Error('Task not found. Check the full task ID.');
    if (entry.state === 'hidden') {
        if (action === 'restore') return 'open';
        throw new Error('Task is hidden. Restore it first.');
    }
    if (entry.state === 'completed') {
        if (action === 'reopen') return 'open';
        throw new Error('Task is completed. Reopen it first.');
    }
    if (entry.match !== 'unique') throw new Error('A unique task match is required.');
    if (action === 'hide') return 'hidden';
    if (action === 'complete') return 'completed';
    throw new Error('Task is already open.');
}
