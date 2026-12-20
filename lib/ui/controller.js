export function createTuiController(services) {
    const { listProjects } = services;
    let state = {
        screen: 'library',
        projects: [],
        visibleProjects: [],
        selectedIndex: 0,
        query: '',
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
        state = { ...state, ...next };
        emit();
    }

    function filterProjects(projects, query) {
        const normalized = query.trim().toLowerCase();
        if (!normalized) return projects;
        return projects.filter((project) =>
            project.name.toLowerCase().includes(normalized) ||
            project.tags.some((tag) => tag.toLowerCase().includes(normalized)));
    }

    function selectedProject() {
        return state.visibleProjects[state.selectedIndex] || null;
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

    function navigate(screen) {
        if (state.screen !== screen) history.push(state.screen);
        update({ screen });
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
                detail: createProjectDetails(project, report),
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
                const selectedId = selectedProject()?.id;
                const visibleProjects = filterProjects(projects, state.query);
                const retainedIndex = selectedId
                    ? visibleProjects.findIndex((project) => project.id === selectedId)
                    : -1;
                const selectedIndex = retainedIndex >= 0
                    ? retainedIndex
                    : Math.min(state.selectedIndex, Math.max(visibleProjects.length - 1, 0));
                requestToken += 1;
                update({
                    projects,
                    visibleProjects,
                    selectedIndex,
                    overviewLoading: overviewPending && visibleProjects.length > 0,
                    detail: null,
                    error: null,
                });
            } catch (error) {
                if (token !== libraryToken) return;
                update({ error: error.message, overviewLoading: false });
            }
        },
        setQuery(query) {
            requestToken += 1;
            const visibleProjects = filterProjects(state.projects, query);
            update({ query, visibleProjects, selectedIndex: 0, detail: null, overviewLoading: false, error: null });
        },
        setSearchMode(searchMode) {
            update({ searchMode });
        },
        clearSearch() {
            requestToken += 1;
            update({
                query: '',
                visibleProjects: [...state.projects],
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
            navigate('detail');
            if (state.detail?.project.id === project.id) return;
            await loadProject(project);
        },
        back() {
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
            const screen = state.screen;
            await this.loadLibrary(screen === 'library' && wide);
            if (screen === 'library' && wide) {
                await this.loadSelectedOverview();
            } else if (screen !== 'library') {
                const project = selectedProject();
                if (project) await loadProject(project);
            }
        },
        showTasks() {
            if (state.detail) navigate('tasks');
        },
        showNotes() {
            if (state.detail) navigate('notes');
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
                update({ rescueLoading: false, rescueReport: report, rescueError: null });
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
        beginNote() {
            update({ noteEditing: true, noteDraft: '' });
        },
        cancelNote() {
            update({ noteEditing: false, noteDraft: '', error: null });
        },
        appendNote(value) {
            update({ noteDraft: state.noteDraft + value });
        },
        removeNoteCharacter() {
            update({ noteDraft: state.noteDraft.slice(0, -1) });
        },
        async saveNote() {
            if (!state.detail || !state.noteDraft.trim()) return;
            try {
                if (typeof services.saveNote !== 'function') throw new Error('Note service is unavailable.');
                const updatedProject = await services.saveNote(state.detail.project, state.noteDraft);
                if (!updatedProject) throw new Error('Note service returned no updated project.');
                const projects = state.projects.map((project) => project.id === updatedProject.id ? updatedProject : project);
                const visibleProjects = filterProjects(projects, state.query);
                const report = {
                    ...state.detail.report,
                    data: {
                        ...state.detail.report.data,
                        latestNote: updatedProject.notes.at(-1) || null,
                    },
                };
                update({
                    noteEditing: false,
                    noteDraft: '',
                    error: null,
                    projects,
                    visibleProjects,
                    detail: { ...state.detail, project: updatedProject, report },
                });
            } catch (error) {
                update({ error: error.message });
            }
        },
    };
}
