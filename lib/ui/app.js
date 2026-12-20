import React, { useEffect, useMemo, useState } from 'react';
import { Box, Text, useApp, useInput, useStdout } from 'ink';
import stringWidth from 'string-width';

import { createTheme } from './theme.js';
import { createTuiController } from './controller.js';
import { isNarrowTerminal } from './layout.js';
import { errorMascot, mascot, resultMascot } from './mascots.js';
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

export function Header({ theme, width }) {
    return React.createElement(TuiText, { width, color: theme.colors.heading, bold: true }, ' CATNIP / PROJECT EXPLORER ');
}

function Footer({ children, theme, width }) {
    return React.createElement(TuiText, { width, color: theme.colors.metadata }, children);
}

export function LibraryFooter({ state, theme, width, narrow = false }) {
    const guidance = state.searchMode
        ? 'Search: type to filter  Esc clear search / return to projects  Enter keep filter'
        : narrow
            ? '↑↓ select  Enter open  / search  R refresh  ? help  q quit'
            : '↑↓ select  Enter details  / search  R refresh  ? help  q quit';
    return React.createElement(Footer, { width, theme }, guidance);
}

export function LibraryScreen({ state, theme, width }) {
    const rows = state.visibleProjects.length === 0
        ? [React.createElement(TuiText, { key: 'empty', width, color: theme.colors.warning }, `${mascot('confused')} ${state.query ? 'No projects match this search. Clear the query or try a project name or tag.' : 'No adopted projects yet. Run \`catnip adopt <path>\` to add one.'}`)]
        : state.visibleProjects.map((project, index) => React.createElement(TuiText, {
            key: project.id,
            width,
            color: index === state.selectedIndex ? theme.colors.success : undefined,
            bold: index === state.selectedIndex,
        }, `${index === state.selectedIndex ? '›' : ' '} ${safe(project.name)} [${safe(project.lifecycle || 'unknown')}]${project.favorite ? ' ★' : ''}`));
    return React.createElement(Box, { flexDirection: 'column', width },
        React.createElement(TuiText, { width, color: theme.colors.metadata }, `${state.searchMode ? 'Search' : 'Projects'}${state.query ? ` / ${safe(state.query)}` : ''}`),
        ...rows,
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
        ? tasks.todos.slice(0, 3).map((task) => React.createElement(TuiText, { key: `${task.file}:${task.line}`, width }, `  ${safe(task.tag)} ${safe(task.file)}:${task.line} ${safe(task.text)}`))
        : [React.createElement(TuiText, { key: 'empty-tasks', width, color: theme.colors.metadata }, '  No unfinished tasks found.')];
    return React.createElement(Box, { flexDirection: 'column', width },
        React.createElement(TuiText, { width, color: theme.colors.success, bold: true }, `${safe(project.name)}  [${safe(project.lifecycle || 'unknown')}]`),
        report.partial ? React.createElement(TuiText, { width, color: theme.colors.warning }, 'Partial overview: some project information could not be collected.') : null,
        React.createElement(TuiText, { width }, `Activity: ${safe(data.activity.label)} [${safe(data.activity.source)}]`),
        React.createElement(TuiText, { width }, `Path: ${safe(project.path)}`),
        React.createElement(TuiText, { width }, `Git: ${safe(data.git.branch || 'no branch')} | ${data.git.status ? 'uncommitted changes' : 'clean'}`),
        React.createElement(TuiText, { width }, `Stack: ${intelligence.stack.languages.concat(intelligence.stack.frameworks).map(safe).join(', ') || 'unknown'}`),
        React.createElement(TuiText, { width }, `README ${intelligence.readme.present ? 'present' : 'missing'} | Tests ${intelligence.tests.present ? 'present' : 'not detected'} | Docs ${intelligence.docs.present ? 'present' : 'not detected'}`),
        React.createElement(TuiText, { width, color: theme.colors.metadata }, `Unfinished tasks: ${tasks.todos.length}`),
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
    const latestNote = state.detail?.report?.data?.latestNote;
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

function DetailScreen({ state, theme, width }) {
    if (state.error) return React.createElement(TuiText, { width, color: theme.colors.error }, `${errorMascot()} ${safe(state.error)}  (Esc back, R retry)`);
    if (!state.detail && state.overviewLoading) return React.createElement(TuiText, { width, color: theme.colors.metadata }, 'Loading project overview…');
    if (!state.detail) return React.createElement(TuiText, { width }, `${mascot('curious')} No project selected. Return to the library and choose a project.`);
    return React.createElement(Box, { flexDirection: 'column' },
        React.createElement(TuiText, { width, color: theme.colors.metadata }, 'Project overview'),
        React.createElement(ProjectOverview, { state, theme, width, loading: false }),
        state.actionResult ? React.createElement(TuiText, { width, color: theme.colors.success }, safe(state.actionResult)) : null,
        React.createElement(Footer, { width, theme }, 'h tasks  r rescue  o editor  s notes  R refresh  ? help  Esc library  q quit'),
    );
}

export function TasksScreen({ state, theme, width }) {
    const tasks = state.detail?.tasks?.todos || [];
    return React.createElement(Box, { flexDirection: 'column' },
        React.createElement(TuiText, { width, color: theme.colors.success, bold: true }, 'Tasks'),
        ...(tasks.length ? tasks.map((task) => React.createElement(TuiText, { key: `${task.file}:${task.line}`, width }, `${safe(task.tag)} ${safe(task.file)}:${task.line} ${safe(task.text)}`)) : [React.createElement(TuiText, { key: 'empty', width, color: theme.colors.metadata }, `${resultMascot(0, 'task-list')} No unfinished tasks were found. Press R to scan again.`)]),
        React.createElement(Footer, { width, theme }, 'R refresh  Esc back  q quit'),
    );
}

export function NotesScreen({ state, theme, width }) {
    const notes = state.detail?.project?.notes || [];
    return React.createElement(Box, { flexDirection: 'column' },
        React.createElement(TuiText, { width, color: theme.colors.success, bold: true }, 'Scratch notes'),
        ...(notes.length ? notes.map((note) => React.createElement(TuiText, { key: note.id, width }, `${safe(note.createdAt)} ${safe(note.text)}${note.next ? ` | next: ${safe(note.next)}` : ''}`)) : [React.createElement(TuiText, { key: 'empty', width, color: theme.colors.metadata }, `${mascot('curious')} No scratch notes yet. Press n to write the first one.`)]),
        state.error ? React.createElement(TuiText, { width, color: theme.colors.error }, `${errorMascot()} ${safe(state.error)}. Your draft is still available.`) : null,
        state.noteEditing
            ? React.createElement(TuiText, { width, color: theme.colors.warning }, `New note: ${safe(state.noteDraft)}\nEnter save  Esc cancel`)
            : React.createElement(Footer, { width, theme }, 'n new note  Esc back  q quit'),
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
        React.createElement(TuiText, { width }, 'Project: h tasks  r rescue  o editor  s notes  R refresh'),
        React.createElement(TuiText, { width }, 'Notes: n new note  Enter save  Esc cancel'),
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
        ? data.tasks.items.slice(0, 5).map((task, index) => React.createElement(TuiText, { key: `${task.file}:${task.line}:${index}`, width }, `${safe(task.marker)} ${safe(task.file)}:${task.line} ${safe(task.text)}`))
        : [React.createElement(TuiText, { key: 'empty', width, color: theme.colors.metadata }, 'No unfinished task markers were found.')];
    return React.createElement(Box, { flexDirection: 'column' },
        React.createElement(TuiText, { width, color: theme.colors.success, bold: true }, `${safe(data.name)} — Rescue report${report.partial ? ' (partial)' : ''}`),
        report.partial ? React.createElement(TuiText, { width, color: theme.colors.warning }, 'Some information could not be collected; use the warnings below to guide follow-up.') : null,
        React.createElement(TuiText, { width }, `Activity: ${safe(data.activity.label)} [${safe(data.activity.source)}]`),
        React.createElement(TuiText, { width }, `Git: ${safe(data.git.branch || 'no branch')} | ${data.git.status ? 'uncommitted changes' : 'clean'}`),
        React.createElement(TuiText, { width }, `Stack: ${stack} | README ${data.intelligence.readme.present ? 'present' : 'missing'} | Tests ${data.intelligence.tests.present ? 'present' : 'not detected'} | Docs ${data.intelligence.docs.present ? 'present' : 'not detected'}`),
        React.createElement(TuiText, { width, color: theme.colors.metadata }, `Unfinished tasks: ${data.tasks.count}`),
        ...taskLines,
        data.latestNote ? React.createElement(TuiText, { width }, `Latest note: ${safe(data.latestNote.text)}${data.latestNote.next ? ` | next: ${safe(data.latestNote.next)}` : ''}`) : null,
        React.createElement(TuiText, { width, color: theme.colors.warning, bold: true }, `NEXT STEP: ${safe(data.nextStep)}`),
        ...(report.warnings || []).map((warning, index) => React.createElement(TuiText, { key: `warning-${index}`, width, color: theme.colors.warning }, `Warning: ${safe(warning)}`)),
        React.createElement(Footer, { width, theme }, 'Esc project overview  h tasks  s notes  o editor  q quit'),
    );
}

export function handleTuiInput(input, key, state, controller, exit, narrow = false) {
    if (state.searchMode) {
        if (key.escape) return controller.clearSearch();
        if (key.return) return controller.setSearchMode(false);
        if (key.backspace || key.delete) return controller.setQuery(state.query.slice(0, -1));
        if (input && input.length === 1 && !key.ctrl && !key.meta) return controller.setQuery(state.query + input);
        return undefined;
    }
    if (state.noteEditing) {
        if (key.escape) return controller.cancelNote();
        if (key.backspace || key.delete) return controller.removeNoteCharacter();
        if (key.return) return controller.saveNote();
        if (input && input.length === 1 && !key.ctrl && !key.meta) return controller.appendNote(input);
        return undefined;
    }
    if ((key.ctrl && input === 'c') || input === 'q') return exit();
    if (key.escape) return controller.back();
    if (input === '/' && state.screen === 'library') return controller.setSearchMode(true);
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
    const [columns, setColumns] = useState(Number(stdout.columns) || 80);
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
        const handleResize = () => setColumns(Number(stdout.columns) || 80);
        stdout.on('resize', handleResize);
        const unsubscribe = controller.subscribe(setState);
        controller.loadLibrary();
        return () => {
            stdout.off('resize', handleResize);
            unsubscribe();
        };
    }, [controller, stdout]);

    useEffect(() => {
        if (!narrow && state.screen === 'library' && selectedProjectId &&
            state.detail?.project.id !== selectedProjectId && !state.overviewLoading) {
            controller.loadSelectedOverview();
        }
    }, [controller, narrow, state.screen, selectedProjectId, state.detail?.project.id, state.overviewLoading]);

    useInput((input, key) => {
        return handleTuiInput(input, key, state, controller, exit, narrow);
    });

    let screen;
    if (state.screen === 'library' && !narrow) {
        screen = React.createElement(WideDashboard, { state, theme, width: contentWidth });
    } else if (state.screen === 'library') {
        screen = React.createElement(Box, { flexDirection: 'column', width: contentWidth },
            React.createElement(LibraryScreen, { state, theme, width: contentWidth }),
            React.createElement(LibraryFooter, { state, theme, width: contentWidth, narrow: true }),
        );
    } else if (state.screen === 'detail') {
        screen = React.createElement(DetailScreen, { state, theme, width: contentWidth });
    } else if (state.screen === 'tasks') {
        screen = React.createElement(TasksScreen, { state, theme, width: contentWidth });
    } else if (state.screen === 'notes') {
        screen = React.createElement(NotesScreen, { state, theme, width: contentWidth });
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
