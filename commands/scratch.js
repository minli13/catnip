import { confirm } from '@clack/prompts';
import { addNote, editNote, removeConfirmedNote, resolveNote } from '../lib/notes.js';
import { isInteractiveTerminal } from '../lib/ui/terminal.js';
import { resolveProject } from '../lib/registry.js';
import { sanitizeText } from '../lib/output.js';

function fail(error) {
    console.error(sanitizeText(error.message));
    process.exitCode = 2;
    return null;
}

async function removeNote(project, options, prompts) {
    const note = resolveNote(project, options.remove);
    if (options.yes !== true) {
        if (!(options.interactive ?? isInteractiveTerminal())) {
            throw new Error('Removing a note requires --yes in non-interactive mode.');
        }
        const approved = await prompts.confirm({
            message: [
                `Permanently remove this note from ${project.name} (${project.path})?`,
                `${note.createdAt} [${note.id}]`, note.text,
                ...(note.next ? [`Next: ${note.next}`] : []),
                'This cannot be undone.',
            ].map(sanitizeText).join('\n'),
            initialValue: false,
            active: 'Remove note',
            inactive: 'Keep note',
        });
        if (approved !== true) {
            console.log('Note kept.');
            return null;
        }
    }
    removeConfirmedNote(project, note.id, options);
    console.log('Scratch note removed.');
    return note;
}

export function scratchAction(identifier, options = {}, prompts = { confirm }) {
    try {
        const editing = options.edit !== undefined;
        const removing = options.remove !== undefined;
        const fields = {};
        if (options.note !== undefined) fields.text = options.note;
        if (options.next !== undefined) fields.next = options.next;
        if ([options.list, editing, removing].filter(Boolean).length > 1 ||
            ((options.list || removing) && Object.keys(fields).length) ||
            (options.showIds && !options.list) || (options.yes && !removing) ||
            (options.clearNext && (!editing || options.next !== undefined))) {
            throw new Error('Conflicting scratch options. See catnip scratch --help.');
        }
        const project = resolveProject(identifier, options.registryPath);
        if (removing) return removeNote(project, options, prompts).catch(fail);
        if (editing) {
            if (options.clearNext) fields.next = null;
            const updated = editNote(project, options.edit, fields, options);
            const result = resolveNote(updated, options.edit);
            const original = resolveNote(project, options.edit);
            console.log(result.text === original.text && result.next === original.next
                ? 'Scratch note unchanged.' : 'Scratch note updated.');
            return result;
        }
        if (options.list) {
            if (project.notes.length === 0) console.log('No scratch notes found.');
            else project.notes.forEach((note) => {
                const prefix = options.showIds ? `[${sanitizeText(note.id)}] ` : '';
                console.log(`${prefix}${sanitizeText(note.createdAt)} ${sanitizeText(note.text)}${note.next ? ` | next: ${sanitizeText(note.next)}` : ''}`);
            });
            return project.notes;
        }
        if (!options.note) throw new Error('Provide --note or use --list.');
        const updated = addNote(project, {
            text: String(options.note),
            next: options.next ? String(options.next) : null,
        }, { registryPath: options.registryPath });
        console.log('Scratch note saved.');
        return updated.notes.at(-1);
    } catch (error) {
        return fail(error);
    }
}
