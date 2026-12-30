const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function startEditor(note = null) {
    const noteDraft = note?.text ?? '';
    return {
        noteEditing: true, originalNote: note, noteDraft, nextDraft: note?.next ?? '',
        noteField: 'noteDraft', noteCursor: noteDraft.length, noteMessage: null, error: null,
    };
}

function replaceRange(field, value, start, end, input = '') {
    const text = value.slice(0, start) + input + value.slice(end);
    const offset = start + input.length;
    // A splice can join characters on either side into a single grapheme.
    const joined = segmenter.segment(text).containing(offset - 1);
    return { [field]: text, noteCursor: joined ? joined.index + joined.segment.length : 0 };
}

export function editField(state, operation, input = '') {
    const { noteField, noteCursor } = state;
    const value = state[noteField];
    const segments = segmenter.segment(value);
    const previous = segments.containing(noteCursor - 1)?.index ?? 0;
    const current = segments.containing(noteCursor);
    const following = current ? current.index + current.segment.length : value.length;
    switch (operation) {
        case 'tab': {
            const field = noteField === 'noteDraft' ? 'nextDraft' : 'noteDraft';
            return { noteField: field, noteCursor: state[field].length };
        }
        case 'home': return { noteCursor: 0 };
        case 'end': return { noteCursor: value.length };
        case 'left': return { noteCursor: previous };
        case 'right': return { noteCursor: following };
        case 'backspace': return replaceRange(noteField, value, previous, noteCursor);
        case 'delete': return replaceRange(noteField, value, noteCursor, following);
        case 'insert': return replaceRange(noteField, value, noteCursor, noteCursor, input);
    }
}

export function noteChanges(state) {
    const fields = {};
    if (state.noteDraft !== state.originalNote?.text) fields.text = state.noteDraft;
    if (state.nextDraft !== (state.originalNote?.next ?? '')) fields.next = state.nextDraft || null;
    return fields;
}

export const closedEditor = {
    noteEditing: false, noteDraft: '', nextDraft: '', originalNote: null,
    noteDialog: null, savedVersion: null, noteConflict: false, error: null,
};

export function dialogChoices(dialog) {
    switch (dialog) {
        case 'remove': return ['Keep note', 'Remove note'];
        case 'discard': return ['Continue editing', 'Discard changes'];
        case 'compare': return ['Back to conflict'];
        case 'changed': return ['Continue editing', 'Review saved version', 'Save draft as a new note', 'Discard draft and reload'];
        case 'missing': return ['Continue editing', 'Save draft as a new note', 'Discard draft and reload'];
        case 'project': return ['Return to draft', 'Discard draft and return to library'];
    }
}
