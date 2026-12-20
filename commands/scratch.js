import crypto from 'node:crypto';

import { resolveProject, updateProject } from '../lib/registry.js';
import { sanitizeText } from '../lib/output.js';

export function scratchAction(identifier, options = {}) {
    try {
        const project = resolveProject(identifier, options.registryPath);
        if (options.list) {
            if (project.notes.length === 0) console.log('No scratch notes found.');
            else project.notes.forEach((note) => console.log(`${note.createdAt} ${sanitizeText(note.text)}${note.next ? ` | next: ${sanitizeText(note.next)}` : ''}`));
            return project.notes;
        }
        if (!options.note) throw new Error('Provide --note or use --list.');
        const note = {
            id: crypto.randomUUID(),
            createdAt: new Date().toISOString(),
            text: String(options.note),
            next: options.next ? String(options.next) : null,
        };
        updateProject(identifier, { notes: [...project.notes, note] }, options.registryPath);
        console.log('Scratch note saved.');
        return note;
    } catch (error) {
        console.error(sanitizeText(error.message));
        process.exitCode = 2;
        return null;
    }
}
