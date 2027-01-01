import React, { useEffect, useMemo, useState } from 'react';
import { Box, Text, useApp, useInput, useStdout } from 'ink';
import stringWidth from 'string-width';

import { createTheme } from './theme.js';
import { dialogChoices } from './note-editor.js';
import { createTuiController, restoreStatuses, taskRows } from './controller.js';
import { isNarrowTerminal } from './layout.js';
import { completionMascot, errorMascot, mascot, resultMascot } from './mascots.js';
import { sanitizeText } from '../output.js';

export const sanitizeTuiText = sanitizeText;
const safe = sanitizeTuiText;
const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function wrapLine(value, width) {
    const graphemes = Array.from(graphemeSegmenter.segment(value), ({ segment }) => segment);
    const lines = [];
    let start = 0;
    while (start < graphemes.length) {
        let end = start;
        let cells = 0;
        let lastBreak = -1;
        while (end < graphemes.length) {
            const grapheme = graphemes[end];
            const graphemeCells = stringWidth(grapheme);
            if (end > start && cells + graphemeCells > width) break;
            cells += graphemeCells;
            if (/^\s$/u.test(grapheme) || grapheme === '/' || grapheme === '\\') lastBreak = end + 1;
            end += 1;
            if (cells > width) break;
        }
        if (end < graphemes.length && lastBreak > start && lastBreak < end) end = lastBreak;
        lines.push(graphemes.slice(start, end).join(''));
        start = end;
    }
    return lines.join('\n');
}

export function wrapTuiText(value, width) {
    const text = safe(value);
    const targetWidth = Math.max(1, Number(width) || 1);
    return text.split('\n').map((line) => wrapLine(line, targetWidth)).join('\n');
}

export function TuiText({ children, width, ...props }) {
    return React.createElement(Text, props, wrapTuiText(children, width));
}

const headerText = ' CATNIP / PROJECT EXPLORER ';

export function Header({ theme, width }) {
    return React.createElement(TuiText, { width, color: theme.colors.heading, bold: true }, headerText);
}

function Footer({ children, theme, width }) {
    return React.createElement(TuiText, { width, color: theme.colors.metadata }, children);
}

export function LibraryFooter({ state, theme, width, narrow = false }) {
    if (!state.searchMode && state.projects?.length === 0) {
        return React.createElement(Footer, { width, theme }, 'R refresh  ? help  q quit');
    }
    if (!state.searchMode && state.visibleProjects?.length === 0) {
        return React.createElement(Footer, { width, theme }, '/ search  a archive filter  R refresh  ? help  q quit');
    }
    const guidance = state.searchMode
        ? 'Search: type to filter  Esc clear search / return to projects  Enter keep filter'
        : narrow
            ? '↑↓ select  Enter open  / search  a archive filter  R refresh  ? help  q quit'
            : '↑↓ select  Enter details  / search  a filter  R refresh  ? help  q quit';
    return React.createElement(Footer, { width, theme }, guidance);
}

export function LibraryScreen({ state, theme, width }) {
    const filterLabel = { all: 'All projects', hide: 'Archived hidden', only: 'Archived only' }[state.archiveFilter || 'all'];
    let empty = 'No adopted projects yet. Run `catnip adopt <path>` to add one.';
    if (state.projects.length) {
        empty = state.query ? 'No projects match this search. Clear the query or try a project name or tag.'
            : state.archiveFilter === 'only' ? 'No archived projects.' : 'All projects are archived.';
        if (state.archiveFilter !== 'all') {
            empty += state.searchMode ? ' Press Enter, then a to change the archive filter.' : ' Press a to change the archive filter.';
        }
    }
    const rows = state.visibleProjects.length === 0
        ? [React.createElement(TuiText, { key: 'empty', width, color: theme.colors.warning }, `${mascot('confused')} ${empty}`)]
        : state.visibleProjects.map((project, index) => React.createElement(TuiText, {
            key: project.id,
            width,
            color: index === state.selectedIndex ? theme.colors.success : undefined,
            bold: index === state.selectedIndex,
        }, `${index === state.selectedIndex ? '›' : ' '} ${safe(project.name)} [${safe(project.lifecycle || 'unknown')}]${project.favorite ? ' ★' : ''}`));
    return React.createElement(Box, { flexDirection: 'column', width },
        React.createElement(TuiText, { width, color: theme.colors.metadata }, `${state.searchMode ? 'Search' : 'Projects'}${state.query ? ` / ${safe(state.query)}` : ''}`),
        state.projects.length > 0 && React.createElement(TuiText, { width, color: theme.colors.metadata },
            `${filterLabel}  ${state.visibleProjects.length}/${state.projects.length}`),
        state.libraryMessage && React.createElement(TuiText, { width, color: theme.colors.success }, safe(state.libraryMessage)),
        ...rows,
    );
}

function filterLabel(tasks, width, theme) {
    const rules = tasks?.pathFilters;
    const assignee = tasks?.assignee;
    const search = tasks?.search;
    const inScope = assignee?.total ?? search?.total;
    const labels = [];
    if (tasks?.hiddenCount || tasks?.completedCount) {
        const counts = [`${tasks.count} visible`];
        if (tasks.hiddenCount) counts.push(`${tasks.hiddenCount} hidden`);
        if (tasks.completedCount) counts.push(`${tasks.completedCount} completed`);
        labels.push(`${counts.join(' · ')} in project`);
    }
    if (rules) {
        const paths = ['include', 'exclude'].flatMap((kind) => rules[kind].map((path) => `${kind} ${path}`));
        const count = inScope !== undefined ? `${inScope} of ${rules.total} in scope` : `${tasks.count} of ${rules.total} visible`;
        labels.push(`${rules.saved ? 'Saved · ' : ''}${count} · ${paths.join(' · ')}`);
    }
    if (tasks?.allTasks) labels.push(`All tasks: ${inScope ?? tasks.count} · ignoring saved paths`);
    if (assignee) labels.push(`Assigned to @${assignee.handle} · ${search?.total ?? tasks.count} of ${assignee.total}`);
    if (search) labels.push(`Search ${JSON.stringify(search.query)} · ${tasks.count} of ${search.total} matched`);
    if (!labels.length) return null;
    return React.createElement(TuiText, { width, color: theme.colors.metadata }, labels.join('\n'));
}

function taskLabel(task) {
    const handle = task.ref && task.assignee ? ` (@${safe(task.assignee)})` : '';
    return `${safe(task.tag ?? task.marker)} ${safe(task.file)}:${task.line}${handle} ${safe(task.text)}`;
}

function VisitSummary({ detail, theme, width, rescue = false }) {
    if (!detail?.visit) return null;
    const { text, warning } = detail.visit;
    const notice = rescue && detail.visitWarning;
    return React.createElement(Box, { flexDirection: 'column', width },
        text && React.createElement(TuiText, { width, color: theme.colors.metadata }, text),
        (notice || warning) && React.createElement(TuiText, { width, color: theme.colors.warning }, notice || warning),
    );
}

export function ProjectOverview({ state, theme, width, loading = state.overviewLoading }) {
    if (loading) return React.createElement(TuiText, { width, color: theme.colors.metadata }, 'Loading project overview…');
    if (state.error) return React.createElement(TuiText, { width, color: theme.colors.error }, `${errorMascot()} ${safe(state.error)}. Press R to retry.`);
    const detail = state.detail;
    if (!detail) return React.createElement(TuiText, { width, color: theme.colors.metadata }, `${mascot('curious')} Select a project to see its overview.`);

    const { project, report, intelligence, tasks } = detail;
    const data = report.data;
    const taskLines = tasks.todos.length
        ? tasks.todos.slice(0, 3).map((task, index) => React.createElement(TuiText, { key: `${task.file}:${task.line}:${index}`, width }, `  ${taskLabel(task)}`))
        : [React.createElement(TuiText, { key: 'empty-tasks', width, color: theme.colors.metadata },
            data.tasks.hiddenCount ? 'No visible tasks. Open Tasks to review hidden rules.'
                : data.tasks.completedCount ? 'No visible tasks. Open Tasks and press l to review completions.'
                : data.tasks.search?.total || data.tasks.assignee?.total || data.tasks.pathFilters?.total ? 'No tasks match. Change filters in Tasks.' : '  No unfinished tasks found.')];
    return React.createElement(Box, { flexDirection: 'column', width },
        React.createElement(TuiText, { width, color: theme.colors.success, bold: true }, `${safe(project.name)}  [${safe(project.lifecycle || 'unknown')}]`),
        report.partial ? React.createElement(TuiText, { width, color: theme.colors.warning }, 'Partial overview: some project information could not be collected.') : null,
        React.createElement(TuiText, { width }, `Activity: ${safe(data.activity.label)} [${safe(data.activity.source)}]`),
        React.createElement(VisitSummary, { detail, theme, width }),
        React.createElement(TuiText, { width }, `Path: ${safe(project.path)}`),
        React.createElement(TuiText, { width }, `Git: ${safe(data.git.branch || 'no branch')} | ${data.git.status ? 'uncommitted changes' : 'clean'}`),
        React.createElement(TuiText, { width }, `Stack: ${intelligence.stack.languages.concat(intelligence.stack.frameworks).map(safe).join(', ') || 'unknown'}`),
        React.createElement(TuiText, { width }, `README ${intelligence.readme.present ? 'present' : 'missing'} | Tests ${intelligence.tests.present ? 'present' : 'not detected'} | Docs ${intelligence.docs.present ? 'present' : 'not detected'}`),
        filterLabel(data.tasks, width, theme) || React.createElement(TuiText, { width, color: theme.colors.metadata }, `Unfinished tasks: ${tasks.todos.length}`),
        ...taskLines,
        React.createElement(TuiText, { width, color: theme.colors.metadata }, `Next: ${safe(data.nextStep)}`),
        data.latestNote
            ? React.createElement(TuiText, { width }, `Latest scratch: ${safe(data.latestNote.text)}${data.latestNote.next ? ` | next: ${safe(data.latestNote.next)}` : ''}`)
            : React.createElement(TuiText, { width, color: theme.colors.metadata }, 'No scratch note yet. Press s to add project context.'),
        ...(report.partial ? report.warnings.map((warning, index) => React.createElement(TuiText, { key: `overview-warning-${index}`, width, color: theme.colors.warning }, `Warning: ${safe(warning)}`)) : []),
    );
}

export function WideDashboard({ state, theme, width }) {
    const projectPaneWidth = Math.max(25, Math.floor(width * 0.34));
    const overviewWidth = Math.max(1, width - projectPaneWidth);
    const latestNote = state.detail
        ? state.detail.report.data.latestNote
        : state.visibleProjects[state.selectedIndex]?.notes.at(-1);
    return React.createElement(Box, { flexDirection: 'column', width },
        React.createElement(Box, { flexDirection: 'row', width },
            React.createElement(Box, { flexDirection: 'column', width: projectPaneWidth, paddingRight: 1 },
                React.createElement(LibraryScreen, { state, theme, width: projectPaneWidth - 1 }),
                    React.createElement(TuiText, { width: projectPaneWidth - 1, color: theme.colors.metadata },
                        state.searchMode ? 'Type to filter  Esc clears search' : '/ search  ↑↓ select'),
            ),
            React.createElement(Box, { flexDirection: 'column', width: overviewWidth },
                React.createElement(ProjectOverview, { state, theme, width: overviewWidth }),
            ),
        ),
        React.createElement(TuiText, { width, color: theme.colors.warning },
            latestNote
                ? `LAST SCRATCH: ${safe(latestNote.text)}${latestNote.next ? ` | NEXT: ${safe(latestNote.next)}` : ''}`
                : 'LAST SCRATCH: none yet | Open the project and press s to add a note.'),
        React.createElement(LibraryFooter, { state, theme, width }),
    );
}

export function DetailScreen({ state, theme, width }) {
    if (state.error) return React.createElement(TuiText, { width, color: theme.colors.error }, `${errorMascot()} ${safe(state.error)}  (m manage, Esc back, R retry)`);
    if (!state.detail && state.overviewLoading) return React.createElement(TuiText, { width, color: theme.colors.metadata }, 'Loading project overview…  m manage');
    if (!state.detail) return React.createElement(TuiText, { width }, `${mascot('curious')} No project selected. Return to the library and choose a project.`);
    return React.createElement(Box, { flexDirection: 'column' },
        React.createElement(TuiText, { width, color: theme.colors.metadata }, 'Project overview'),
        React.createElement(ProjectOverview, { state, theme, width, loading: false }),
        state.actionResult ? React.createElement(TuiText, { width, color: theme.colors.success }, safe(state.actionResult)) : null,
        React.createElement(Footer, { width, theme }, 'h tasks  r rescue  o editor  s notes  m manage  R refresh  ? help  Esc library  q quit'),
    );
}

export function ManageScreen({ state, theme, width }) {
    const project = state.expectedProject || state.projects.find((item) => item.id === state.manageId);
    if (!project) return React.createElement(TuiText, { width }, 'Library entry unavailable. Esc back');
    const archived = project.lifecycle === 'archived';
    if (state.manageStep === 'restore' || state.manageStep === 'confirm' || state.manageStep === 'remove') {
        const choosing = state.manageStep === 'restore';
        const removing = state.manageStep === 'remove';
        const action = archived ? 'Restore project' : 'Archive project';
        const choices = removing ? ['Keep project', 'Remove from library']
            : choosing ? [...restoreStatuses, 'Back'] : ['Cancel', action];
        const count = project.notes.length;
        return React.createElement(Box, { flexDirection: 'column' },
            React.createElement(TuiText, { width, color: theme.colors.heading, bold: true },
                removing ? 'Remove from library?' : choosing ? 'Choose a restore status' : `${action}?`),
            React.createElement(TuiText, { width, bold: true }, safe(project.name)),
            React.createElement(TuiText, { width }, safe(project.path)),
            removing ? React.createElement(TuiText, { width, color: theme.colors.warning },
                `Permanently removes ${count} ${count === 1 ? 'note' : 'notes'} and saved metadata. Project files stay on disk.`)
                : React.createElement(TuiText, { width }, choosing ? 'Currently archived' :
                `${safe(project.lifecycle)} → ${state.targetStatus}\nNotes: ${project.notes.length}\nOnly the status changes. Notes, settings and files stay intact.`),
            ...choices.map((label, index) => React.createElement(TuiText, {
                key: label, width, bold: state.manageIndex === index,
            }, `${state.manageIndex === index ? '❯' : ' '} ${label}`)),
            React.createElement(Footer, { width, theme }, '↑↓ select  Enter choose  Esc back  q quit'),
        );
    }
    const actions = [
        archived ? 'Restore project' : 'Archive project',
        'Remove from library',
        'Back',
    ];
    const hints = [
        archived ? 'Restore lets you choose a new status.' : 'Archiving keeps your notes and project settings.',
        'Removal forgets notes and metadata. Project files stay on disk.',
        'Return to project details.',
    ];
    return React.createElement(Box, { flexDirection: 'column' },
        React.createElement(TuiText, { width, color: theme.colors.heading, bold: true }, `${mascot('curious')} Manage project`),
        React.createElement(TuiText, { width, bold: true }, safe(project.name)),
        React.createElement(TuiText, { width }, safe(project.path)),
        React.createElement(TuiText, { width }, `Status    ${safe(project.lifecycle)}\nNotes     ${project.notes.length}\nTags      ${project.tags.length ? project.tags.map(safe).join(', ') : 'None'}\nPriority  ${safe(project.priority)}`),
        state.manageMessage && React.createElement(TuiText, { width, color: theme.colors.metadata }, safe(state.manageMessage)),
        ...actions.map((label, index) => React.createElement(TuiText, {
            key: label, width, bold: state.manageIndex === index,
        }, `${state.manageIndex === index ? '❯' : ' '} ${label}`)),
        React.createElement(TuiText, { width }, `\n${hints[state.manageIndex]}`),
        React.createElement(Footer, { width, theme }, '↑↓ select  Enter choose  Esc back  q quit'),
    );
}

function hasOverride(tasks) {
    return tasks?.allTasks || (tasks?.pathFilters && !tasks.pathFilters.saved);
}

export function TasksScreen({ state, theme, width, height = 24 }) {
    const tasks = taskRows(state);
    const summary = state.detail?.report?.data.tasks;
    const error = state.filterError || state.error;
    if (state.taskBusy) return React.createElement(TuiText, { width }, 'Updating task…');
    if (state.taskConfirm) {
        const { task, action } = state.taskConfirm;
        const question = {
            hide: 'Hide this unfinished task?', restore: 'Remove this hide rule?',
            complete: 'Complete this task locally?', reopen: 'Reopen this task?',
        }[action];
        return React.createElement(Box, { flexDirection: 'column' },
            React.createElement(TuiText, { width, bold: true }, question),
            React.createElement(TuiText, { width }, taskLabel(task)),
            task.status && React.createElement(TuiText, { width }, `${task.status} · ${task.id.slice(0, 12)}`),
            task.completedAt && React.createElement(TuiText, { width }, `Completed ${task.completedAt}`),
            React.createElement(TuiText, { width }, task.status ? 'Other filters still apply.' : 'The project file stays unchanged.'),
            React.createElement(Footer, { width, theme }, 'Enter confirm  Esc cancel'),
        );
    }
    if (state.filterBusy) return React.createElement(TuiText, { width }, 'Filtering tasks… Esc cancel');
    const field = state.filterDraft?.[0]?.kind;
    if (field === 'search' || field === 'assignee') {
        return React.createElement(Box, { flexDirection: 'column' },
            React.createElement(TuiText, { width, bold: true }, field === 'assignee' ? 'Local assignee · name or @name' : 'Search task descriptions'),
            React.createElement(TuiText, { width }, `> ${state.filterDraft[0].value}▏`),
            error && React.createElement(TuiText, { width, color: theme.colors.error }, error),
            React.createElement(Footer, { width, theme }, 'Enter apply  Empty clears  Esc cancel'),
        );
    }
    if (state.filterDraft) {
        return React.createElement(Box, { flexDirection: 'column' },
            React.createElement(TuiText, { width, bold: true }, 'Task filters · this session'),
            React.createElement(TuiText, { width }, 'One path per row, e.g. src/**. Blank rows are ignored.'),
            ...state.filterDraft.map(({ kind, value }, index) => {
                const active = index === state.filterIndex;
                return React.createElement(TuiText, { key: index, width, bold: active },
                    `${active ? '>' : ' '} ${kind}  ${value}${active ? '▏' : ''}`);
            }),
            error && React.createElement(TuiText, { width, color: theme.colors.error }, error),
            React.createElement(Footer, { width, theme }, '↑↓ move/add  Tab include/exclude  Backspace erase  Enter apply  Esc cancel'),
        );
    }
    const reviewing = state.showHidden || state.showCompleted;
    const empty = state.showHidden ? 'No hidden rules. Press v to return.'
        : state.showCompleted ? 'No completed tasks. Press l to return.'
        : summary?.search?.total ? 'No tasks matched the search. Press x to clear it.'
        : summary?.assignee?.total ? 'No tasks matched the assignee. Press u to clear it.'
        : summary?.pathFilters?.total ? 'No tasks match. Press a to search all paths.'
        : summary?.hiddenCount ? 'No visible tasks. Press v to review hidden rules.'
        : summary?.completedCount ? 'No visible tasks. Press l to review completions.'
        : `${resultMascot(0, 'task-list')} No unfinished tasks were found. Press R to scan again.`;
    const selected = state.taskIndex ?? 0;
    const controls = state.showHidden ? '↑↓ select  r restore  v visible'
        : state.showCompleted ? '↑↓ select  r reopen  l visible'
        : '↑↓ select  m complete  l completed  d hide  v hidden  / search  @ assignee  f filter';
    const title = state.showHidden ? 'Hidden rules' : state.showCompleted ? 'Completed tasks' : 'Tasks';
    const heading = `${title}${tasks.length ? ` · ${selected + 1}/${tasks.length}` : ''}`;
    const action = state.taskMessage?.action;
    const message = action === 'complete' ? `${completionMascot()} Task completed. Press l to review.`
        : action === 'reopen' ? 'Task reopened. Other filters still apply.'
        : action === 'hide' ? 'Task hidden. Press v to restore.'
        : action === 'restore' ? 'Hide rule removed.' : state.taskMessage;
    const context = [
        !reviewing && filterLabel(summary, width, theme),
        ...(state.detail?.tasks?.warnings ?? []).map((warning, index) =>
            React.createElement(TuiText, { key: `task-warning-${index}`, width, color: theme.colors.warning }, `Warning: ${safe(warning)}`)),
        error && React.createElement(TuiText, { width, color: theme.colors.error }, error),
        message && React.createElement(TuiText, { width, color: action ? theme.colors.success : theme.colors.warning }, message),
    ].filter(Boolean);
    let footer = [
        state.detail && controls, !reviewing && summary?.search && 'x clear search',
        !reviewing && summary?.assignee && 'u clear assignee', !reviewing && summary?.pathFilters && 'a all paths',
        !reviewing && hasOverride(summary) && 'c clear override', 'R refresh  Esc back  q quit',
    ].filter(Boolean).join('  ');
    const lines = (text) => wrapTuiText(text, width).split('\n');
    // The app adds a header and one padding row at each edge.
    const space = height - 2 - lines(headerText).length - lines(heading).length;
    const contextHeight = context.reduce((sum, row) => sum + lines(row.props.children).length, 0);
    if (space - lines(footer).length - contextHeight < 3) {
        footer = reviewing ? controls : '↑↓ select  m complete  l completed  d hide  v hidden  ? help';
    }
    let remaining = space - lines(footer).length;
    if (contextHeight > remaining - 2 && context.length) {
        const compact = error || message || (state.detail?.tasks.warnings?.length
            ? 'Warnings in overview' : 'Filters in overview');
        context.length = 0;
        if (remaining > 2) context.push(React.createElement(TuiText, { width, color: theme.colors.warning }, lines(compact)[0]));
        remaining -= context.length;
    } else remaining -= contextHeight;

    const page = [];
    function addRow(index) {
        const task = tasks[index];
        const active = index === selected;
        const status = task.status ? `[${task.status} ${task.id.slice(0, 12)}] ` : '';
        const label = `${active ? '>' : ' '} ${status}${taskLabel(task)}`;
        const wrapped = lines(label);
        if (!active && wrapped.length > remaining) return false;
        const text = wrapped.length <= remaining ? label
            : remaining > 1 ? [...wrapped.slice(0, remaining - 1), '…'].join('\n') : wrapped[0];
        const row = React.createElement(TuiText, { key: `${task.file}:${task.line}:${index}`, width, bold: active }, text);
        if (index < selected) page.unshift(row);
        else page.push(row);
        remaining -= wrapped.length;
        return true;
    }
    for (let i = selected; i < tasks.length; i++) {
        if (!addRow(i)) break;
    }
    for (let i = selected - 1; i >= 0 && remaining > 0; i--) {
        if (!addRow(i)) break;
    }
    return React.createElement(Box, { flexDirection: 'column' },
        React.createElement(TuiText, { width, color: theme.colors.success, bold: true }, heading),
        ...context,
        ...(tasks.length ? page
            : [React.createElement(TuiText, { key: 'empty', width, color: theme.colors.metadata },
                state.overviewLoading ? 'Loading tasks…' : state.detail ? empty : 'Press R to retry.')]),
        React.createElement(Footer, { width, theme }, footer),
    );
}

function noteHeight(width, height) {
    return height - 2 - wrapTuiText(headerText, width).split('\n').length;
}

const notesGuidance = '↑↓ select  n new  e edit  d remove  R refresh  Esc back  q quit';

function noteRow(notes, index, selected) {
    const note = notes[index];
    const title = `${safe(note.createdAt)}${note.updatedAt ? ' · Edited' : ''}${index === notes.length - 1 ? ' · Latest' : ''}`;
    return `${selected ? '❯' : ' '} ${title}\n  ${safe(note.text)}${note.next ? '\n  Next: ' + safe(note.next) : ''}`;
}

function noteListSpace(state, width, height) {
    const project = state.detail.project;
    const size = (text) => wrapTuiText(text, width).split('\n').length;
    return noteHeight(width, height) - size(notesGuidance) -
        size(`Scratch notes ${state.noteIndex + 1}/${project.notes.length} · ${safe(project.name)}`) -
        (state.noteMessage ? size(state.noteMessage) : 0) - (state.error ? size(`${errorMascot()} ${state.error}`) : 0);
}

function notePreview(state, width, height) {
    const project = state.detail?.project;
    if (!project || (state.noteEditing && !state.noteDialog)) return null;
    const dialog = state.noteDialog;
    const note = project.notes[state.noteIndex];
    if (!dialog && !note) return null;
    const size = (text) => wrapTuiText(text, width).split('\n').length;
    if (!dialog && size(noteRow(project.notes, state.noteIndex, true)) <= noteListSpace(state, width, height)) return null;
    const content = (text, next) => safe(text) + (next ? '\nNext: ' + safe(next) : '');
    const body = [safe(project.name)];
    if (!dialog && state.error) body.unshift(safe(state.error));
    if (!dialog && state.noteMessage) body.unshift(safe(state.noteMessage));
    if (dialog) body.push(safe(project.path));
    if (dialog === 'remove') {
        body.push(safe(note.createdAt), content(note.text, note.next));
    } else if (!dialog) {
        body.push(noteRow(project.notes, state.noteIndex, true));
    } else if (dialog === 'compare') {
        body.push('Saved version', content(state.savedVersion.text, state.savedVersion.next),
            'Your draft', content(state.noteDraft, state.nextDraft));
    }
    const lines = wrapTuiText(body.join('\n'), width).split('\n');
    const choices = dialog ? dialogChoices(dialog).map((label, i) => (i === state.dialogIndex ? '❯ ' : '  ') + label) : [];
    const title = dialog ? {
        remove: project.notes.length === 1 ? 'Remove your last scratch note?' : 'Remove scratch note?',
        discard: 'Discard unsaved changes?', changed: 'This note changed elsewhere.',
        missing: 'This note was removed elsewhere.', project: 'Project no longer available.',
        compare: 'Compare scratch note',
    }[dialog] : `Note ${state.noteIndex + 1}/${project.notes.length}`;
    const controls = dialog === 'compare' ? 'Enter or Esc back'
        : dialog ? '↑↓ select  Enter choose  Esc back' : '↑↓ select  e edit  d remove  Esc back';
    let warning = '';
    if (dialog === 'remove') {
        const hint = project.notes.length === 1 ? 'The project will remain in your library.'
            : state.noteIndex === project.notes.length - 1 ? 'The previous note will become the latest.' : 'Other notes stay intact.';
        warning = `Permanently removes this note and its next action. ${hint}`;
    } else if (dialog && dialog !== 'compare') {
        warning = 'Your draft is still available.';
    }
    const fixed = size(title) + choices.reduce((sum, label) => sum + size(label), 0) + size(controls);
    const remaining = noteHeight(width, height) - fixed;
    if (warning && remaining - size(warning) < Math.min(7, lines.length + 1)) {
        warning = dialog === 'remove' ? 'Permanent removal.' : '';
    }
    const space = Math.max(1, remaining - (warning ? size(warning) : 0) - 1);
    const pages = Math.ceil(lines.length / space);
    const page = Math.min(state.notePage ?? 0, pages - 1);
    return { page, pages, title, warning, choices, controls, text: lines.slice(page * space, (page + 1) * space).join('\n') };
}

export function NotesScreen({ state, theme, width, height = 24 }) {
    const project = state.detail?.project;
    const notes = project?.notes ?? [];
    const line = (key, text, color, bold = false) => React.createElement(TuiText, { key, width, color, bold }, text);
    const heading = (title) => line('heading', project ? `${title} · ${safe(project.name)}` : title, theme.colors.heading, true);
    const footer = (text) => React.createElement(Footer, { width, theme }, text);
    const error = state.error && line('error', `${errorMascot()} ${safe(state.error)}${state.noteEditing ? ' Your draft is still available.' : ''}`, theme.colors.error);
    const preview = notePreview(state, width, height);
    if (preview) {
        return React.createElement(Box, { flexDirection: 'column' },
            line('title', preview.title, theme.colors.heading, true),
            line('body', preview.text),
            preview.warning && line('warning', preview.warning, theme.colors.warning),
            ...preview.choices.map((label, i) => line(i, label, undefined, i === state.dialogIndex)),
            footer(preview.pages > 1 ? `PgUp/PgDn ${preview.page + 1}/${preview.pages}\n${preview.controls}` : preview.controls),
        );
    }
    // Long drafts use the available rows for the active field.
    if (state.noteEditing) {
        const help = width < 40 ? 'Tab field  Enter save\nEsc cancel' : 'Tab switch field  Enter save  Esc cancel';
        const fieldName = state.noteField === 'noteDraft' ? 'Note' : 'Next action';
        const size = (text) => wrapTuiText(text, width).split('\n').length;
        const errorText = state.error ? safe(state.error) : '';
        const available = noteHeight(width, height) - size(help);
        const total = size(`Edit scratch note · ${safe(project.name)}`) +
            (state.originalNote ? size(`Created ${safe(state.originalNote.createdAt)}`) : 0) +
            size('Note') + size('Next action (optional)') + size('❯ ' + state.noteDraft + '▏') +
            size('❯ ' + state.nextDraft + '▏') + (error ? size(error.props.children) : 0);
        if (total > available) {
            const value = state[state.noteField];
            const before = safe(value.slice(0, state.noteCursor));
            const after = safe(value.slice(state.noteCursor));
            const lines = wrapTuiText(before + '▏' + after, width).split('\n');
            // Skip any literal cursor glyphs in the draft, including on prior lines.
            let markers = before.split('▏').length;
            const cursor = lines.findIndex((row) => {
                markers -= row.split('▏').length - 1;
                return markers <= 0;
            });
            const errors = errorText ? wrapTuiText(errorText, width).split('\n').slice(0, Math.max(1, available - 3)) : [];
            const count = Math.max(1, available - 1 - errors.length);
            const start = Math.max(0, Math.min(cursor - Math.floor(count / 2), lines.length - count));
            return React.createElement(Box, { flexDirection: 'column' },
                line('label', fieldName, theme.colors.heading, true),
                line('field', lines.slice(start, start + count).join('\n'), theme.colors.success),
                errors.length > 0 && line('error', errors.join('\n'), theme.colors.error),
                footer(help),
            );
        }
        const field = (key, label) => {
            const active = state.noteField === key;
            const value = state[key];
            const content = active ? value.slice(0, state.noteCursor) + '▏' + value.slice(state.noteCursor) : value;
            return line(key, `${label}\n${active ? '❯' : ' '} ${safe(content)}`, active ? theme.colors.success : undefined);
        };
        return React.createElement(Box, { flexDirection: 'column' },
            heading(state.originalNote ? 'Edit scratch note' : 'New scratch note'),
            state.originalNote && line('created', `Created ${safe(state.originalNote.createdAt)}`, theme.colors.metadata),
            field('noteDraft', 'Note'), field('nextDraft', 'Next action (optional)'), error,
            footer(help),
        );
    }
    const index = state.noteIndex ?? 0;
    const rows = [];
    const guidance = !project ? 'R refresh  Esc back  q quit' : notes.length
        ? notesGuidance
        : 'n new note  R refresh  Esc back  q quit';
    if (notes.length) {
        let available = noteListSpace(state, width, height);
        const addRow = (i) => {
            const text = noteRow(notes, i, i === index);
            const size = wrapTuiText(text, width).split('\n').length;
            if (i !== index && size > available) return false;
            available -= size;
            const row = line(i, text, i === index ? theme.colors.success : undefined, i === index);
            if (i < index) rows.unshift(row);
            else rows.push(row);
            return true;
        };
        addRow(index);
        let before = index - 1;
        let after = index + 1;
        while (available > 0 && (before >= 0 || after < notes.length)) {
            if (before >= 0 && !addRow(before--)) before = -1;
            if (after < notes.length && !addRow(after++)) after = notes.length;
        }
    } else if (!state.error) {
        rows.push(line('empty', state.overviewLoading ? 'Loading notes…' : 'No scratch notes yet. Press n to write the first one.', theme.colors.metadata));
    }
    return React.createElement(Box, { flexDirection: 'column' },
        heading(`Scratch notes${notes.length ? ' ' + (index + 1) + '/' + notes.length : ''}`),
        state.noteMessage && line('message', state.noteMessage, theme.colors.success),
        ...rows, error,
        footer(guidance),
    );
}

function SettingsScreen({ state, theme, width }) {
    return React.createElement(Box, { flexDirection: 'column' },
        React.createElement(TuiText, { width, color: theme.colors.success, bold: true }, 'Settings'),
        state.error ? React.createElement(TuiText, { width, color: theme.colors.error }, `${errorMascot()} ${safe(state.error)}`) : null,
        React.createElement(TuiText, { width }, state.settings ? `Scan depth: ${state.settings.scanDepth}  Color: ${safe(state.settings.color)}  Animation: ${safe(state.settings.animation)}` : `${errorMascot()} Settings could not be loaded. Use \`catnip config\` to inspect or edit them.`),
        React.createElement(Footer, { width, theme }, 'Use `catnip config` to edit settings  Esc back  q quit'),
    );
}

function HelpScreen({ theme, width }) {
    return React.createElement(Box, { flexDirection: 'column' },
        React.createElement(TuiText, { width, color: theme.colors.success, bold: true }, 'Keyboard help'),
        React.createElement(TuiText, { width }, 'Library: ↑↓ select  Enter open  / search  R refresh  c settings'),
        React.createElement(TuiText, { width }, 'a cycles all projects → archived hidden → archived only'),
        React.createElement(TuiText, { width }, 'Project: h tasks  r rescue  o editor  s notes  m manage  R refresh'),
        React.createElement(TuiText, { width }, 'History: r records an eligible Rescue visit. R refreshes without recording.'),
        React.createElement(TuiText, { width }, 'Tasks: / search  x clear search  @ assignee  u clear assignee  f filter paths  a all paths  c restore paths  R refresh'),
        React.createElement(TuiText, { width }, 'Visibility: ↑↓ select  d hide  v hidden rules  r restore  Enter confirm  Esc cancel'),
        React.createElement(TuiText, { width }, 'Completion: m complete  l completed tasks  r reopen  Enter confirm  Esc cancel'),
        React.createElement(TuiText, { width }, 'Notes: ↑↓ select  n new  e edit  d remove  R refresh'),
        React.createElement(TuiText, { width }, 'Editor: Tab switch field  Enter save  Esc cancel'),
        React.createElement(Footer, { width, theme }, 'Esc back  ? help  q quit'),
    );
}

export function RescueScreen({ state, theme, width }) {
    if (state.rescueLoading) return React.createElement(Box, { flexDirection: 'column' },
        React.createElement(TuiText, { width, color: theme.colors.metadata }, 'Preparing rescue report…'),
        React.createElement(Footer, { width, theme }, 'Esc return to project overview  q quit'),
    );
    if (state.rescueError) return React.createElement(Box, { flexDirection: 'column' },
        React.createElement(TuiText, { width, color: theme.colors.error }, `${errorMascot()} Rescue failed: ${safe(state.rescueError)}`),
        React.createElement(TuiText, { width }, 'Return to the project overview to retry or use `catnip rescue` for the CLI report.'),
        React.createElement(Footer, { width, theme }, 'Esc project overview  q quit'),
    );
    const report = state.rescueReport;
    if (!report?.data) return React.createElement(TuiText, { width, color: theme.colors.error }, 'No rescue report is available. Press Esc to return to the project overview.');
    const data = report.data;
    const stack = data.intelligence.stack.languages.concat(data.intelligence.stack.frameworks).map(safe).join(', ') || 'unknown';
    const taskLines = data.tasks.items.length
        ? data.tasks.items.slice(0, 5).map((task, index) => React.createElement(TuiText, { key: `${task.file}:${task.line}:${index}`, width }, taskLabel(task)))
        : [React.createElement(TuiText, { key: 'empty', width, color: theme.colors.metadata },
            data.tasks.hiddenCount ? 'No visible tasks. Press h then v to review hidden rules.'
                : data.tasks.completedCount ? 'No visible tasks. Press h then l to review completions.'
                : data.tasks.search?.total || data.tasks.assignee?.total || data.tasks.pathFilters?.total ? 'No tasks match. Press h to change filters.' : 'No unfinished task markers were found.')];
    return React.createElement(Box, { flexDirection: 'column' },
        React.createElement(TuiText, { width, color: theme.colors.success, bold: true }, `${safe(data.name)} — Rescue report${report.partial ? ' (partial)' : ''}`),
        report.partial ? React.createElement(TuiText, { width, color: theme.colors.warning }, 'Some information could not be collected; use the warnings below to guide follow-up.') : null,
        React.createElement(TuiText, { width }, `Activity: ${safe(data.activity.label)} [${safe(data.activity.source)}]`),
        React.createElement(VisitSummary, { detail: state.detail, theme, width, rescue: true }),
        React.createElement(TuiText, { width }, `Git: ${safe(data.git.branch || 'no branch')} | ${data.git.status ? 'uncommitted changes' : 'clean'}`),
        React.createElement(TuiText, { width }, `Stack: ${stack} | README ${data.intelligence.readme.present ? 'present' : 'missing'} | Tests ${data.intelligence.tests.present ? 'present' : 'not detected'} | Docs ${data.intelligence.docs.present ? 'present' : 'not detected'}`),
        filterLabel(data.tasks, width, theme) || React.createElement(TuiText, { width, color: theme.colors.metadata }, `Unfinished tasks: ${data.tasks.count}`),
        ...taskLines,
        data.latestNote ? React.createElement(TuiText, { width }, `Latest note: ${safe(data.latestNote.text)}${data.latestNote.next ? ` | next: ${safe(data.latestNote.next)}` : ''}`) : null,
        React.createElement(TuiText, { width, color: theme.colors.warning, bold: true }, `NEXT STEP: ${safe(data.nextStep)}`),
        ...(report.warnings || []).map((warning, index) => React.createElement(TuiText, { key: `warning-${index}`, width, color: theme.colors.warning }, `Warning: ${safe(warning)}`)),
        React.createElement(Footer, { width, theme }, 'Esc project overview  h tasks  s notes  o editor  q quit'),
    );
}

export function handleTuiInput(input, key, state, controller, exit, narrow = false, width = 80, height = 24) {
    if (state.searchMode) {
        if (key.escape) return controller.clearSearch();
        if (key.return) return controller.setSearchMode(false);
        if (key.backspace || key.delete) return controller.setQuery(state.query.slice(0, -1));
        if (input && input.length === 1 && !key.ctrl && !key.meta) return controller.setQuery(state.query + input);
        return undefined;
    }
    function quit() {
        if (state.rescueLoading) controller.cancel();
        return exit();
    }
    if (key.ctrl && input === 'c') return quit();
    if (state.screen === 'tasks') {
        if (state.taskBusy) return undefined;
        if (state.taskConfirm) {
            if (key.escape) return controller.cancelVisibilityChange();
            if (key.return) return controller.confirmVisibilityChange();
            return undefined;
        }
        if (state.filterDraft || state.filterBusy) {
            if (key.escape) return controller.cancelFilters();
            if (state.filterBusy) return undefined;
            if (key.return) return controller.applyFilters();
            if (key.tab) return controller.editFilter('tab');
            if (key.upArrow) return controller.editFilter('up');
            if (key.downArrow) return controller.editFilter('down');
            if (key.backspace || key.delete) return controller.editFilter('backspace');
            if (input && !key.ctrl && !key.meta) return controller.editFilter('insert', input);
            return undefined;
        }
        if (key.upArrow || key.downArrow) return controller.moveTask(key.upArrow ? -1 : 1);
        if (input === 'v' || (state.showHidden && key.escape)) return controller.toggleHidden();
        if (input === 'l' || (state.showCompleted && key.escape)) return controller.toggleCompleted();
        if (state.showHidden || state.showCompleted) {
            if (input === 'r') return controller.requestVisibilityChange();
            if (!['R', 'q', '?'].includes(input)) return undefined;
        }
        if (input === 'd') return controller.requestVisibilityChange();
        if (input === 'm') return controller.requestVisibilityChange('complete');
        if (input === 'f') return controller.beginFilters();
        if (input === '/') return controller.beginFilters('search');
        if (input === '@') return controller.beginFilters('assignee');
        const tasks = state.detail?.report?.data.tasks;
        if (input === 'x' && tasks?.search) return controller.applyFilters('search');
        if (input === 'u' && tasks?.assignee) return controller.applyFilters('assignee');
        if (input === 'a' && tasks?.pathFilters) return controller.applyFilters('all');
        if (input === 'c' && hasOverride(tasks)) return controller.applyFilters('defaults');
    }
    if (state.noteBusy) return undefined;
    if (state.screen === 'notes' && (key.pageUp || key.pageDown)) {
        const preview = notePreview(state, width, height);
        if (preview) controller.setNotePage(Math.max(0, Math.min(preview.pages - 1, preview.page + (key.pageUp ? -1 : 1))));
        return undefined;
    }
    if (state.noteDialog) {
        if (key.escape) return controller.dismissNoteDialog();
        if (key.upArrow) return controller.moveNoteDialog(-1);
        if (key.downArrow) return controller.moveNoteDialog(1);
        if (key.return) return controller.selectNoteDialog();
        if (input === 'q' && state.noteDialog === 'remove') return quit();
        return undefined;
    }
    if (state.noteEditing) {
        if (key.escape) return controller.cancelNote();
        if (key.return) return controller.saveNote();
        for (const operation of ['tab', 'backspace', 'delete', 'home', 'end', 'leftArrow', 'rightArrow']) {
            if (key[operation]) return controller.editNoteField(operation.replace('Arrow', ''));
        }
        if (input && !key.ctrl && !key.meta) return controller.appendNote(safe(input));
        return undefined;
    }
    if (input === 'q') return quit();
    if (key.escape) return controller.back();
    if (state.screen === 'manage') {
        if (key.upArrow) return controller.moveManage(-1);
        if (key.downArrow) return controller.moveManage(1);
        if (key.return) return controller.selectManage();
        return undefined;
    }
    if (input === 'm' && state.screen === 'detail') return controller.showManage();
    if (input === '/' && state.screen === 'library') return controller.setSearchMode(true);
    if (input === 'a' && state.screen === 'library' && !key.ctrl && !key.meta) return controller.cycleArchiveFilter();
    if (state.screen === 'notes') {
        if (key.upArrow) return controller.moveNote(-1);
        if (key.downArrow) return controller.moveNote(1);
        if (input === 'e') return controller.beginNote(true);
        if (input === 'd') return controller.requestNoteRemoval();
    }
    if (key.upArrow) return controller.moveSelection(-1, !narrow);
    if (key.downArrow) return controller.moveSelection(1, !narrow);
    if (key.return && state.screen === 'library') return controller.openSelected();
    if (input === 'R') return controller.refresh(!narrow);
    if (input === 'c' && state.screen === 'library') return controller.showSettings();
    if (input === 'h' && ['detail', 'rescue'].includes(state.screen)) return controller.showTasks();
    if (input === 'r' && state.screen === 'detail') return controller.rescueSelected();
    if (input === 'o' && ['detail', 'rescue'].includes(state.screen)) return controller.openEditor();
    if (input === 's' && ['detail', 'rescue'].includes(state.screen)) return controller.showNotes();
    if (input === 'n' && state.screen === 'notes') return controller.beginNote();
    if (input === '?') return controller.showHelp();
    return undefined;
}

export function TuiApp({ services, options = {} }) {
    const { exit } = useApp();
    const { stdout } = useStdout();
    const [{ columns, rows }, setSize] = useState(() => ({ columns: Number(stdout.columns) || 80, rows: Number(stdout.rows) || 24 }));
    const [state, setState] = useState({
        screen: 'library',
        projects: [],
        visibleProjects: [],
        selectedIndex: 0,
        query: '',
        searchMode: false,
        overviewLoading: true,
        error: null,
        detail: null,
        noteEditing: false,
        noteDraft: '',
        settings: null,
        actionResult: null,
        rescueLoading: false,
        rescueReport: null,
        rescueError: null,
    });
    const controller = useMemo(() => createTuiController(services), [services]);
    const theme = useMemo(() => createTheme(options), [options]);
    const narrow = isNarrowTerminal(columns);
    const paddingX = columns >= 3 ? 1 : 0;
    const contentWidth = Math.max(1, columns - paddingX * 2);
    const selectedProjectId = state.visibleProjects[state.selectedIndex]?.id;

    useEffect(() => {
        const handleResize = () => setSize({ columns: Number(stdout.columns) || 80, rows: Number(stdout.rows) || 24 });
        stdout.on('resize', handleResize);
        const unsubscribe = controller.subscribe(setState);
        controller.loadLibrary();
        return () => {
            stdout.off('resize', handleResize);
            unsubscribe();
            controller.cancel();
        };
    }, [controller, stdout]);

    useEffect(() => {
        if (!narrow && state.screen === 'library' && selectedProjectId &&
            state.detail?.project.id !== selectedProjectId && !state.overviewLoading && !state.error) {
            controller.loadSelectedOverview();
        }
    }, [controller, narrow, state.screen, selectedProjectId, state.detail?.project.id, state.overviewLoading, state.error]);

    useInput((input, key) => {
        return handleTuiInput(input, key, state, controller, exit, narrow, contentWidth, rows);
    });

    let screen;
    if (state.screen === 'library' && !narrow && (state.visibleProjects.length || state.error)) {
        screen = React.createElement(WideDashboard, { state, theme, width: contentWidth });
    } else if (state.screen === 'library') {
        screen = React.createElement(Box, { flexDirection: 'column', width: contentWidth },
            React.createElement(LibraryScreen, { state, theme, width: contentWidth }),
            React.createElement(LibraryFooter, { state, theme, width: contentWidth, narrow: true }),
        );
    } else if (state.screen === 'detail') {
        screen = React.createElement(DetailScreen, { state, theme, width: contentWidth });
    } else if (state.screen === 'manage') {
        screen = React.createElement(ManageScreen, { state, theme, width: contentWidth });
    } else if (state.screen === 'tasks') {
        screen = React.createElement(TasksScreen, { state, theme, width: contentWidth, height: rows });
    } else if (state.screen === 'notes') {
        screen = React.createElement(NotesScreen, { state, theme, width: contentWidth, height: rows });
    } else if (state.screen === 'help') {
        screen = React.createElement(HelpScreen, { theme, width: contentWidth });
    } else if (state.screen === 'rescue') {
        screen = React.createElement(RescueScreen, { state, theme, width: contentWidth });
    } else {
        screen = React.createElement(SettingsScreen, { state, theme, width: contentWidth });
    }

    return React.createElement(Box, { flexDirection: 'column', width: columns, paddingX, paddingY: 1 },
        React.createElement(Header, { theme, width: contentWidth }),
        state.error && state.screen === 'library' && narrow
            ? React.createElement(TuiText, { width: contentWidth, color: theme.colors.error }, `${safe(state.error)}. Press R to retry.`)
            : null,
        screen,
    );
}
