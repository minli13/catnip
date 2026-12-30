import { LIFECYCLES } from '../registry.js';
import { closedEditor, dialogChoices, editField, noteChanges, startEditor } from './note-editor.js';

export const restoreStatuses = LIFECYCLES.filter((status) => status !== 'archived');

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

    function createProjectDetails(project, report) {
        if (!report || report.command !== 'rescue' || !report.data) {
            throw new Error('Project report service returned invalid report data.');
        }
        return {
            project,
            report,
            intelligence: report.data.intelligence,
            tasks: {
                todos: report.data.tasks.items.map((task) => ({
                    file: task.file,
                    line: task.line,
                    tag: task.marker,
                    text: task.text,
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
            const report = await services.loadProjectReport(project.path);
            if (token !== requestToken) return;
            update({
                overviewLoading: false,
                detail: createProjectDetails(selectedProject(), report),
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
                try {
                    projects = services.removeConfirmedProject(state.expectedProject);
                } catch (error) {
                    update({
                        manageStep: 'menu', manageIndex: 1, expectedProject: null,
                        manageMessage: `Could not remove project. ${error.message}`,
                    });
                    return;
                }
                returnToLibrary(projects, filterProjects(projects, state.query),
                    `Removed ${project.name} from the library. Project files stay on disk.`);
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
                rescueLoading: false,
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
            if (state.noteEditing || state.noteDialog || state.noteBusy) return;
            const screen = state.screen;
            const noteId = state.detail?.project.notes[state.noteIndex]?.id;
            await this.loadLibrary(screen === 'library' && wide);
            if (state.screen !== screen || state.error) return;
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
            if (state.detail) navigate('tasks');
        },
        showNotes() {
            if (state.detail) navigate('notes', {
                noteIndex: Math.max(0, state.detail.project.notes.length - 1), noteMessage: null, error: null,
            });
        },
        async rescueSelected() {
            if (!state.detail) return;
            const token = ++rescueToken;
            if (typeof services.rescue !== 'function') {
                update({ rescueError: 'Rescue service is unavailable.', rescueReport: null });
                return;
            }
            const project = state.detail.project;
            navigate('rescue');
            update({ rescueLoading: true, rescueError: null, rescueReport: null });
            try {
                const report = await services.rescue(project.path);
                if (token !== rescueToken) return;
                if (!report || report.command !== 'rescue' || !report.data) {
                    throw new Error('Rescue service returned invalid report data.');
                }
                const current = state.detail?.project;
                const rescueReport = current?.id === project.id && current !== project ? withLatestNote(report, current) : report;
                update({ rescueLoading: false, rescueReport, rescueError: null });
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
            navigate('help');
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
