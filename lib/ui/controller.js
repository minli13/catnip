import path from 'node:path';

import { LIFECYCLES } from '../registry.js';
import { comparisonSummary, skippedVisit } from '../history-summary.js';
import { visitSnapshot } from '../project-history.js';
import { taskPaths } from '../task-paths.js';
import { closedEditor, dialogChoices, editField, noteChanges, startEditor } from './note-editor.js';

export const restoreStatuses = LIFECYCLES.filter((status) => status !== 'archived');

export function taskRows(state) {
    const tasks = state.detail?.tasks;
    return (state.showHidden ? tasks?.hidden : state.showCompleted ? tasks?.completed : tasks?.todos) ?? [];
}

export function createTuiController(services) {
    const { listProjects } = services;
    let state = {
        screen: 'library',
        projects: [],
        visibleProjects: [],
        selectedIndex: 0,
        query: '',
        archiveFilter: 'all',
        searchMode: false,
        overviewLoading: false,
        error: null,
        detail: null,
        noteEditing: false,
        noteDraft: '',
        settings: null,
        actionResult: null,
        rescueLoading: false,
        rescueReport: null,
        rescueError: null,
    };
    let requestToken = 0;
    let rescueToken = 0;
    let libraryToken = 0;
    const history = [];
    const projectFilters = new Map();
    const listeners = new Set();

    function emit() {
        const snapshot = { ...state, projects: [...state.projects], visibleProjects: [...state.visibleProjects] };
        for (const listener of listeners) listener(snapshot);
    }

    function update(next) {
        if ('noteDialog' in next || 'noteIndex' in next || 'screen' in next) next = { ...next, notePage: 0 };
        state = { ...state, ...next };
        emit();
    }

    function filterProjects(projects, query, archiveFilter = state.archiveFilter) {
        const normalized = query.trim().toLowerCase();
        return projects.filter((project) => {
            const archived = project.lifecycle === 'archived';
            if (archiveFilter === 'hide' && archived) return false;
            if (archiveFilter === 'only' && !archived) return false;
            return !normalized || project.name.toLowerCase().includes(normalized) ||
                project.tags.some((tag) => tag.toLowerCase().includes(normalized));
        });
    }

    function retainedSelection(visibleProjects) {
        const selectedId = selectedProject()?.id;
        const index = visibleProjects.findIndex((project) => project.id === selectedId);
        return index >= 0 ? index : Math.min(state.selectedIndex, Math.max(0, visibleProjects.length - 1));
    }

    function returnToLibrary(projects, visibleProjects, libraryMessage) {
        requestToken += 1;
        libraryToken += 1;
        rescueToken += 1;
        history.length = 0;
        update({
            screen: 'library', projects, visibleProjects, libraryMessage,
            query: projects.length ? state.query : '',
            selectedIndex: retainedSelection(visibleProjects),
            overviewLoading: false, detail: null, error: null, actionResult: null,
            filterDraft: null, filterBusy: false, filterError: null,
            taskConfirm: null, taskBusy: false, taskMessage: null, showHidden: false, showCompleted: false, taskIndex: 0,
            rescueLoading: false, rescueReport: null, rescueError: null,
            ...closedEditor,
            manageId: null, manageStep: null, expectedProject: null,
        });
    }

    function selectedProject() {
        return state.visibleProjects[state.selectedIndex] || null;
    }

    function withLatestNote(report, project) {
        return report && { ...report, data: { ...report.data, latestNote: project.notes.at(-1) ?? null } };
    }

    function finishNotes(project, noteIndex, noteMessage) {
        if (!project || project.id !== state.detail.project.id || project.path !== state.detail.project.path) {
            throw new Error('Note service returned an invalid project.');
        }
        const projects = state.projects.map((item) => item.id === project.id ? project : item);
        const visibleProjects = filterProjects(projects, state.query);
        const selectedIndex = visibleProjects.findIndex((item) => item.id === project.id);
        if (selectedIndex < 0) {
            returnToLibrary(projects, visibleProjects, `${noteMessage} ${project.name} is hidden by the current filters.`);
            return;
        }
        update({
            projects, visibleProjects, selectedIndex, noteIndex, noteMessage,
            ...closedEditor,
            detail: { ...state.detail, project, report: withLatestNote(state.detail.report, project) },
            rescueReport: withLatestNote(state.rescueReport, project),
        });
    }

    async function reloadNotes(message, conflict = false) {
        const original = state.detail.project;
        const projects = await listProjects();
        const matches = projects.filter((item) => item.id === original.id);
        const project = matches.length === 1 && matches[0].path === original.path ? matches[0] : null;
        if (conflict) {
            const savedVersion = project?.notes.find((note) => note.id === state.originalNote?.id);
            update({
                noteDialog: !project ? 'project' : savedVersion ? 'changed' : 'missing',
                dialogIndex: 0, savedVersion, error: message,
            });
            return;
        }
        if (!project) {
            returnToLibrary(projects, filterProjects(projects, state.query), 'The original project is no longer available.');
            return;
        }
        const id = original.notes[state.noteIndex]?.id;
        const index = project.notes.findIndex((note) => note.id === id);
        finishNotes(project, index < 0 ? Math.max(0, Math.min(state.noteIndex, project.notes.length - 1)) : index, message);
    }

    function latestVisit(project, entry) {
        if (!services.readHistory) return;
        try {
            const { snapshots } = entry ?? services.readHistory(project);
            const latest = snapshots.at(-1);
            if (!latest) return { text: 'No recorded visits.' };
            return { text: `Last visit: ${latest.recordedAt} · ${comparisonSummary(snapshots.at(-2), latest)}` };
        } catch (error) {
            return { warning: `History unavailable. ${error.message}` };
        }
    }

    function recordRescue(project, report, revision, historyError) {
        if (!services.appendVisit || !services.readHistory) return;
        const reason = skippedVisit[report.evidence?.coverage];
        if (reason) return { visit: latestVisit(project), visitWarning: `${reason}. Visit not recorded.` };
        try {
            if (historyError) throw historyError;
            const snapshot = visitSnapshot({
                action: 'dashboard-rescue', status: 'success', projectId: project.id,
                recordedAt: new Date().toISOString(),
            }, report.evidence);
            if (!snapshot) throw new Error('Invalid scan evidence. Refresh and retry.');
            const entry = services.appendVisit(project, revision, snapshot);
            return { visit: latestVisit(project, entry) };
        } catch (error) {
            return { visit: latestVisit(project), visitWarning: `Visit not recorded. ${error.message}` };
        }
    }

    function createProjectDetails(project, report) {
        if (!report || report.command !== 'rescue' || !report.data) {
            throw new Error('Project report service returned invalid report data.');
        }
        return {
            project,
            report,
            intelligence: report.data.intelligence,
            tasks: {
                hidden: report.data.tasks.hidden ?? [],
                completed: report.data.tasks.completed ?? [],
                todos: report.data.tasks.items.map((task) => ({
                    id: task.id,
                    ambiguous: task.ambiguous,
                    file: task.file,
                    line: task.line,
                    tag: task.marker,
                    text: task.text,
                    ref: task.ref,
                    assignee: task.assignee,
                })),
                warnings: report.warnings,
            },
        };
    }

    function navigate(screen, changes = {}) {
        if (state.screen !== screen) history.push(state.screen);
        update({ screen, ...changes });
    }

    async function loadProject(project) {
        const token = ++requestToken;
        if (typeof services.loadProjectReport !== 'function') {
            update({ overviewLoading: false, error: 'Project report service is unavailable.' });
            return;
        }
        update({ overviewLoading: true, error: null, detail: null });
        try {
            const report = await services.loadProjectReport(project.path, projectFilters.get(project.id));
            if (token !== requestToken) return;
            const detail = createProjectDetails(selectedProject(), report);
            detail.visit = latestVisit(project);
            const updateRescue = state.screen === 'rescue' || history.includes('rescue');
            if (updateRescue) rescueToken += 1;
            update({
                overviewLoading: false,
                detail, filterError: null, taskIndex: 0,
                ...(updateRescue && { rescueReport: report, rescueLoading: false, rescueError: null }),
                error: null,
            });
        } catch (error) {
            if (token !== requestToken) return;
            update({ overviewLoading: false, error: error.message });
        }
    }

    return {
        getState() {
            return { ...state, projects: [...state.projects], visibleProjects: [...state.visibleProjects] };
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        async loadLibrary(overviewPending = false) {
            const token = ++libraryToken;
            if (state.rescueLoading) {
                rescueToken += 1;
                update({ rescueLoading: false });
            }
            try {
                const projects = await listProjects();
                if (token !== libraryToken) return;
                const visibleProjects = filterProjects(projects, state.query);
                const selectedIndex = retainedSelection(visibleProjects);
                const openProject = state.detail?.project ?? selectedProject();
                if (state.screen !== 'library' && openProject && visibleProjects[selectedIndex]?.id !== openProject.id) {
                    const reason = projects.some((item) => item.id === openProject.id)
                        ? 'is hidden by the current filters.' : 'is no longer in the library.';
                    returnToLibrary(projects, visibleProjects, `${openProject.name} ${reason}`);
                    return;
                }
                requestToken += 1;
                update({
                    projects,
                    visibleProjects,
                    selectedIndex,
                    libraryMessage: null,
                    overviewLoading: overviewPending && visibleProjects.length > 0,
                    detail: null,
                    error: null,
                });
            } catch (error) {
                if (token !== libraryToken) return;
                update({ error: error.message, overviewLoading: false, libraryMessage: null });
            }
        },
        cycleArchiveFilter() {
            if (state.screen !== 'library' || state.searchMode || !state.projects.length) return;
            const archiveFilter = { all: 'hide', hide: 'only', only: 'all' }[state.archiveFilter];
            const visibleProjects = filterProjects(state.projects, state.query, archiveFilter);
            requestToken += 1;
            update({
                archiveFilter, visibleProjects, selectedIndex: retainedSelection(visibleProjects),
                detail: null, overviewLoading: false, error: null, libraryMessage: null,
            });
        },
        setQuery(query) {
            requestToken += 1;
            const visibleProjects = filterProjects(state.projects, query);
            update({ query, visibleProjects, selectedIndex: 0, detail: null, overviewLoading: false, error: null, libraryMessage: null });
        },
        setSearchMode(searchMode) {
            update({ searchMode });
        },
        clearSearch() {
            requestToken += 1;
            update({
                query: '',
                visibleProjects: filterProjects(state.projects, ''),
                selectedIndex: 0,
                searchMode: false,
                detail: null,
                overviewLoading: false,
                error: null,
            });
        },
        moveSelection(delta, wide = false) {
            if (state.screen !== 'library' || state.visibleProjects.length === 0) return;
            const next = Math.max(0, Math.min(state.visibleProjects.length - 1, state.selectedIndex + delta));
            if (next === state.selectedIndex) return;
            requestToken += 1;
            update({ selectedIndex: next, detail: null, overviewLoading: wide, error: null });
            if (wide) return this.loadSelectedOverview();
        },
        async loadSelectedOverview() {
            const project = selectedProject();
            if (!project || state.screen !== 'library') return;
            await loadProject(project);
        },
        async openSelected() {
            const project = selectedProject();
            if (!project) return;
            navigate('detail', { libraryMessage: null });
            if (state.detail?.project.id === project.id) return;
            await loadProject(project);
        },
        showManage() {
            const project = selectedProject();
            if (state.screen !== 'detail' || !project) return;
            if (state.detail && state.detail.project.id !== project.id) return;
            navigate('manage', { manageId: project.id, manageIndex: 0, manageStep: 'menu', manageMessage: null });
        },
        moveManage(delta) {
            if (state.screen !== 'manage') return;
            const last = { menu: 2, restore: restoreStatuses.length, confirm: 1, remove: 1 }[state.manageStep];
            update({ manageIndex: Math.max(0, Math.min(last, state.manageIndex + delta)), manageMessage: null });
        },
        selectManage() {
            if (state.screen !== 'manage') return;
            const { manageIndex, manageStep, manageId } = state;
            const project = selectedProject();
            if (!project || project.id !== manageId) return;
            if (manageStep === 'menu') {
                if (manageIndex === 2) return this.back();
                if (manageIndex === 1) {
                    update({ manageStep: 'remove', manageIndex: 0, expectedProject: project, manageMessage: null });
                    return;
                }
                const archived = project.lifecycle === 'archived';
                update({
                    manageStep: archived ? 'restore' : 'confirm', manageIndex: 0,
                    expectedProject: project, targetStatus: archived ? null : 'archived', manageMessage: null,
                });
                return;
            }
            if (manageStep === 'restore') {
                if (manageIndex === restoreStatuses.length) return this.back();
                update({ manageStep: 'confirm', manageIndex: 0, targetStatus: restoreStatuses[manageIndex] });
                return;
            }
            if (manageStep === 'remove') {
                if (manageIndex !== 1) return this.back();
                let projects;
                let warning;
                try {
                    projects = services.removeConfirmedProject(state.expectedProject, undefined, (message) => { warning = message; });
                } catch (error) {
                    update({
                        manageStep: 'menu', manageIndex: 1, expectedProject: null,
                        manageMessage: `Could not remove project. ${error.message}`,
                    });
                    return;
                }
                returnToLibrary(projects, filterProjects(projects, state.query),
                    `Removed ${project.name} from the library. Project files stay on disk.${warning ? ' ' + warning : ''}`);
                return;
            }
            if (manageStep !== 'confirm' || manageIndex !== 1) return this.back();
            const menu = { manageStep: 'menu', manageIndex: 0, expectedProject: null };
            try {
                const projects = services.changeLifecycle(state.expectedProject, state.targetStatus);
                const visibleProjects = filterProjects(projects, state.query);
                const selectedIndex = visibleProjects.findIndex((item) => item.id === manageId);
                if (selectedIndex < 0) {
                    returnToLibrary(projects, visibleProjects, `${project.name} is now ${state.targetStatus}. Hidden by the archive filter.`);
                    return;
                }
                libraryToken += 1;
                update({
                    ...menu, projects, visibleProjects, selectedIndex,
                    detail: state.detail && { ...state.detail, project: visibleProjects[selectedIndex] },
                    manageMessage: `Status saved: ${state.targetStatus}.`,
                });
            } catch (error) {
                update({ ...menu, manageMessage: `Could not save status. ${error.message}` });
            }
        },
        back() {
            if (state.screen === 'manage') {
                if (state.manageStep === 'confirm' && state.targetStatus !== 'archived') {
                    update({ manageStep: 'restore', manageIndex: restoreStatuses.indexOf(state.targetStatus) });
                    return;
                }
                if (state.manageStep !== 'menu') {
                    update({ manageStep: 'menu', manageIndex: state.manageStep === 'remove' ? 1 : 0, expectedProject: null });
                    return;
                }
                update({ screen: history.pop() || 'detail', manageId: null });
                return;
            }
            requestToken += 1;
            if (state.screen === 'rescue') rescueToken += 1;
            const fallback = ['tasks', 'notes'].includes(state.screen) ? 'detail' : 'library';
            const screen = history.pop() || fallback;
            update({
                screen,
                overviewLoading: false,
                rescueLoading: state.rescueLoading && (screen === 'rescue' || history.includes('rescue')),
                rescueError: null,
                error: null,
                noteEditing: false,
            });
        },
        cancel() {
            requestToken += 1;
            rescueToken += 1;
            update({ overviewLoading: false, rescueLoading: false, error: null, rescueError: null });
        },
        async refresh(wide = false) {
            if (state.noteEditing || state.noteDialog || state.noteBusy || state.filterDraft || state.filterBusy || state.taskConfirm) return;
            const screen = state.screen;
            if (screen === 'tasks' && !state.taskBusy && state.taskMessage) update({ taskMessage: null });
            const noteId = state.detail?.project.notes[state.noteIndex]?.id;
            await this.loadLibrary(screen === 'library' && wide);
            if (state.screen !== screen || state.error || state.filterDraft || state.filterBusy || state.taskConfirm) return;
            if (screen === 'library' && wide) {
                await this.loadSelectedOverview();
            } else if (screen !== 'library') {
                const project = selectedProject();
                if (screen === 'notes' && project) {
                    const index = project.notes.findIndex((note) => note.id === noteId);
                    update({
                        noteIndex: index >= 0 ? index : Math.max(0, Math.min(state.noteIndex, project.notes.length - 1)),
                        noteMessage: null, rescueReport: withLatestNote(state.rescueReport, project),
                    });
                }
                if (project) await loadProject(project);
            }
        },
        showTasks() {
            if (state.detail) navigate('tasks', { filterError: null, taskIndex: 0, showHidden: false, showCompleted: false, taskMessage: null });
        },
        toggleHidden() {
            if (state.detail) update({ showHidden: !state.showHidden, showCompleted: false, taskIndex: 0, taskMessage: null, filterError: null });
        },
        toggleCompleted() {
            if (state.detail) update({ showCompleted: !state.showCompleted, showHidden: false, taskIndex: 0, taskMessage: null, filterError: null });
        },
        moveTask(delta) {
            update({ taskIndex: Math.max(0, Math.min(taskRows(state).length - 1, state.taskIndex + delta)), taskMessage: null });
        },
        requestVisibilityChange(action = 'hide') {
            const task = taskRows(state)[state.taskIndex];
            if (!task) return;
            if (!task.id || task.ambiguous) {
                update({ taskMessage: task.ambiguous ? 'Duplicate tasks must stay visible.' : 'Refresh the project to load task IDs.' });
                return;
            }
            libraryToken += 1;
            update({
                taskConfirm: { task, project: state.detail.project, action: state.showHidden ? 'restore' : state.showCompleted ? 'reopen' : action },
                taskMessage: null, filterError: null,
            });
        },
        cancelVisibilityChange() {
            update({ taskConfirm: null });
        },
        async confirmVisibilityChange() {
            if (!state.taskConfirm || state.taskBusy) return;
            const { task, project, action } = state.taskConfirm;
            rescueToken += 1;
            update({ taskBusy: true, rescueLoading: false });
            try {
                await services[`${action}Task`](project, task.id);
                update({
                    taskConfirm: null, rescueLoading: false, rescueReport: null, detail: null,
                    taskMessage: { action },
                });
                await this.refresh();
            } catch (error) {
                update({ taskConfirm: null, taskMessage: `${error.message} Press R to refresh.` });
            } finally {
                update({ taskBusy: false });
            }
        },
        beginFilters(kind = 'paths') {
            if (!state.detail || state.screen !== 'tasks' || state.filterBusy) return;
            libraryToken += 1;
            const rules = projectFilters.get(state.detail.project.id);
            if (kind === 'search' || kind === 'assignee') {
                update({ filterDraft: [{ kind, value: rules?.[kind] ?? '' }], filterIndex: 0, filterError: null, taskMessage: null });
                return;
            }
            const rows = ['include', 'exclude'].flatMap((kind) =>
                (rules?.[kind] || []).map((value) => ({ kind, value })));
            rows.push({ kind: 'include', value: '' });
            update({ filterDraft: rows, filterIndex: 0, filterError: null, taskMessage: null });
        },
        editFilter(operation, input = '') {
            const rows = [...state.filterDraft];
            let index = state.filterIndex;
            const row = { ...rows[index] };
            if (['search', 'assignee'].includes(row.kind) && !['insert', 'backspace'].includes(operation)) return;
            if (operation === 'tab') row.kind = row.kind === 'include' ? 'exclude' : 'include';
            if (operation === 'insert') row.value += input;
            if (operation === 'backspace') row.value = [...row.value].slice(0, -1).join('');
            rows[index] = row;
            if (operation === 'up') index = Math.max(0, index - 1);
            if (operation === 'down') {
                if (index === rows.length - 1 && row.value) rows.push({ kind: 'include', value: '' });
                index = Math.min(index + 1, rows.length - 1);
            }
            update({ filterDraft: rows, filterIndex: index, filterError: null });
        },
        cancelFilters() {
            if (state.filterBusy) requestToken += 1;
            update({ filterDraft: null, filterBusy: false, filterError: null });
        },
        async applyFilters(mode = 'draft') {
            if (state.screen !== 'tasks' || !state.detail || state.filterBusy) return;
            libraryToken += 1;
            const project = state.detail.project;
            const token = ++requestToken;
            const rows = mode === 'draft' ? state.filterDraft : [];
            const values = (kind) => rows.filter((row) => row.kind === kind && row.value).map((row) => row.value);
            try {
                const previous = projectFilters.get(project.id);
                const field = mode === 'draft' ? rows[0]?.kind : mode;
                let filters = {};
                if (field === 'search' || field === 'assignee') {
                    filters = { ...previous };
                    if (rows[0]?.value) filters[field] = rows[0].value;
                    else delete filters[field];
                } else {
                    const rules = mode === 'all' ? { allTasks: true } : taskPaths(values('include'), values('exclude'))?.filters;
                    filters = { ...rules };
                    if (previous?.search) filters.search = previous.search;
                    if (previous?.assignee) filters.assignee = previous.assignee;
                }
                if (!Object.keys(filters).length) filters = undefined;
                rescueToken += 1;
                update({ filterBusy: true, filterError: null, rescueLoading: false });
                const report = await services.loadProjectReport(project.path, filters);
                if (token !== requestToken) return;
                const detail = createProjectDetails(project, report);
                detail.visit = latestVisit(project);
                if (filters) projectFilters.set(project.id, filters);
                else projectFilters.delete(project.id);
                update({
                    detail, filterDraft: null, filterBusy: false, filterError: null, error: null, taskIndex: 0, taskMessage: null,
                    rescueReport: history.includes('rescue') ? report : null, rescueLoading: false, rescueError: null,
                });
            } catch (error) {
                if (token === requestToken) update({ filterBusy: false, filterError: error.message });
            }
        },
        showNotes() {
            if (state.detail) navigate('notes', {
                noteIndex: Math.max(0, state.detail.project.notes.length - 1), noteMessage: null, error: null,
            });
        },
        async rescueSelected() {
            if (!state.detail) return;
            libraryToken += 1;
            const token = ++rescueToken;
            if (typeof services.rescue !== 'function') {
                update({ rescueError: 'Rescue service is unavailable.', rescueReport: null });
                return;
            }
            const project = state.detail.project;
            navigate('rescue');
            update({ rescueLoading: true, rescueError: null, rescueReport: null });
            let revision, historyError;
            try {
                revision = services.readHistory?.(project).revision;
            } catch (error) {
                historyError = error;
            }
            try {
                const report = await services.rescue(project.path, projectFilters.get(project.id));
                if (token !== rescueToken) return;
                if (!report || report.command !== 'rescue' || !report.data) {
                    throw new Error('Rescue service returned invalid report data.');
                }
                const current = state.detail?.project;
                const rescueReport = current?.id === project.id && current !== project ? withLatestNote(report, current) : report;
                if (current?.id !== project.id || current.path !== project.path) return;
                if (services.appendVisit && (!report.data.path || path.resolve(report.data.path) !== path.resolve(project.path) ||
                    (report.evidence?.projectId && report.evidence.projectId !== project.id))) {
                    throw new Error('Project changed. Refresh and retry.');
                }
                const detail = createProjectDetails(current, rescueReport);
                const selected = taskRows(state)[state.taskIndex];
                const rows = taskRows({ detail, showHidden: state.showHidden, showCompleted: state.showCompleted });
                const index = selected?.id && !selected.ambiguous
                    ? rows.findIndex((row) => row.id === selected.id && !row.ambiguous) : -1;
                // A note edit can replace the displayed report without its non-enumerable evidence.
                Object.assign(detail, recordRescue(project, report, revision, historyError));
                update({ rescueLoading: false, rescueReport, rescueError: null, detail, taskIndex: Math.max(0, index) });
            } catch (error) {
                if (token !== rescueToken) return;
                update({ rescueLoading: false, rescueError: error.message, rescueReport: null });
            }
        },
        async openEditor() {
            if (!state.detail) return;
            try {
                if (typeof services.openEditor !== 'function') throw new Error('Editor service is unavailable.');
                await services.openEditor(state.detail.project.path);
                update({ error: null, actionResult: 'Editor opened.' });
            } catch (error) {
                update({ error: error.message });
            }
        },
        showHelp() {
            navigate('help', { taskMessage: null });
        },
        async showSettings() {
            try {
                if (typeof services.readSettings !== 'function') throw new Error('Settings service is unavailable.');
                const settings = await services.readSettings();
                if (!settings) throw new Error('Settings service returned no settings.');
                navigate('settings');
                update({ settings, error: null });
            } catch (error) {
                navigate('settings');
                update({ error: error.message });
            }
        },
        setNotePage(notePage) {
            update({ notePage });
        },
        moveNote(delta) {
            if (!state.detail) return;
            const last = state.detail.project.notes.length - 1;
            update({ noteIndex: Math.max(0, Math.min(last, state.noteIndex + delta)), noteMessage: null });
        },
        beginNote(edit = false) {
            if (!state.detail || state.screen !== 'notes') return;
            const note = edit ? state.detail.project.notes[state.noteIndex] : null;
            if (edit && !note) return;
            update(startEditor(note));
        },
        async cancelNote() {
            if (state.noteDraft !== (state.originalNote?.text ?? '') || state.nextDraft !== (state.originalNote?.next ?? '')) {
                update({ noteDialog: 'discard', dialogIndex: 0 });
            } else if (state.noteConflict) {
                update({ noteBusy: true });
                try {
                    await reloadNotes('Notes reloaded.');
                } catch (error) {
                    update({ error: error.message });
                } finally {
                    update({ noteBusy: false });
                }
            } else {
                update(closedEditor);
            }
        },
        requestNoteRemoval() {
            if (state.screen !== 'notes' || !state.detail?.project.notes[state.noteIndex]) return;
            update({ noteDialog: 'remove', dialogIndex: 0, error: null, noteMessage: null });
        },
        moveNoteDialog(delta) {
            const last = dialogChoices(state.noteDialog).length - 1;
            update({ dialogIndex: Math.max(0, Math.min(last, state.dialogIndex + delta)) });
        },
        dismissNoteDialog() {
            if (state.noteDialog === 'compare') return update({ noteDialog: 'changed', dialogIndex: 1 });
            update({ noteDialog: null, savedVersion: null });
        },
        async selectNoteDialog() {
            const { noteDialog, dialogIndex } = state;
            if (!noteDialog || state.noteBusy) return;
            if (dialogIndex === 0) return this.dismissNoteDialog();
            if (noteDialog === 'discard' && !state.noteConflict) return update(closedEditor);
            if (noteDialog === 'changed' && dialogIndex === 1) return update({ noteDialog: 'compare', dialogIndex: 0 });
            if ((noteDialog === 'changed' && dialogIndex === 2) || (noteDialog === 'missing' && dialogIndex === 1)) {
                this.dismissNoteDialog();
                return this.saveNote(true);
            }
            update({ noteBusy: true });
            try {
                if (noteDialog === 'remove') {
                    const project = state.detail.project;
                    const id = project.notes[state.noteIndex].id;
                    const updated = await services.removeNote(project, id);
                    const index = Math.max(0, Math.min(state.noteIndex, updated.notes.length - 1));
                    finishNotes(updated, index, 'Note removed.');
                } else {
                    await reloadNotes('Draft discarded. Notes reloaded.');
                }
            } catch (error) {
                if (noteDialog === 'remove' && ['NOTE_CHANGED', 'NOTE_NOT_FOUND', 'PROJECT_CHANGED'].includes(error.code)) {
                    try {
                        await reloadNotes('Removal cancelled. Review the latest notes before trying again.');
                    } catch (reloadError) {
                        update({ noteDialog: null, error: reloadError.message });
                    }
                } else {
                    update({ noteDialog: null, error: error.message });
                }
            } finally {
                update({ noteBusy: false });
            }
        },
        appendNote(value) {
            update(editField(state, 'insert', value));
        },
        editNoteField(operation) {
            update(editField(state, operation));
        },
        async saveNote(asNew = false) {
            if (!state.detail || !state.noteEditing || state.noteBusy) return;
            if (!state.noteDraft.trim()) return update({ error: 'Note text cannot be blank.' });
            const project = state.detail.project;
            const editing = state.originalNote && !asNew;
            const id = state.originalNote?.id;
            const fields = noteChanges(state);
            if (editing && !Object.keys(fields).length) return this.cancelNote();
            update({ noteBusy: true });
            try {
                const updated = editing
                    ? await services.editNote(project, id, fields)
                    : await services.saveNote(project, state.noteDraft, state.nextDraft || null);
                const index = editing ? updated.notes.findIndex((item) => item.id === id) : updated.notes.length - 1;
                finishNotes(updated, index, editing ? 'Note updated.' : 'Note saved.');
            } catch (error) {
                if (['NOTE_CHANGED', 'NOTE_NOT_FOUND', 'PROJECT_CHANGED'].includes(error.code)) {
                    update({ noteConflict: true });
                    try {
                        await reloadNotes(error.message, true);
                    } catch (reloadError) {
                        update({ error: reloadError.message });
                    }
                } else {
                    update({ error: error.message });
                }
            } finally {
                update({ noteBusy: false });
            }
        },
    };
}
