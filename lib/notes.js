import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

import { appendProjectNote, updateProjectNotes } from './registry.js';

function noteError(code, message) {
    return Object.assign(new Error(message), { code });
}

function validateFields(fields) {
    const keys = Object.keys(fields);
    if (!keys.length || keys.some((key) => key !== 'text' && key !== 'next')) {
        throw noteError('INVALID_NOTE', 'Provide note text or a next action.');
    }
    if (Object.hasOwn(fields, 'text') && (typeof fields.text !== 'string' || !fields.text.trim())) {
        throw noteError('INVALID_NOTE', 'Note text cannot be blank.');
    }
    if (Object.hasOwn(fields, 'next') && fields.next !== null &&
        (typeof fields.next !== 'string' || !fields.next.trim())) {
        throw noteError('INVALID_NOTE', 'Provide a next action or explicitly clear it.');
    }
}

export function addNote(project, { text, next = null }, { registryPath, now = Date.now } = {}) {
    validateFields({ text, next });
    const note = { id: randomUUID(), createdAt: new Date(now()).toISOString(), text, next };
    return appendProjectNote(project, note, registryPath);
}

function findNote(notes, id) {
    if (typeof id !== 'string' || !id.trim()) throw noteError('INVALID_NOTE_ID', 'A note ID is required.');
    const matches = notes.filter((note) => note?.id === id);
    if (!matches.length) throw noteError('NOTE_NOT_FOUND', 'Note not found in this project.');
    if (matches.length > 1) throw noteError('AMBIGUOUS_NOTE', 'More than one note has this ID.');
    return matches[0];
}

export function resolveNote(project, id) {
    return findNote(project.notes, id);
}

function changeNote(project, id, registryPath, mutate) {
    const expected = resolveNote(project, id);
    return updateProjectNotes(project, (notes) => {
        const current = findNote(notes, id);
        if (!isDeepStrictEqual(current, expected)) {
            throw noteError('NOTE_CHANGED', 'This note changed elsewhere. Review the saved version.');
        }
        return mutate(notes, current);
    }, registryPath);
}

export function editNote(project, id, fields, { registryPath, now = Date.now } = {}) {
    validateFields(fields);
    return changeNote(project, id, registryPath, (notes, current) => {
        const updated = { ...current, ...fields };
        if (updated.text === current.text && (updated.next ?? null) === (current.next ?? null)) return false;
        updated.updatedAt = new Date(now()).toISOString();
        notes[notes.indexOf(current)] = updated;
    });
}

export function removeConfirmedNote(project, id, { registryPath } = {}) {
    return changeNote(project, id, registryPath, (notes, current) => {
        notes.splice(notes.indexOf(current), 1);
    });
}
